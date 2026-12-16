const test = require('node:test');
const assert = require('node:assert/strict');
const stages = require('../../libs/utils/readiness-stages');
const { ROLE_STAGES, PERSON_STAGES, getDef, stageIndex, rollbackPlan, assessCompletion, materialsFromProfileData, personMaterials, languageForKind } = stages;

const run = { id: '1', roleName: '前端工程师', language: 'zh-CN', jd: 'jd', hasStaffQuestionnaire: true };
const runTriLang = {
  ...run,
  managerQuestionnaireLanguage: 'en-US',
  employeeQuestionnaireLanguage: 'zh-CN',
  reportLanguage: 'en-US',
  language: 'en-US'
};
const person = { id: '9', name: '张三', respondentType: 'employee', materials: {} };
const makeGet = map => (stage, personId) => (map[`${stage}|${personId ?? ''}`] === undefined ? null : map[`${stage}|${personId ?? ''}`]);

test('每个阶段都有定义，auto 阶段带 path 与 buildParams', () => {
  ROLE_STAGES.forEach(stage => assert.ok(getDef('role', stage)));
  PERSON_STAGES.forEach(stage => assert.ok(getDef('person', stage)));
  [...ROLE_STAGES.map(s => getDef('role', s)), ...PERSON_STAGES.map(s => getDef('person', s))]
    .filter(def => def.mode === 'auto')
    .forEach(def => {
      // 本地任务（发布 / 写回岗位）不调 Readiness 上游，走自己的任务类型
      assert.ok(['ReadinessPublish', 'ReadinessRoleApply'].includes(def.taskType) || /^\//.test(def.path));
      assert.equal(typeof def.buildParams, 'function');
    });
});

test('draft 请求入参来自 run', () => {
  assert.deepEqual(getDef('role', 'draft').buildParams({ run }), { language: 'zh-CN', jd: 'jd', role_id: '1', job_title: '前端工程师' });
});

test('revise 后是否进入员工问卷取决于 hasStaffQuestionnaire', () => {
  const next = getDef('role', 'revise').next;
  assert.equal(next({ run }), 'staff_questionnaire');
  assert.equal(next({ run: { ...run, hasStaffQuestionnaire: false } }), 'await_persons');
});

test('经理答卷后走 /person/claims 生成能力声明，再进入 revise', () => {
  assert.equal(getDef('role', 'manager_answers').next(), 'manager_claims');
  const def = getDef('role', 'manager_claims');
  assert.equal(def.path, '/person/claims');
  assert.equal(def.next(), 'revise');
  const params = def.buildParams({
    run,
    get: makeGet({
      'draft|': { tasks: [{ task_id: 't1', task: '任务' }] },
      'manager_questionnaire|': { questionnaire: { blocks: [] }, interview: [] },
      'manager_answers|': { answers: { Q1: 'A' }, profileData: { name: '经理', projects: [{ name: 'P' }] } }
    })
  });
  assert.equal(params.respondent_type, 'line_manager');
  assert.equal(params.person_id, 'manager:1');
  assert.deepEqual(params.answers, { Q1: 'A' });
  assert.match(params.materials.projects, /P/);
});

test('assess 按达标线分流到复评或 claims', () => {
  const next = getDef('person', 'assess').next;
  assert.equal(next({ output: { profile_completion_pct: 60 }, threshold: 80 }), 'reassess');
  assert.equal(next({ output: { result: { profile_completion_pct: 85 } }, threshold: 80 }), 'claims');
  assert.equal(next({ output: {}, threshold: 80 }), 'claims');
  assert.equal(assessCompletion({ result: { profile_completion_pct: '70' } }), 70);
  assert.equal(assessCompletion(null), null);
});

test('采集档案 profileData 转为 assess materials，供上游算档案完成度', () => {
  assert.equal(materialsFromProfileData(null), null);
  assert.equal(materialsFromProfileData({}), null);
  const materials = materialsFromProfileData({
    name: '张三',
    linkedin: 'https://www.linkedin.com/in/zhang',
    resumeParsed: { educationList: [{ school: 'A' }] },
    resumes: [{ id: 'f1', filename: 'cv.pdf' }],
    projects: [{ name: '项目甲', role: '开发', description: '做了系统' }]
  });
  assert.match(materials.resume, /educationList/);
  assert.match(materials.resume, /张三/);
  assert.match(materials.projects, /项目甲/);
  assert.equal(materials.reviews, 'https://www.linkedin.com/in/zhang');

  const get = makeGet({
    'staff_questionnaire|': { questionnaire: [{ no: 'S01', question: 'q' }], interview: [] },
    'draft|': { tasks: [] },
    'answers|9': { answers: { S01: 'A' }, profileData: { name: '李四', projects: [{ name: 'P1' }] } }
  });
  const params = getDef('person', 'assess').buildParams({ run, person, persons: [person], get });
  assert.match(params.materials.resume, /李四/);
  assert.match(params.materials.projects, /P1/);
  assert.deepEqual(personMaterials({ person: { materials: { resume: '已有简历' } }, get: () => null }), {
    resume: '已有简历',
    projects: '',
    reviews: ''
  });
});

test('依赖产物缺失时 buildParams 明确报错', () => {
  assert.throws(() => getDef('role', 'manager_questionnaire').buildParams({ run, get: makeGet({}) }), /缺少任务清单/);
  assert.throws(() => getDef('person', 'assess').buildParams({ run, person, persons: [person], get: makeGet({ 'draft|': { tasks: [] } }) }), /缺少员工问卷/);
});

test('manager_questionnaire 使用 revise 之后的最新目录', () => {
  const get = makeGet({ 'draft|': { tasks: ['a'] }, 'revise|': { tasks: ['b'] } });
  assert.deepEqual(getDef('role', 'manager_questionnaire').buildParams({ run, get }).catalog.tasks, ['b']);
});

test('生成问卷用对应问卷语言，分析/报告接口用报告语言', () => {
  assert.equal(languageForKind(runTriLang, 'manager'), 'en-US');
  assert.equal(languageForKind(runTriLang, 'staff'), 'zh-CN');
  assert.equal(languageForKind(runTriLang, 'reassess'), 'zh-CN');

  const get = makeGet({
    'draft|': { tasks: ['t'], language: 'zh-CN' },
    'revise|': { tasks: ['t2'], language: 'zh-CN' },
    'staff_questionnaire|': { questionnaire: { blocks: [] }, interview: [] },
    'staff_publish|': {},
    'manager_questionnaire|': { questionnaire: { blocks: [] }, interview: [] },
    'manager_answers|': { answers: {} },
    'manager_publish|': {},
    'answers|9': { answers: {} },
    'assess|9': { result: {} }
  });

  const managerQ = getDef('role', 'manager_questionnaire').buildParams({ run: runTriLang, get });
  assert.equal(managerQ.language, 'en-US');
  assert.equal(managerQ.catalog.language, 'en-US');

  const staffQ = getDef('role', 'staff_questionnaire').buildParams({ run: runTriLang, get });
  assert.equal(staffQ.language, 'zh-CN');
  assert.equal(staffQ.catalog.language, 'zh-CN');

  const draft = getDef('role', 'draft').buildParams({ run: runTriLang });
  assert.equal(draft.language, 'en-US');

  const reassess = getDef('person', 'reassess').buildParams({ run: runTriLang, person, persons: [person], get });
  assert.equal(reassess.language, 'zh-CN');
  assert.equal(reassess.catalog.language, 'zh-CN');

  const assess = getDef('person', 'assess').buildParams({ run: runTriLang, person, persons: [person], get });
  assert.equal(assess.language, 'en-US');
  assert.equal(assess.catalog.language, 'en-US');

  const managerClaims = getDef('role', 'manager_claims').buildParams({ run: runTriLang, get });
  assert.equal(managerClaims.language, 'en-US');
  assert.equal(managerClaims.catalog.language, 'en-US');
});

test('Role 退回：退回到 staff_send 及更早会重置所有参与人', () => {
  const early = rollbackPlan({ scope: 'role', stage: 'manager_questionnaire', runStage: 'await_persons' });
  assert.equal(early.resetPersons, true);
  assert.equal(early.roleStageTarget, 'manager_questionnaire');
  assert.deepEqual(early.roleStages.slice(0, 2), ['manager_questionnaire', 'manager_confirm']);
  assert.ok(early.roleStages.includes('role_report'));

  const late = rollbackPlan({ scope: 'role', stage: 'recall', runStage: 'forecast' });
  assert.equal(late.resetPersons, false);
  assert.deepEqual(late.roleStages, ROLE_STAGES.slice(stageIndex('role', 'recall')));
});

test('Person 退回：只作废该人，报告段已开始时 Role 回到 await_persons', () => {
  const before = rollbackPlan({ scope: 'person', stage: 'assess', runStage: 'await_persons' });
  assert.equal(before.roleStageTarget, null);
  assert.deepEqual(before.roleStages, []);
  assert.equal(before.personStages[0], 'assess');

  const after = rollbackPlan({ scope: 'person', stage: 'assess', runStage: 'forecast' });
  assert.equal(after.roleStageTarget, 'await_persons');
  assert.equal(after.roleStages[0], 'recall');
  assert.equal(after.resetPersons, false);
});

test('role_report 之后进入 role_apply，写回后进 role_publish，发布后进 role_similarity', () => {
  assert.equal(getDef('role', 'role_report').next(), 'role_apply');
  assert.equal(getDef('role', 'role_apply').taskType, 'ReadinessRoleApply');
  assert.equal(getDef('role', 'role_apply').next(), 'role_publish');
  assert.equal(getDef('role', 'role_publish').mode, 'manual');
  assert.equal(getDef('role', 'role_publish').action, 'publish');
  assert.equal(getDef('role', 'role_publish').next(), 'role_similarity');
  assert.equal(getDef('role', 'role_similarity').mode, 'auto');
  assert.equal(getDef('role', 'role_similarity').path, '/role/similarity');
  assert.equal(getDef('role', 'role_similarity').next(), 'done');
  const get = makeGet({
    'forecast|': { result: { tasks: [{ task_id: 't1', task: '写代码' }] } },
    'role_report|': { result: { headline: '洞察' } },
    [`person_reports|${person.id}`]: { result: { readiness_score: 40 } },
    [`assess|${person.id}`]: { result: { tasks: [] } }
  });
  const params = getDef('role', 'role_apply').buildParams({
    run: {
      ...run,
      positionId: '88',
      managerRecipients: [{ name: '张经理', email: 'mgr@example.com', employeeId: 'm1' }]
    },
    persons: [{ ...person, employeeId: 'e1' }],
    get
  });
  assert.equal(params.positionId, '88');
  assert.equal(params.persons.length, 1);
  assert.equal(params.persons[0].employeeId, 'e1');
  assert.ok(params.forecast);
  assert.ok(params.role_report);
  assert.deepEqual(params.manager, { name: '张经理', email: 'mgr@example.com', employeeId: 'm1' });
});

test('role_report 须带 people_actions 与 skills（task_skills → skill_change）', () => {
  const gaps = [
    {
      rank: 1,
      score: 1.2,
      category: 'skill',
      skill_future: '复核AI预筛'
    }
  ];
  const recommendedActions = [{ rank: 1, type: 'upskill', title: '学预筛', summary: '…', cta: '…' }];
  const taskSkills = [{ task_id: 't1', levels: { A1: [{ name: '人工筛' }], A3: [{ name: '复核AI预筛' }] } }];
  const get = makeGet({
    'forecast|': { result: { tasks: [{ task_id: 't1', task: '写代码', expected_ai_level: 'A3' }] } },
    'skills|': { result: { language: 'zh-CN', task_skills: taskSkills } },
    [`person_reports|${person.id}`]: {
      result: { readiness_score: 40, key_skill_gaps: gaps, recommended_actions: recommendedActions }
    },
    [`assess|${person.id}`]: { result: { tasks: [{ task_id: 't1', ai_level: 'A2' }] } }
  });
  const params = getDef('role', 'role_report').buildParams({
    run,
    persons: [person],
    get
  });
  assert.equal(params.people_actions.length, 1);
  assert.equal(params.people_actions[0].person_id, String(person.id));
  assert.equal(params.people_actions[0].person_name, person.name);
  assert.equal(params.people_actions[0].readiness, 40);
  assert.deepEqual(params.people_actions[0].key_skill_gaps, gaps);
  assert.deepEqual(params.people_actions[0].recommended_actions, recommendedActions);
  assert.deepEqual(params.skills, taskSkills);
  assert.equal(params.assess.length, 1);
});

test('person_reports 的 skills 取技能演进的 task_skills', () => {
  const taskSkills = [{ task_id: 't1', levels: { A1: [{ name: 'x' }] } }];
  const get = makeGet({
    'forecast|': { result: { tasks: [{ task_id: 't1' }] } },
    'skills|': { result: { language: 'zh-CN', task_skills: taskSkills } },
    [`assess|${person.id}`]: { result: { tasks: [] } }
  });
  const params = getDef('role', 'person_reports').buildParams({ run, person, get, persons: [person] });
  assert.deepEqual(params.skills, taskSkills);
});

test('person_reports 在 skills 为空数组时仍回退到 task_skills', () => {
  const taskSkills = [{ task_id: 't1', levels: { A1: [{ name: 'x' }] } }];
  const get = makeGet({
    'forecast|': { result: { tasks: [{ task_id: 't1' }] } },
    'skills|': { result: { language: 'zh-CN', skills: [], task_skills: taskSkills } },
    [`assess|${person.id}`]: { result: { tasks: [] } }
  });
  const params = getDef('role', 'person_reports').buildParams({ run, person, get, persons: [person] });
  assert.deepEqual(params.skills, taskSkills);
});

test('questionnaireOf 读取 form-creator schema（不再兼容旧题数组 / reassess.rows）', () => {
  const schema = {
    title: '补充卷',
    blocks: [{ id: 'b1', kind: 'formInfo', title: '补卷', column: 1, list: [{ name: 'Q01', label: 'Q01. q', type: 'RadioGroup' }] }]
  };
  const result = stages.questionnaireOf({ job_id: 'x', result: { questionnaire: schema } });
  assert.equal(result.schema, schema);
  assert.equal(result.questionnaire, schema);
  assert.deepStrictEqual(result.interview, []);
  assert.equal(stages.questionnaireOf({ result: { questionnaire: [{ no: 'Q02' }] } }).schema, null);
  assert.equal(stages.questionnaireOf({ result: { reassess: { rows: [{ no: 'Q01' }] } } }).schema, null);
});

test('answersCollectionReady：有访谈题时须 ASR 转写齐套', () => {
  assert.equal(stages.answersCollectionReady({ expectedVideos: 0, videoAnswers: [] }), true);
  assert.equal(stages.answersCollectionReady({ expectedVideos: 2, videoAnswers: [{}] }), false);
  assert.equal(stages.answersCollectionReady({ expectedVideos: 2, videoAnswers: [{}, {}] }), false);
  // 仅提交/有录像、尚无转写 → 未齐套
  assert.equal(stages.answersCollectionReady({ expectedVideos: 2, videoAnswers: [{ submitted: true }, { fileIds: ['f1'] }] }), false);
  assert.equal(stages.answersCollectionReady({ expectedVideos: 1, videoAnswers: [{ transcript: '已作答' }] }), true);
  // 转写成功但无有效文案（asrDone）→ 仍算齐套
  assert.equal(stages.answersCollectionReady({ expectedVideos: 1, videoAnswers: [{ submitted: true, fileIds: ['f1'], asrDone: true, transcript: '' }] }), true);
  assert.equal(stages.expectedInterviewCountOf({ result: { interview: [{ no: 'I1' }, { no: 'I2' }] } }), 2);
});

test('answersCollectionBlockers：覆盖缺答卷 / 缺录像 / 转写中 / 转写失败', () => {
  assert.deepEqual(stages.answersCollectionBlockers({ hasAnswers: false }), [{ code: 'no_answers' }]);
  assert.deepEqual(stages.answersCollectionBlockers({ expectedVideos: 2, videoAnswers: [{ submitted: true }] }), [
    { code: 'missing_video', missing: 1, expected: 2, captured: 1 },
    { code: 'asr_pending', count: 1 }
  ]);
  assert.deepEqual(
    stages.answersCollectionBlockers({
      expectedVideos: 1,
      videoAnswers: [{ submitted: true, fileIds: ['f1'], error: '视频转写失败：timeout' }]
    }),
    [{ code: 'asr_failed', count: 1 }]
  );
  assert.deepEqual(stages.answersCollectionBlockers({ expectedVideos: 1, videoAnswers: [{ transcript: 'ok' }] }), []);
  assert.deepEqual(stages.answersCollectionBlockers({ expectedVideos: 1, videoAnswers: [{ submitted: true, asrDone: true, transcript: '' }] }), []);
  assert.match(stages.answersBlockersMessage([{ code: 'asr_pending', count: 2 }]), /仍在转写/);
});

test('answersOf：合并视频访谈 ASR，key 用题号', () => {
  const merged = stages.answersOf(
    {
      answers: { Q1: '问卷答' },
      videoAnswers: [
        { questionId: 'qid-1', no: 'I1', transcript: '访谈转写一' },
        { questionId: 'qid-2', transcript: '  访谈转写二  ' },
        { questionId: 'qid-3', transcript: '' }
      ]
    },
    { 'qid-2': 'I2' }
  );
  assert.deepEqual(merged, { Q1: '问卷答', I1: '访谈转写一', I2: '访谈转写二' });
});

test('manager_claims / assess 的 answers 含访谈 ASR（题号键）', () => {
  const claims = getDef('role', 'manager_claims').buildParams({
    run,
    get: makeGet({
      'draft|': { tasks: [{ task_id: 't1', task: '任务' }] },
      'manager_questionnaire|': { questionnaire: { blocks: [] }, interview: [{ no: 'I1', question: '介绍项目' }] },
      'manager_publish|': { questions: [{ no: 'I1', questionId: 'qid-1' }] },
      'manager_answers|': {
        answers: { Q1: 'A' },
        videoAnswers: [{ questionId: 'qid-1', transcript: '我负责迁移' }],
        profileData: { name: '经理' }
      }
    })
  });
  assert.deepEqual(claims.answers, { Q1: 'A', I1: '我负责迁移' });

  const assess = getDef('person', 'assess').buildParams({
    run,
    person,
    get: makeGet({
      'draft|': { tasks: [{ task_id: 't1', task: '任务' }] },
      'revise|': { tasks: [{ task_id: 't1', task: '任务' }] },
      'staff_questionnaire|': { questionnaire: { blocks: [] }, interview: [{ no: 'V1', question: '挑战' }] },
      'staff_publish|': { questions: [{ no: 'V1', questionId: 'vq-1' }] },
      'answers|9': {
        answers: { S01: 'x' },
        videoAnswers: [{ questionId: 'vq-1', transcript: '数据迁移' }]
      }
    })
  });
  assert.deepEqual(assess.answers, { S01: 'x', V1: '数据迁移' });
});

test('inviteDeleteBlock：经理邀请在回收答卷阶段之前可删，之后不可删；参与人邀请答卷提交后不可删', () => {
  const manager = { kind: 'manager' };
  assert.equal(stages.inviteDeleteBlock({ invite: manager, run: { stage: 'manager_send' } }), null);
  assert.equal(stages.inviteDeleteBlock({ invite: manager, run: { stage: 'manager_answers' } }), null);
  assert.ok(stages.inviteDeleteBlock({ invite: manager, run: { stage: 'revise' } }));
  assert.ok(stages.inviteDeleteBlock({ invite: manager, run: { stage: 'await_persons' } }));
  const staff = { kind: 'staff', personId: '1' };
  assert.equal(stages.inviteDeleteBlock({ invite: staff, run: { stage: 'await_persons' }, person: { stage: 'answers' } }), null);
  assert.ok(stages.inviteDeleteBlock({ invite: staff, run: { stage: 'await_persons' }, person: { stage: 'assess' } }));
});

test('runProgress：done 为 100，不开员工问卷时员工问卷阶段不计入', () => {
  assert.equal(stages.runProgress({ stage: 'done', hasStaffQuestionnaire: true }), 100);
  assert.equal(stages.runProgress({ stage: 'draft', hasStaffQuestionnaire: true }), 0);
  // ROLE_STAGES 含 role_publish + role_similarity：有员工卷 21 步、无员工卷 17 步；await_persons 分别为 12/21、8/17
  assert.equal(stages.runProgress({ stage: 'await_persons', hasStaffQuestionnaire: true }), 57);
  assert.equal(stages.runProgress({ stage: 'await_persons', hasStaffQuestionnaire: false }), 47);
});

test('runTodos：列出失败、Role 人工阶段与参与人人工阶段', () => {
  const todos = stages.runTodos({
    run: { stage: 'manager_answers' },
    persons: [
      { id: '1', name: '张三', stage: 'reassess_confirm' },
      { id: '2', name: '李四', stage: 'assess' },
      { id: '3', name: '王五', stage: 'done' }
    ],
    failed: [{ personId: '2', stage: 'assess' }],
    managerInvites: [{ status: 'answered' }, { status: 'sent' }]
  });
  assert.deepEqual(todos, [
    { type: 'failed', scope: 'person', stage: 'assess', personId: '2', personName: '李四' },
    { type: 'manual', scope: 'role', stage: 'manager_answers', action: 'answers', personId: null, answersReady: false, answersBlockers: [{ code: 'no_answers' }], answered: 1, total: 2 },
    { type: 'manual', scope: 'person', stage: 'reassess_confirm', action: 'confirm', personId: '1', personName: '张三' }
  ]);
  assert.deepEqual(stages.runTodos({ run: { stage: 'recall' }, failed: [{ personId: null, stage: 'recall' }] }), [{ type: 'failed', scope: 'role', stage: 'recall', personId: null, personName: '' }]);
});
