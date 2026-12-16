/**
 * Readiness 阶段机（纯函数）
 * 依据 API_OVERVIEW：Role 阶段与 Person 阶段；自动阶段只调一个上游 API，人工阶段阻塞等人操作。
 * 各 Role 之间、同一 Role 下各 Person 之间互相独立，阶段只依赖自己的前置数据。
 *
 * buildParams(ctx)：ctx = { run, person, persons, get }
 *   get(stage, personId?) 返回该阶段当前成功版本的 output（原样），没有则 null
 */
const ROLE_STAGES = [
  'draft',
  'manager_questionnaire',
  'manager_confirm',
  'manager_publish',
  'manager_send',
  'manager_answers',
  'manager_claims',
  'revise',
  'staff_questionnaire',
  'staff_confirm',
  'staff_publish',
  'staff_send',
  'await_persons',
  'recall',
  'skills',
  'forecast',
  'person_reports',
  'role_report',
  'role_apply',
  'role_publish',
  'role_similarity',
  'done'
];

const PERSON_STAGES = ['pending', 'answers', 'assess', 'reassess', 'reassess_confirm', 'reassess_publish', 'reassess_send', 'reassess_answers', 'assess_update', 'claims', 'done'];

/** 问卷类型 → 涉及的阶段 */
const QUESTIONNAIRE_KINDS = {
  manager: { scope: 'role', questionnaireStage: 'manager_questionnaire', confirmStage: 'manager_confirm', publishStage: 'manager_publish', sendStage: 'manager_send', answersStage: 'manager_answers' },
  staff: { scope: 'role', questionnaireStage: 'staff_questionnaire', confirmStage: 'staff_confirm', publishStage: 'staff_publish', sendStage: 'staff_send', answersStage: 'answers' },
  reassess: { scope: 'person', questionnaireStage: 'reassess', confirmStage: 'reassess_confirm', publishStage: 'reassess_publish', sendStage: 'reassess_send', answersStage: 'reassess_answers' }
};

/** 上游返回可能是 {result: {...}} 或直接是结果体 */
const unwrap = output => {
  if (!output || typeof output !== 'object') {
    return {};
  }
  if (output.result && typeof output.result === 'object' && !Array.isArray(output.result)) {
    return output.result;
  }
  return output;
};

const asArray = value => (Array.isArray(value) ? value : []);

/**
 * /role/skills 回调 → 下游请求字段 `skills`（task_skills 原样）。
 * 产出字段是 task_skills；skills/tasks 仅作兼容兜底（空数组不算有值）。
 */
const taskSkillsFromSkillsStage = output => {
  const skills = unwrap(output);
  return asArray([skills.task_skills, skills.skills, skills.tasks].find(item => asArray(item).length));
};

const requireOutput = (value, message) => {
  if (value == null) {
    throw new Error(message);
  }
  return value;
};

const LANG_VALUES = ['zh-CN', 'en-US'];

const normalizeLang = (value, fallback = 'zh-CN') => (LANG_VALUES.includes(value) ? value : fallback);

/** 旧 run 仅有 language 时，三字段均回退到 language */
const resolveRunLanguages = run => {
  const legacy = normalizeLang(run?.language);
  return {
    manager: normalizeLang(run?.managerQuestionnaireLanguage, legacy),
    employee: normalizeLang(run?.employeeQuestionnaireLanguage, legacy),
    report: normalizeLang(run?.reportLanguage, legacy)
  };
};

/** 问卷 kind → 对应问卷语言；其它场景用报告语言 */
const languageForKind = (run, kind) => {
  const langs = resolveRunLanguages(run);
  if (kind === 'manager') {
    return langs.manager;
  }
  if (kind === 'staff' || kind === 'reassess') {
    return langs.employee;
  }
  return langs.report;
};

/**
 * 任务清单目录：默认带报告语言（分析/报告类接口）。
 * 生成问卷时须传入对应问卷语言，避免 catalog.language 盖住顶层 language。
 */
const catalogOf = ({ run, get }, language) => {
  const source = get('revise') || get('draft');
  requireOutput(source, '缺少任务清单（draft/revise 尚未完成）');
  const lang = language || resolveRunLanguages(run).report;
  return Object.assign({}, unwrap(source), { language: lang });
};

/** form-creator schema：须含 blocks 数组（经理/员工/补充问卷统一落在 questionnaire） */
const isFormCreatorSchema = value => value && typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.blocks);

/**
 * 读取问卷阶段 output：questionnaire 为 form-creator schema（不再兼容旧题数组 / reassess.rows）。
 * questionnaire 与 schema 同引用，便于既有解构 `{ questionnaire, interview }` 直接当 schema 用。
 */
const questionnaireOf = output => {
  const data = unwrap(output);
  const schema = isFormCreatorSchema(data.questionnaire) ? data.questionnaire : null;
  return { schema, questionnaire: schema, interview: asArray(data.interview) };
};

/** 问卷中访谈题数量（须通过 AI 面试回收视频作答） */
const expectedInterviewCountOf = output => questionnaireOf(output).interview.length;

/** 访谈题是否已采到录像/提交（尚不要求转写完成） */
const videoAnswerCaptured = item => {
  if (!item || typeof item !== 'object') {
    return false;
  }
  if (item.submitted === true || item.asrDone === true) {
    return true;
  }
  if (asArray(item.fileIds).length > 0 || asArray(item.files).some(file => file?.fileId)) {
    return true;
  }
  return !!(item.transcript && String(item.transcript).trim());
};

/**
 * 访谈题转写是否已完成：
 * - 有非空 transcript，或
 * - ASR 已成功结束（asrDone），即使无有效文案（静音/噪音等）也视为成功，不再卡 asr_pending
 */
const videoAnswerTranscribed = item => {
  if (!item || typeof item !== 'object') {
    return false;
  }
  if (item.asrDone === true) {
    return true;
  }
  return !!(item.transcript && String(item.transcript).trim());
};

/**
 * 一条视频作答是否齐套：转写已完成（含成功但无有效文案）。
 * 仅 submitted / 有录像但未转写时不算齐套。
 */
const videoAnswerPresent = videoAnswerTranscribed;

/**
 * 不能推进的原因列表（可多条）：
 * - no_answers：尚未回收答卷
 * - missing_video：访谈录像不足
 * - asr_pending：已有录像但仍在转写
 * - asr_failed：转写失败
 * hasAnswers=false 时只返回 no_answers（用于列表/详情尚无答卷行）。
 */
const answersCollectionBlockers = ({ expectedVideos = 0, videoAnswers, hasAnswers = true } = {}) => {
  if (hasAnswers === false) {
    return [{ code: 'no_answers' }];
  }
  const expected = Number(expectedVideos) || 0;
  if (expected <= 0) {
    return [];
  }
  const list = asArray(videoAnswers);
  const captured = list.filter(videoAnswerCaptured);
  const blockers = [];
  if (captured.length < expected) {
    blockers.push({ code: 'missing_video', missing: expected - captured.length, expected, captured: captured.length });
  }
  const awaiting = list.filter(item => videoAnswerCaptured(item) && !videoAnswerTranscribed(item));
  const failed = awaiting.filter(item => !!item.error);
  const pending = awaiting.filter(item => !item.error);
  if (failed.length) {
    blockers.push({ code: 'asr_failed', count: failed.length });
  }
  if (pending.length) {
    blockers.push({ code: 'asr_pending', count: pending.length });
  }
  return blockers;
};

/** 答卷采集是否齐套：无访谈题即可；有访谈题时每题须转写完成（asrDone 或非空 transcript） */
const answersCollectionReady = opts => answersCollectionBlockers(opts).length === 0;

/** 服务端推进失败文案：拼接全部 blockers */
const answersBlockersMessage = blockers => {
  const list = asArray(blockers);
  if (!list.length) {
    return '问卷已回收，但仍有访谈题未齐套，不能进入下一阶段';
  }
  const parts = list.map(item => {
    if (item.code === 'no_answers') {
      return '尚未回收到答卷';
    }
    if (item.code === 'missing_video') {
      return `尚缺 ${item.missing} 道访谈题录像（期望 ${item.expected}）`;
    }
    if (item.code === 'asr_pending') {
      return `有 ${item.count} 道访谈题视频仍在转写`;
    }
    if (item.code === 'asr_failed') {
      return `有 ${item.count} 道访谈题视频转写失败`;
    }
    return '访谈答卷未齐套';
  });
  return `不能进入下一阶段：${parts.join('；')}`;
};

/** 发布产出 questions:[{ no, questionId }] → questionId→题号 */
const questionNoByIdOf = publishOutput => {
  const map = {};
  asArray(publishOutput?.questions).forEach(item => {
    const questionId = item?.questionId != null ? String(item.questionId) : '';
    const no = item?.no != null ? String(item.no).trim() : '';
    if (questionId && no) {
      map[questionId] = no;
    }
  });
  return map;
};

/**
 * 上游 answers 入参：问卷答 + 视频访谈 ASR。
 * 访谈结果 key 优先题号（video.no / 发布 questionMap），否则回退 questionId；值为转写文本。
 */
const answersOf = (output, questionNoById = {}) => {
  requireOutput(output, '缺少答卷');
  const base = output.answers && typeof output.answers === 'object' && !Array.isArray(output.answers) ? output.answers : {};
  const answers = Object.assign({}, base);
  asArray(output.videoAnswers).forEach(video => {
    if (!video || typeof video !== 'object') {
      return;
    }
    const key = String(video.no || questionNoById[String(video.questionId)] || video.questionId || '').trim();
    const text = String(video.transcript || '').trim();
    if (key && text) {
      answers[key] = text;
    }
  });
  return answers;
};

/**
 * 采集页 profileData → 上游 /person/assess、/person/claims 的 materials（resume/projects/reviews 文本）。
 * 档案完成度由上游根据 materials 计算；此前只落在 answers.profileData，未提交会导致完成度偏低。
 */
const materialsFromProfileData = profileData => {
  if (!profileData || typeof profileData !== 'object' || Array.isArray(profileData)) {
    return null;
  }
  const resumes = asArray(profileData.resumes);
  const projects = asArray(profileData.projects);
  const resumeParsed = profileData.resumeParsed && typeof profileData.resumeParsed === 'object' ? profileData.resumeParsed : null;
  const { projects: _projects, resumes: _resumes, resumeParsed: _parsed, ...review } = profileData;
  const resumeChunks = [];
  if (resumeParsed) {
    resumeChunks.push(JSON.stringify(resumeParsed));
  }
  if (Object.keys(review).length) {
    resumeChunks.push(JSON.stringify(review));
  }
  if (!resumeChunks.length && resumes.length) {
    resumeChunks.push(JSON.stringify({ resumes }));
  }
  const materials = {
    resume: resumeChunks.join('\n\n'),
    projects: projects.length ? JSON.stringify(projects) : '',
    reviews: review.linkedin ? String(review.linkedin) : ''
  };
  if (!materials.resume && !materials.projects && !materials.reviews) {
    return null;
  }
  return materials;
};

/** 参与人 materials：库内已有优先，否则从员工答卷阶段的 profileData 推导 */
const personMaterials = ctx => {
  const base = Object.assign({ resume: '', projects: '', reviews: '' }, ctx.person?.materials || {});
  const fromProfile = materialsFromProfileData(ctx.get?.('answers', ctx.person?.id)?.profileData);
  if (!fromProfile) {
    return base;
  }
  return {
    resume: base.resume || fromProfile.resume || '',
    projects: base.projects || fromProfile.projects || '',
    reviews: base.reviews || fromProfile.reviews || ''
  };
};

const tasksBrief = catalog => asArray(catalog.tasks).map(item => ({ task_id: item.task_id, task: item.task }));

/** 人工跳过补充问卷确认时写入的标记（reassess_confirm 阶段的 output） */
const isSupplementSkipped = output => Boolean(output && output.skipped === true);

const latestAssess = (get, personId) => get('assess_update', personId) || get('assess', personId);

const assessCompletion = output => {
  const data = unwrap(output);
  const value = data.profile_completion_pct ?? data.completion_pct ?? data.profile?.completion_pct;
  const pct = Number(value);
  return value == null || !Number.isFinite(pct) ? null : pct;
};

/** 个人侧分析/报告类接口默认报告语言；生成补问卷等须显式传入员工问卷语言 */
const personBase = ({ run, person, language }) => ({
  language: language || resolveRunLanguages(run).report,
  person_id: String(person.id),
  role_id: String(run.id)
});

/** 发布任务类型：不调 Readiness 上游，而是把确认后的问卷写入 AI 面试（建题、转数字人、建项目并开启） */
const PUBLISH_TASK_TYPE = 'ReadinessPublish';

/** 写回岗位：把 forecast / role_report（及个人报告）落到 position 与档案就绪度 */
const APPLY_TASK_TYPE = 'ReadinessRoleApply';

/** 确认后发布：题目取当前问卷版本，截止日期取确认时填写的值 */
const publishParams = kind => ctx => {
  const info = QUESTIONNAIRE_KINDS[kind];
  const personId = info.scope === 'person' ? ctx.person.id : undefined;
  const { questionnaire, interview } = questionnaireOf(requireOutput(ctx.get(info.questionnaireStage, personId), '缺少问卷'));
  const confirm = requireOutput(ctx.get(info.confirmStage, personId), '缺少问卷确认信息');
  requireOutput(confirm.deadline, '确认信息缺少问卷截止日期');
  requireOutput(confirm.digitalId, '确认信息缺少数字人，请回退到“确认问卷”重新确认并选择数字人');
  return { kind, roleName: ctx.run.roleName, language: languageForKind(ctx.run, kind), deadline: confirm.deadline, digitalId: String(confirm.digitalId), questionnaireVersion: confirm.questionnaireVersion ?? null, questionnaire, interview };
};

const roleDefs = {
  draft: {
    mode: 'auto',
    path: '/role/draft',
    buildParams: ({ run }) => ({ language: resolveRunLanguages(run).report, jd: run.jd, role_id: String(run.id), job_title: run.roleName }),
    next: () => 'manager_questionnaire'
  },
  manager_questionnaire: {
    mode: 'auto',
    path: '/role/question/manager',
    buildParams: ctx => {
      const language = resolveRunLanguages(ctx.run).manager;
      return { language, catalog: catalogOf(ctx, language) };
    },
    next: () => 'manager_confirm'
  },
  manager_confirm: { mode: 'manual', action: 'confirm', next: () => 'manager_publish' },
  manager_publish: { mode: 'auto', taskType: PUBLISH_TASK_TYPE, buildParams: publishParams('manager'), next: () => 'manager_send' },
  manager_send: { mode: 'manual', action: 'send', next: () => 'manager_answers' },
  manager_answers: { mode: 'manual', action: 'answers', next: () => 'manager_claims' },
  // 与员工 claims 同一上游接口；经理答卷落 Role 级，person_id 用 manager:{runId} 区分
  // 上游 respondent_type 只接受 employee | line_manager（勿传 manager）
  manager_claims: {
    mode: 'auto',
    path: '/person/claims',
    buildParams: ctx => {
      const { questionnaire, interview } = questionnaireOf(requireOutput(ctx.get('manager_questionnaire'), '缺少经理问卷'));
      const answersOutput = requireOutput(ctx.get('manager_answers'), '缺少经理答卷');
      const questionNoById = questionNoByIdOf(ctx.get('manager_publish'));
      // claims 产出进报告链路：language / catalog 均用报告语言（问卷文本本身已是经理语）
      const language = resolveRunLanguages(ctx.run).report;
      return {
        language,
        person_id: `manager:${ctx.run.id}`,
        role_id: String(ctx.run.id),
        catalog: catalogOf(ctx, language),
        respondent_type: 'line_manager',
        questionnaire,
        interview,
        answers: answersOf(answersOutput, questionNoById),
        materials: materialsFromProfileData(answersOutput.profileData) || { resume: '', projects: '', reviews: '' }
      };
    },
    next: () => 'revise'
  },
  revise: {
    mode: 'auto',
    path: '/role/revise',
    buildParams: ctx => {
      const reportLang = resolveRunLanguages(ctx.run).report;
      const { questionnaire, interview } = questionnaireOf(requireOutput(ctx.get('manager_questionnaire'), '缺少经理问卷'));
      return {
        language: reportLang,
        catalog: Object.assign({ language: reportLang }, unwrap(requireOutput(ctx.get('draft'), '缺少 draft 结果'))),
        questionnaire,
        interview,
        answers: answersOf(ctx.get('manager_answers'), questionNoByIdOf(ctx.get('manager_publish')))
      };
    },
    next: ({ run }) => (run.hasStaffQuestionnaire ? 'staff_questionnaire' : 'await_persons')
  },
  staff_questionnaire: {
    mode: 'auto',
    path: '/role/question/staff',
    buildParams: ctx => {
      const language = resolveRunLanguages(ctx.run).employee;
      return { language, catalog: catalogOf(ctx, language) };
    },
    next: () => 'staff_confirm'
  },
  staff_confirm: { mode: 'manual', action: 'confirm', next: () => 'staff_publish' },
  staff_publish: { mode: 'auto', taskType: PUBLISH_TASK_TYPE, buildParams: publishParams('staff'), next: () => 'staff_send' },
  staff_send: { mode: 'manual', action: 'send', next: () => 'await_persons' },
  await_persons: { mode: 'manual', action: 'trigger', next: () => 'recall' },
  recall: {
    mode: 'auto',
    path: '/role/recall',
    buildParams: ctx => ({ language: resolveRunLanguages(ctx.run).report, tasks: tasksBrief(catalogOf(ctx)), role_name: ctx.run.roleName }),
    next: () => 'skills'
  },
  skills: {
    mode: 'auto',
    path: '/role/skills',
    buildParams: ctx => ({
      language: resolveRunLanguages(ctx.run).report,
      catalog: catalogOf(ctx),
      internal: [...asArray(unwrap(ctx.get('manager_claims')).internal), ...ctx.persons.flatMap(person => asArray(unwrap(ctx.get('claims', person.id)).internal))],
      external: asArray(unwrap(requireOutput(ctx.get('recall'), '缺少外部证据（recall 尚未完成）')).external)
    }),
    next: () => 'forecast'
  },
  forecast: {
    mode: 'auto',
    path: '/role/forecast',
    buildParams: ctx => ({
      language: resolveRunLanguages(ctx.run).report,
      tasks: asArray(catalogOf(ctx).tasks),
      role_name: ctx.run.roleName,
      role_id: String(ctx.run.id),
      internal: [...asArray(unwrap(ctx.get('manager_claims')).internal), ...ctx.persons.flatMap(person => asArray(unwrap(ctx.get('claims', person.id)).internal))],
      external: asArray(unwrap(requireOutput(ctx.get('recall'), '缺少外部证据（recall 尚未完成）')).external)
    }),
    next: () => 'person_reports'
  },
  // 每个 Person 一次 /person/report，Role 阶段在全部完成后进入 role_report
  person_reports: {
    mode: 'auto',
    fanOut: true,
    path: '/person/report',
    buildParams: ctx => {
      const forecast = unwrap(requireOutput(ctx.get('forecast'), '缺少岗位预测（forecast 尚未完成）'));
      const skillsOutput = requireOutput(ctx.get('skills'), '缺少技能演进（skills 尚未完成）');
      return Object.assign(personBase({ ...ctx, language: resolveRunLanguages(ctx.run).report }), {
        tasks: asArray(forecast.tasks),
        assess: unwrap(requireOutput(latestAssess(ctx.get, ctx.person.id), '缺少个人评估')),
        skills: taskSkillsFromSkillsStage(skillsOutput),
        role_name: ctx.run.roleName
      });
    },
    next: () => 'role_report'
  },
  role_report: {
    mode: 'auto',
    path: '/role/report',
    buildParams: ctx => {
      const forecast = unwrap(requireOutput(ctx.get('forecast'), '缺少岗位预测（forecast 尚未完成）'));
      // API：skills = 第 6 步 task_skills；缺省 → skill_change=[]
      const skillsOutput = requireOutput(ctx.get('skills'), '缺少技能演进（skills 尚未完成）');
      // workforce_strategy 依赖 people_actions；来自各人 /person/report 的 key_skill_gaps（含 recommended_actions）
      const people_actions = asArray(ctx.persons).map(person => {
        const report = unwrap(requireOutput(ctx.get('person_reports', person.id), `缺少个人报告（${person.name || person.id}）`));
        const readinessRaw = report.readiness_score ?? report.readiness;
        const readinessNum = readinessRaw == null || readinessRaw === '' ? null : Number(readinessRaw);
        return {
          person_id: String(person.id),
          // 以下字段供岗位报告结果 UI（Action Mix / 结果与行动）；引擎侧可忽略
          person_name: person.name || '',
          readiness: Number.isFinite(readinessNum) ? Math.min(100, Math.max(0, Math.round(readinessNum <= 1 ? readinessNum * 100 : readinessNum))) : null,
          summary: report.where_they_stand || report.summary || '',
          key_skill_gaps: asArray(report.key_skill_gaps || report.keySkillGaps),
          recommended_actions: asArray(report.recommended_actions || report.recommendedActions)
        };
      });
      return {
        language: resolveRunLanguages(ctx.run).report,
        tasks: asArray(forecast.tasks),
        role_name: ctx.run.roleName,
        role_id: String(ctx.run.id),
        assess: ctx.persons
          .map(person => latestAssess(ctx.get, person.id))
          .filter(Boolean)
          .map(unwrap),
        people_actions,
        skills: taskSkillsFromSkillsStage(skillsOutput)
      };
    },
    next: () => 'role_apply'
  },
  // 本地写回：岗位任务 / outlook / 策略 / 经理，以及参与人 skillAnalysis；写回后职位为草稿
  role_apply: {
    mode: 'auto',
    taskType: APPLY_TASK_TYPE,
    buildParams: ctx => {
      const forecast = requireOutput(ctx.get('forecast'), '缺少岗位预测（forecast 尚未完成）');
      const roleReport = requireOutput(ctx.get('role_report'), '缺少岗位报告（role_report 尚未完成）');
      const recipients = Array.isArray(ctx.run.managerRecipients) ? ctx.run.managerRecipients : [];
      const recipient = recipients[0];
      const manager = recipient
        ? {
            name: recipient.name || '',
            email: recipient.email || '',
            employeeId: recipient.employeeId != null && recipient.employeeId !== '' ? String(recipient.employeeId) : null
          }
        : null;
      return {
        positionId: ctx.run.positionId ? String(ctx.run.positionId) : null,
        forecast,
        role_report: roleReport,
        manager,
        persons: ctx.persons
          .filter(person => person.employeeId)
          .map(person => ({
            personId: String(person.id),
            employeeId: String(person.employeeId),
            name: person.name || '',
            report: ctx.get('person_reports', person.id),
            assess: latestAssess(ctx.get, person.id)
          }))
      };
    },
    next: () => 'role_publish'
  },
  // 人工发布岗位任务：将关联职位 status 置为 published，随后自动算岗位相似度
  role_publish: { mode: 'manual', action: 'publish', next: () => 'role_similarity' },
  // 岗位间相似度：POST /role/similarity；参数由 readiness 服务查库组装（buildParams 占位）
  role_similarity: {
    mode: 'auto',
    path: '/role/similarity',
    buildParams: () => {
      throw new Error('role_similarity 参数由服务层组装');
    },
    next: () => 'done'
  },
  done: { mode: 'end' }
};

const personDefs = {
  pending: { mode: 'wait' },
  answers: { mode: 'manual', action: 'answers', next: () => 'assess' },
  assess: {
    mode: 'auto',
    path: '/person/assess',
    buildParams: ctx => {
      const { questionnaire, interview } = questionnaireOf(requireOutput(ctx.get('staff_questionnaire'), '缺少员工问卷'));
      return Object.assign(personBase(ctx), {
        catalog: catalogOf(ctx),
        respondent_type: ctx.person.respondentType || 'employee',
        materials: personMaterials(ctx),
        questionnaire,
        interview,
        answers: answersOf(ctx.get('answers', ctx.person.id), questionNoByIdOf(ctx.get('staff_publish')))
      });
    },
    next: ({ output, threshold }) => {
      const pct = assessCompletion(output);
      return pct !== null && pct < threshold ? 'reassess' : 'claims';
    }
  },
  reassess: {
    mode: 'auto',
    path: '/person/question/reassess',
    buildParams: ctx => {
      const language = resolveRunLanguages(ctx.run).employee;
      const { questionnaire, interview } = questionnaireOf(requireOutput(ctx.get('staff_questionnaire'), '缺少员工问卷'));
      return Object.assign(personBase({ ...ctx, language }), {
        catalog: catalogOf(ctx, language),
        assess: unwrap(requireOutput(ctx.get('assess', ctx.person.id), '缺少第一次评估')),
        questionnaire,
        interview,
        answers: answersOf(ctx.get('answers', ctx.person.id), questionNoByIdOf(ctx.get('staff_publish')))
      });
    },
    next: () => 'reassess_confirm'
  },
  reassess_confirm: { mode: 'manual', action: 'confirm', next: () => 'reassess_publish' },
  reassess_publish: { mode: 'auto', taskType: PUBLISH_TASK_TYPE, buildParams: publishParams('reassess'), next: () => 'reassess_send' },
  reassess_send: { mode: 'manual', action: 'send', next: () => 'reassess_answers' },
  reassess_answers: { mode: 'manual', action: 'answers', next: () => 'assess_update' },
  assess_update: {
    mode: 'auto',
    path: '/person/assess/update',
    buildParams: ctx => {
      const base = Object.assign(personBase(ctx), {
        catalog: catalogOf(ctx),
        assess: unwrap(requireOutput(ctx.get('assess', ctx.person.id), '缺少第一次评估'))
      });
      // 人工跳过补充问卷：不带补卷题目与答卷
      if (isSupplementSkipped(ctx.get('reassess_confirm', ctx.person.id))) {
        return Object.assign(base, { questionnaire: { blocks: [] }, answers: {} });
      }
      const reassessQ = questionnaireOf(requireOutput(ctx.get('reassess', ctx.person.id), '缺少补问卷'));
      return Object.assign(base, {
        questionnaire: reassessQ.questionnaire,
        answers: answersOf(ctx.get('reassess_answers', ctx.person.id), questionNoByIdOf(ctx.get('reassess_publish', ctx.person.id)))
      });
    },
    // 质量达标规则文档未给出：v1 按更新成功即进入 claims
    next: () => 'claims'
  },
  claims: {
    mode: 'auto',
    path: '/person/claims',
    buildParams: ctx => {
      const { questionnaire, interview } = questionnaireOf(requireOutput(ctx.get('staff_questionnaire'), '缺少员工问卷'));
      return Object.assign(personBase(ctx), {
        catalog: catalogOf(ctx),
        respondent_type: ctx.person.respondentType || 'employee',
        questionnaire,
        interview,
        answers: answersOf(ctx.get('answers', ctx.person.id), questionNoByIdOf(ctx.get('staff_publish'))),
        materials: personMaterials(ctx)
      });
    },
    next: () => 'done'
  },
  done: { mode: 'end' }
};

const getDef = (scope, stage) => {
  const def = (scope === 'person' ? personDefs : roleDefs)[stage];
  if (!def) {
    throw new Error(`未知阶段：${scope}/${stage}`);
  }
  return def;
};

const stageIndex = (scope, stage) => (scope === 'person' ? PERSON_STAGES : ROLE_STAGES).indexOf(stage);

/** 邀请的所属阶段已过、不能再删除的原因；可删返回 null。经理邀请看 Role 阶段，参与人邀请看参与人阶段 */
const INVITE_PERSON_DELETABLE_STAGES = ['pending', 'answers'];
const inviteDeleteBlock = ({ invite, run, person }) => {
  if (person) {
    return INVITE_PERSON_DELETABLE_STAGES.includes(person.stage) ? null : '该参与人已提交答卷，不能删除';
  }
  const info = QUESTIONNAIRE_KINDS[invite.kind];
  if (info && info.scope === 'role' && run && stageIndex('role', run.stage) > stageIndex('role', info.answersStage)) {
    return '该问卷对应的阶段已完成，不能删除';
  }
  return null;
};

/**
 * 退回计划：返回被作废的阶段集合，以及对其它对象的影响。
 * Role 退回：自身及其后阶段作废；退回到 staff_send 及更早，所有 Person 与其问卷邀请一并重置（题目变了，旧答卷无效）。
 * Person 退回：该人自身该阶段及其后作废；若 Role 已进入报告段，报告段整体作废并回到 await_persons。
 */
const rollbackPlan = ({ scope, stage, runStage }) => {
  if (scope === 'person') {
    const index = stageIndex('person', stage);
    const reportsStarted = stageIndex('role', runStage) > stageIndex('role', 'await_persons');
    return {
      personStages: PERSON_STAGES.slice(index),
      roleStages: reportsStarted ? ROLE_STAGES.slice(stageIndex('role', 'recall')) : [],
      roleStageTarget: reportsStarted ? 'await_persons' : null,
      resetPersons: false
    };
  }
  const index = stageIndex('role', stage);
  return {
    personStages: [],
    roleStages: ROLE_STAGES.slice(index),
    roleStageTarget: stage,
    resetPersons: index <= stageIndex('role', 'staff_send')
  };
};

/** 不开员工问卷时，员工问卷相关阶段不计入进度 */
const STAFF_ROLE_STAGES = ['staff_questionnaire', 'staff_confirm', 'staff_publish', 'staff_send'];

/** 列表进度：Role 阶段推进到第几步（done 为 100） */
const runProgress = run => {
  if (run.stage === 'done') {
    return 100;
  }
  const steps = ROLE_STAGES.filter(stage => stage !== 'done' && (run.hasStaffQuestionnaire || !STAFF_ROLE_STAGES.includes(stage)));
  const index = steps.indexOf(run.stage);
  return index < 0 ? 0 : Math.round((index / steps.length) * 100);
};

/** draft 阶段错误文案是否为岗位输入 423（同步/回调落库后均可识别） */
const isDraft423Error = text => /\bcode\s*423\b/i.test(String(text || '')) || /\bHTTP\s*423\b/i.test(String(text || ''));

/**
 * 列表待办：失败阶段、Role 当前人工阶段、处在人工阶段的参与人。
 * 返回 [{ type: 'failed'|'manual', scope, stage, action?, personId?, personName?, answered?, total?, answersReady?, answersBlockers? }]
 * draft 423 / 已取消：不返回待办（与取消一致，不可重试）
 * answersReadyByKey / answersBlockersByKey：`${stage}:${personId||''}` → 齐套与不能推进原因（未齐套前端用同步代替确认下一步，并展示原因）
 */
const runTodos = ({ run, persons = [], failed = [], managerInvites = [], inputError = false, answersReadyByKey = {}, answersBlockersByKey = {} } = {}) => {
  if (run.status === 'canceled' || inputError) {
    return [];
  }
  const nameOf = personId => persons.find(person => String(person.id) === String(personId))?.name || '';
  const readyOf = (stage, personId) => answersReadyByKey[`${stage}:${personId ? String(personId) : ''}`] === true;
  const blockersOf = (stage, personId) => {
    const key = `${stage}:${personId ? String(personId) : ''}`;
    if (Object.prototype.hasOwnProperty.call(answersBlockersByKey, key)) {
      return asArray(answersBlockersByKey[key]);
    }
    return [{ code: 'no_answers' }];
  };
  const attachAnswersMeta = (todo, stage, personId) => {
    todo.answersReady = readyOf(stage, personId);
    todo.answersBlockers = todo.answersReady ? [] : blockersOf(stage, personId);
  };
  const todos = failed.map(item => ({
    type: 'failed',
    scope: item.personId ? 'person' : 'role',
    stage: item.stage,
    personId: item.personId ? String(item.personId) : null,
    personName: item.personId ? nameOf(item.personId) : ''
  }));
  if (run.stage !== 'done' && !failed.some(item => !item.personId)) {
    const def = getDef('role', run.stage);
    if (def.mode === 'manual') {
      const todo = { type: 'manual', scope: 'role', stage: run.stage, action: def.action || null, personId: null };
      if (def.action === 'answers') {
        attachAnswersMeta(todo, run.stage, null);
      }
      if (run.stage === 'manager_answers' && managerInvites.length) {
        Object.assign(todo, { answered: managerInvites.filter(item => item.status === 'answered').length, total: managerInvites.length });
      }
      todos.push(todo);
    }
  }
  persons.forEach(person => {
    if (person.stage === 'done' || failed.some(item => String(item.personId) === String(person.id))) {
      return;
    }
    const def = getDef('person', person.stage);
    if (def.mode === 'manual') {
      const todo = { type: 'manual', scope: 'person', stage: person.stage, action: def.action || null, personId: String(person.id), personName: person.name || '' };
      if (def.action === 'answers') {
        attachAnswersMeta(todo, person.stage, person.id);
      }
      todos.push(todo);
    }
  });
  return todos;
};

module.exports = {
  PUBLISH_TASK_TYPE,
  APPLY_TASK_TYPE,
  ROLE_STAGES,
  PERSON_STAGES,
  QUESTIONNAIRE_KINDS,
  resolveRunLanguages,
  languageForKind,
  unwrap,
  isFormCreatorSchema,
  questionnaireOf,
  expectedInterviewCountOf,
  answersCollectionReady,
  answersCollectionBlockers,
  answersBlockersMessage,
  videoAnswerPresent,
  videoAnswerCaptured,
  videoAnswerTranscribed,
  questionNoByIdOf,
  answersOf,
  assessCompletion,
  materialsFromProfileData,
  personMaterials,
  getDef,
  stageIndex,
  inviteDeleteBlock,
  rollbackPlan,
  runProgress,
  runTodos,
  isDraft423Error
};
