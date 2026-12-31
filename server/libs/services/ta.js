const fp = require('fastify-plugin');
const { Op } = require('sequelize');
const { validateTemplateHtml } = require('@kne/message-template');
const { requestAzureChatJson } = require('../utils/llm-runner');
const { formatProjectMessage } = require('../utils/projectMessage');
const {
  STAGES,
  DEFAULT_PIPELINE,
  screeningRulesOf,
  boardStageOf,
  DEFAULT_AI,
  DEFAULT_HUMAN,
  DEFAULT_OFFER,
  runScreening,
  pipelineStages,
  nextStage,
  canMove,
  stageAfterInterview,
  INTERVIEW_DONE_STATUSES,
  isInterviewDone,
  funnelOf,
  cumulativeFunnelOf,
  channelStats,
  timeToHireDays,
  makeCode,
  filterValueOf,
  mapDashboard,
  interviewScoreOf,
  REPORT_FAILED_STATUS,
  isReportFailed,
  mergeRiskFlags,
  hasRiskFlag,
  ranksOf,
  interviewAbilityStats,
  screeningRuleStats,
  normalizeParsedResume,
  boardCardOf,
  lastActivityOf,
  resumeEditOf,
  resumeDraftOf
} = require('../utils/ta-pipeline');
const { normalizeInvitePhone } = require('../utils/invite-phone');
const { canInviteJob, hasActiveInvite, batchActionOf, batchParseErrorOf } = require('../utils/ta-batch');

const SCENE = 'interview';

const httpError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  throw error;
};

const pageOf = ({ currentPage = 1, perPage = 20 } = {}) => {
  const page = Math.max(1, Number(currentPage) || 1);
  const size = Math.min(100, Math.max(1, Number(perPage) || 20));
  return { currentPage: page, perPage: size, offset: (page - 1) * size };
};

const stripQuestionnaire = setting => {
  const next = Object.assign({}, setting || {});
  if (next.questionnaire) {
    next.questionnaire = Object.assign({}, next.questionnaire);
    delete next.questionnaire.hardSkills;
  }
  return next;
};

module.exports = fp(async (fastify, options) => {
  const { models, services } = fastify[options.name];

  const tenantWhere = tenantId => ({ tenantId: String(tenantId) });

  const requireJob = async (tenantId, id) => {
    const job = await models.taJob.findOne({ where: Object.assign({ id }, tenantWhere(tenantId)) });
    if (!job) {
      httpError('职位不存在', 404);
    }
    return job;
  };

  const requireApplication = async (tenantId, id) => {
    const application = await models.taApplication.findOne({
      where: Object.assign({ id }, tenantWhere(tenantId)),
      include: [models.taCandidate, models.taJob, models.taChannel]
    });
    if (!application) {
      httpError('投递不存在', 404);
    }
    if (application.stage === 'screening') {
      await application.update({ stage: 'applied' });
    }
    return application;
  };

  const logStage = async ({ tenantId, applicationId, fromStage, toStage, actor, note }) => {
    await models.taStageLog.create({
      tenantId,
      applicationId,
      fromStage: fromStage || '',
      toStage,
      actor: actor || '',
      note: note || ''
    });
  };

  const moveStage = async ({ application, toStage, actor, note, pipeline }) => {
    if (!canMove(application.stage, toStage, pipeline)) {
      httpError(`不能从 ${application.stage} 转到 ${toStage}`);
    }
    const fromStage = application.stage;
    const patch = { stage: toStage };
    if (toStage === 'hired') {
      patch.hiredAt = new Date();
    }
    if (toStage === 'archived') {
      patch.archivedReason = note || application.archivedReason || '';
    } else if (fromStage === 'archived') {
      patch.archivedReason = '';
    }
    await application.update(patch);
    await logStage({ tenantId: application.tenantId, applicationId: application.id, fromStage, toStage, actor, note });
    return application;
  };

  const ensureDefaultChannels = async job => {
    const existing = await models.taChannel.findAll({ where: { jobId: job.id, tenantId: job.tenantId } });
    if (existing.length) {
      return existing;
    }
    const shareCode = job.shareCode || makeCode('sh');
    if (!job.shareCode) {
      await job.update({ shareCode });
    }
    const rows = [
      { type: 'default', name: 'Default', code: makeCode('df'), status: 'active' },
      { type: 'share', name: 'System share', code: shareCode, status: 'active' },
      { type: 'seek', name: 'Seek', code: makeCode('sk'), status: 'unpublished' }
    ];
    return Promise.all(rows.map(row => models.taChannel.create(Object.assign({ tenantId: job.tenantId, jobId: job.id, meta: {} }, row))));
  };

  const applyUrl = code => {
    const origin = String(fastify.config.ORIGIN || '').replace(/\/$/, '');
    return `${origin}/ta-apply?code=${encodeURIComponent(code)}`;
  };

  const jobView = job => {
    const data = job.toJSON ? job.toJSON() : job;
    return Object.assign({}, data, {
      pipelineConfig: Object.assign({}, DEFAULT_PIPELINE, data.pipelineConfig || {}),
      screeningRules: screeningRulesOf(data.screeningRules || {}),
      aiInterview: Object.assign({}, DEFAULT_AI, data.aiInterview || {}),
      humanInterview: Object.assign({}, DEFAULT_HUMAN, data.humanInterview || {}),
      offerHired: Object.assign({}, DEFAULT_OFFER, data.offerHired || {})
    });
  };

  const listJobs = async ({ tenantId, currentPage, perPage, filter = {}, keyword: keywordQuery }) => {
    const page = pageOf({ currentPage, perPage });
    const where = tenantWhere(tenantId);
    const status = filterValueOf(filter.status);
    if (status) {
      where.status = status;
    }
    const location = filterValueOf(filter.location);
    if (location) {
      where.location = { [Op.like]: `%${location}%` };
    }
    const department = filterValueOf(filter.department);
    if (department) {
      where.department = { [Op.like]: `%${department}%` };
    }
    const keyword = filterValueOf(filter.keyword) || filterValueOf(filter.name) || filterValueOf(keywordQuery);
    if (keyword) {
      where[Op.or] = [{ name: { [Op.like]: `%${keyword}%` } }, { ownerName: { [Op.like]: `%${keyword}%` } }, { department: { [Op.like]: `%${keyword}%` } }];
    }
    const { rows, count } = await models.taJob.findAndCountAll({
      where,
      offset: page.offset,
      limit: page.perPage,
      order: [['updatedAt', 'DESC']]
    });
    const ids = rows.map(item => item.id);
    const applications = ids.length ? await models.taApplication.findAll({ where: { tenantId, jobId: { [Op.in]: ids } } }) : [];
    const pageData = rows.map(job => {
      const apps = applications.filter(item => String(item.jobId) === String(job.id));
      const reportCount = apps.filter(item => item.interviewStatus && isInterviewDone(item.interviewStatus)).length;
      return Object.assign(jobView(job), {
        candidateCount: apps.length,
        applications: apps.length,
        hiredCount: apps.filter(item => item.stage === 'hired').length,
        newReportCount: reportCount,
        reports: reportCount
      });
    });
    return { pageData, totalCount: count };
  };

  const jobKpis = async ({ tenantId }) => {
    const jobs = await models.taJob.findAll({ where: tenantWhere(tenantId) });
    const since30 = new Date(Date.now() - 30 * 86400000);
    const weekStart = new Date();
    weekStart.setHours(0, 0, 0, 0);
    weekStart.setDate(weekStart.getDate() - weekStart.getDay());
    const applications = await models.taApplication.findAll({ where: tenantWhere(tenantId) });
    const weekDone = applications.filter(item => isInterviewDone(item.interviewStatus) && item.updatedAt >= weekStart).length;
    const weekInvited = await models.taInvite.count({ where: Object.assign({ lastSentAt: { [Op.gte]: weekStart } }, tenantWhere(tenantId)) });
    const jobName = id => jobs.find(item => String(item.id) === String(id))?.name || '';
    const mostOf = list => {
      const counts = {};
      list.forEach(item => {
        counts[item.jobId] = (counts[item.jobId] || 0) + 1;
      });
      const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
      return top ? { jobId: top[0], name: jobName(top[0]), count: top[1] } : null;
    };
    const recentCandidates = applications.filter(item => item.createdAt >= since30);
    const recentReports = applications.filter(item => isInterviewDone(item.interviewStatus) && item.updatedAt >= since30);
    return {
      openJobs: jobs.filter(item => item.status === 'active').length,
      newCandidates30d: recentCandidates.length,
      newAiReports: recentReports.length,
      weekCompleted: weekDone,
      weekCompletionRate: weekInvited ? Math.round((weekDone / weekInvited) * 100) : 0,
      mostCandidatesJob: mostOf(recentCandidates),
      mostReportsJob: mostOf(recentReports)
    };
  };

  const createJob = async ({ tenantId, data }) => {
    if (!String(data.name || '').trim()) {
      httpError('请填写职位名称');
    }
    const job = await models.taJob.create({
      tenantId,
      name: data.name,
      department: data.department || '',
      location: data.location || '',
      employmentType: data.employmentType || 'fulltime',
      ownerName: data.ownerName || '',
      ownerEmail: data.ownerEmail || '',
      jd: data.jd || '',
      profile: data.profile || {},
      status: 'draft',
      deadline: data.deadline || null,
      pipelineConfig: Object.assign({}, DEFAULT_PIPELINE, data.pipelineConfig || {}),
      screeningRules: screeningRulesOf(data.screeningRules || {}),
      aiInterview: Object.assign({}, DEFAULT_AI, data.aiInterview || {}),
      humanInterview: await normalizeHumanInterview({ tenantId, language: data.aiInterview?.language, humanInterview: data.humanInterview }),
      offerHired: Object.assign({}, DEFAULT_OFFER, data.offerHired || {})
    });
    await ensureDefaultChannels(job);
    return jobView(job);
  };

  const saveJob = async ({ tenantId, data }) => {
    const job = await requireJob(tenantId, data.id);
    const locked = job.status === 'active';
    const patch = {
      name: data.name ?? job.name,
      department: data.department ?? job.department,
      location: data.location ?? job.location,
      employmentType: data.employmentType ?? job.employmentType,
      ownerName: data.ownerName ?? job.ownerName,
      ownerEmail: data.ownerEmail ?? job.ownerEmail,
      jd: data.jd ?? job.jd,
      profile: data.profile ?? job.profile,
      deadline: data.deadline ?? job.deadline,
      humanInterview: data.humanInterview
        ? await normalizeHumanInterview({
            tenantId,
            language: data.aiInterview?.language || job.aiInterview?.language,
            humanInterview: Object.assign({}, job.humanInterview, data.humanInterview)
          })
        : job.humanInterview,
      offerHired: data.offerHired ? Object.assign({}, job.offerHired, data.offerHired) : job.offerHired
    };
    if (data.pipelineConfig) {
      const current = Object.assign({}, DEFAULT_PIPELINE, job.pipelineConfig || {});
      patch.pipelineConfig = locked
        ? Object.assign({}, current, {
            screening: data.pipelineConfig.screening ?? current.screening,
            interview: data.pipelineConfig.interview ?? current.interview,
            offer: data.pipelineConfig.offer ?? current.offer,
            hired: data.pipelineConfig.hired ?? current.hired
          })
        : Object.assign({}, current, data.pipelineConfig);
    }
    // 职位开启后仍可改筛选条件和筛选后的动作
    if (data.screeningRules) {
      patch.screeningRules = screeningRulesOf(Object.assign({}, job.screeningRules, data.screeningRules));
    }
    if (!locked) {
      if (data.aiInterview) {
        patch.aiInterview = Object.assign({}, job.aiInterview, data.aiInterview);
      }
    } else if (data.aiInterview && Object.prototype.hasOwnProperty.call(data.aiInterview, 'ownerDigest')) {
      patch.aiInterview = Object.assign({}, job.aiInterview, { ownerDigest: !!data.aiInterview.ownerDigest });
    }
    await job.update(patch);
    return jobView(job);
  };

  const parseJd = async ({ jd, language }) => {
    const text = String(jd || '').trim();
    if (!text) {
      httpError('请先粘贴职位描述');
    }
    try {
      const parsed = await requestAzureChatJson(fastify, {
        system: 'Extract a job profile as JSON with keys: name, department, location, employmentType, summary, responsibilities, requirements, skills (string array), minYears (number).',
        user: text,
        maxTokens: 2000
      });
      return parsed || {};
    } catch (e) {
      fastify.log.warn(`TA JD parse fallback: ${e.message}`);
      const firstLine =
        text
          .split('\n')
          .map(line => line.trim())
          .find(Boolean) || '';
      return {
        name: firstLine.slice(0, 80),
        summary: text.slice(0, 400),
        language: language || 'zh-CN',
        skills: [],
        parseFallback: true
      };
    }
  };

  const bindInterviewProject = async ({ tenantId, job }) => {
    const ai = Object.assign({}, DEFAULT_AI, job.aiInterview || {});
    if (!ai.questionModelId || !ai.digitalId) {
      httpError('开启职位前需要选择面试模型和数字人');
    }
    if (job.projectId) {
      await services.aiInterview.saveInterviewProject({
        tenantId,
        body: { id: job.projectId, authentication: 'emailOrPhone' }
      });
      return job.projectId;
    }
    const setting = stripQuestionnaire({
      answerOrder: ai.answerOrder,
      abilityMix: ai.abilityMix,
      autoSendPersonalReport: !!ai.autoSendPersonalReport,
      ownerDigest: !!ai.ownerDigest,
      language: ai.language
    });
    const project = await services.aiInterview.createInterviewProject({
      tenantId,
      body: {
        name: job.name,
        language: ai.language || 'zh-CN',
        description: job.jd || job.name,
        startTime: new Date().toISOString(),
        endTime: job.deadline ? new Date(job.deadline).toISOString() : new Date(Date.now() + 90 * 86400000).toISOString(),
        digitalId: ai.digitalId,
        questionModelId: ai.questionModelId,
        scene: SCENE,
        status: 'closed',
        authentication: 'emailOrPhone',
        setting
      }
    });
    const projectId = project?.id || project?.data?.id;
    if (!projectId) {
      httpError('创建 AI 面试项目失败');
    }
    const rows = await loadModelQuestions({
      tenantId,
      questionModelId: ai.questionModelId,
      digitalId: ai.digitalId
    });
    const selectedIds = Array.isArray(ai.questionIds) ? ai.questionIds.map(String) : [];
    const oralIds = new Set((Array.isArray(ai.oralQuestionIds) ? ai.oralQuestionIds : []).map(String));
    const ordered = selectedIds.length ? selectedIds.map(id => rows.find(item => String(item.questionDigitalId || item.id) === id)).filter(Boolean) : rows;
    const questionIds = [];
    const questionGroups = {};
    ordered.forEach(item => {
      const questionDigitalId = item.questionDigitalId || item.id;
      if (!questionDigitalId || questionIds.includes(String(questionDigitalId))) {
        return;
      }
      const id = String(questionDigitalId);
      questionIds.push(id);
      const dimensionTypes = (item.dimensionTypes || []).slice();
      if (oralIds.has(id) && !dimensionTypes.includes('oral')) {
        dimensionTypes.push('oral');
      }
      if (dimensionTypes.length) {
        questionGroups[id] = { projectDimension: dimensionTypes };
      }
    });
    if (!questionIds.length) {
      httpError('开启职位前需要为所选模型和数字人配置可用题目');
    }
    await services.aiInterview.createProjectQuestions({
      tenantId,
      body: { projectId, questionIds, questionGroups }
    });
    await services.aiInterview.setInterviewProjectStatus({ tenantId, id: projectId, status: 'open' });
    await job.update({ projectId: String(projectId) });
    return String(projectId);
  };

  const activateJob = async ({ tenantId, id }) => {
    const job = await requireJob(tenantId, id);
    if (job.status === 'closed') {
      httpError('已关闭职位不能重新开启');
    }
    const pipeline = Object.assign({}, DEFAULT_PIPELINE, job.pipelineConfig || {});
    if (pipeline.aiInterview) {
      await bindInterviewProject({ tenantId, job });
    }
    await job.update({ status: 'active', openedAt: job.openedAt || new Date() });
    await ensureDefaultChannels(job);
    return jobView(await requireJob(tenantId, id));
  };

  const closeJob = async ({ tenantId, id }) => {
    const job = await requireJob(tenantId, id);
    if (job.projectId) {
      try {
        await services.aiInterview.setInterviewProjectStatus({ tenantId, id: job.projectId, status: 'closed' });
      } catch (e) {
        fastify.log.warn(`TA close project: ${e.message}`);
      }
    }
    await job.update({ status: 'closed', closedAt: new Date() });
    return jobView(job);
  };

  const jobDetail = async ({ tenantId, id }) => {
    const job = await requireJob(tenantId, id);
    const channels = await models.taChannel.findAll({ where: { jobId: job.id, tenantId }, order: [['id', 'ASC']] });
    return Object.assign(jobView(job), {
      channels: channels.map(item => Object.assign(item.toJSON(), { applyUrl: applyUrl(item.code) })),
      locked: job.status === 'active'
    });
  };

  const findCandidate = async ({ tenantId, email, phone }) => (email || phone ? models.taCandidate.findOne({ where: Object.assign({ tenantId }, email ? { email } : { phone }) }) : null);

  const upsertCandidate = async ({ tenantId, name, email, phone, resumeFileId, resumeParsed }) => {
    let candidate = await findCandidate({ tenantId, email, phone });
    if (!candidate) {
      candidate = await models.taCandidate.create({
        tenantId,
        name,
        email: email || '',
        phone: phone || '',
        resumeFileId: resumeFileId || null,
        resumeParsed: resumeParsed || {}
      });
    } else {
      // 没有新文件时：已有简历文件的不覆盖；没有的只补上这次填写的内容
      const current = candidate.resumeParsed || {};
      const filled = Object.fromEntries(Object.entries(resumeParsed || {}).filter(([, value]) => (Array.isArray(value) ? value.length > 0 : value != null && value !== '')));
      const nextParsed = resumeFileId ? filled : candidate.resumeFileId ? {} : Object.assign({}, current, filled);
      await candidate.update({
        name: name || candidate.name,
        email: email || candidate.email,
        phone: phone || candidate.phone,
        resumeFileId: resumeFileId || candidate.resumeFileId,
        resumeParsed: Object.keys(nextParsed).length ? nextParsed : current
      });
    }
    return candidate;
  };

  const resumeParseStale = parsed =>
    !parsed?.resumeEdited &&
    ['educationList', 'workList', 'projectList', 'trainingList'].some(key => Array.isArray(parsed?.[key]) && parsed[key].some(item => item && typeof item === 'object' && !Object.prototype.hasOwnProperty.call(item, 'sofar')));

  const readResumeFile = async (fileId, { force = false } = {}) => {
    const resume = await services.resume.parseFileId({ id: fileId, force });
    const raw = resume?.toJSON ? resume.toJSON() : resume || {};
    return normalizeParsedResume(raw);
  };

  const parseResumeFile = async (fileId, options) => {
    if (!fileId) {
      return {};
    }
    try {
      return await readResumeFile(fileId, options);
    } catch (e) {
      fastify.log.warn(`TA resume parse: ${e.message}`);
      return {};
    }
  };

  const applyScreening = async ({ job, application, parsed }) => {
    const pipeline = Object.assign({}, DEFAULT_PIPELINE, job.pipelineConfig || {});
    if (application.stage === 'screening') {
      await application.update({ stage: 'applied' });
    }
    if (!pipeline.screening) {
      return application;
    }
    const result = runScreening(job.screeningRules, parsed);
    await application.update({ screeningResult: result });
    const rules = screeningRulesOf(job.screeningRules || {});
    if (result.passed) {
      if (rules.passToAi && pipeline.aiInterview && canMove(application.stage, 'ai_interview', pipeline)) {
        await moveStage({ application, toStage: 'ai_interview', actor: 'system', note: 'screening passed', pipeline });
      }
    } else if (rules.failArchive) {
      await moveStage({ application, toStage: 'archived', actor: 'system', note: 'screening failed', pipeline });
    }
    return application;
  };

  const createApplication = async ({ tenantId, job, candidate, channelId }) => {
    const existing = await models.taApplication.findOne({ where: { tenantId, jobId: job.id, candidateId: candidate.id } });
    if (existing) {
      return existing;
    }
    const application = await models.taApplication.create({
      tenantId,
      jobId: job.id,
      candidateId: candidate.id,
      channelId: channelId || null,
      stage: 'applied',
      appliedAt: new Date(),
      screeningResult: {},
      riskFlags: []
    });
    await logStage({ tenantId, applicationId: application.id, fromStage: '', toStage: 'applied', actor: 'system', note: 'applied' });
    await applyScreening({ job, application, parsed: candidate.resumeParsed });
    return application;
  };

  const inviteOne = async ({ tenantId, job, application, candidate, expires, actor }) => {
    if (job.status !== 'active' || !job.projectId) {
      httpError('请先开启职位并绑定 AI 面试项目');
    }
    await services.aiInterview.saveInterviewProject({
      tenantId,
      body: { id: job.projectId, authentication: 'emailOrPhone' }
    });
    const expiresAt = expires || job.deadline || new Date(Date.now() + 14 * 86400000);
    const remote = await services.aiInterview.inviteCandidate({
      tenantId,
      projectId: job.projectId,
      name: candidate.name,
      email: candidate.email,
      phone: normalizeInvitePhone(candidate.phone),
      expires: new Date(expiresAt).toISOString(),
      needLoginShorten: false,
      needNotice: true
    });
    const invite = await models.taInvite.create({
      tenantId,
      jobId: job.id,
      applicationId: application.id,
      inviteId: remote?.id || remote?.inviteId || '',
      clientUserId: remote?.clientUserId || remote?.userId || '',
      expiresAt,
      status: 'invited',
      lastSentAt: new Date()
    });
    await application.update({
      clientUserId: invite.clientUserId || application.clientUserId,
      interviewStatus: 'invited'
    });
    if (application.stage !== 'ai_interview' && canMove(application.stage, 'ai_interview', job.pipelineConfig)) {
      await moveStage({ application, toStage: 'ai_interview', actor: actor || 'system', note: 'invited', pipeline: job.pipelineConfig });
    } else if (application.stage === 'ai_interview') {
      await logStage({ tenantId, applicationId: application.id, fromStage: 'ai_interview', toStage: 'ai_interview', actor: actor || 'system', note: 'invited' });
    }
    return invite;
  };

  const inviteCandidate = async ({ tenantId, jobId, name, email, phone, resumeFileId, resume, expires, actor, sendInvite = false }) => {
    const job = await requireJob(tenantId, jobId);
    // 已核对过的简历以提交内容为准，不再重新解析
    const parsed = resume && typeof resume === 'object' ? resumeDraftOf(resume) : await parseResumeFile(resumeFileId);
    const nextEmail = email || parsed.email;
    const nextPhone = normalizeInvitePhone(phone || parsed.phone);
    if (!nextEmail && !nextPhone) {
      httpError('邮箱或手机至少填写一项');
    }
    const candidate = await upsertCandidate({
      tenantId,
      name: name || parsed.name || 'Candidate',
      email: nextEmail,
      phone: nextPhone,
      resumeFileId,
      resumeParsed: parsed
    });
    const channel = await models.taChannel.findOne({ where: { jobId: job.id, tenantId, type: 'default' } });
    const existing = await models.taApplication.findOne({ where: { tenantId, jobId: job.id, candidateId: candidate.id } });
    const application = await createApplication({ tenantId, job, candidate, channelId: channel?.id });
    if (application.stage === 'archived') {
      // 本次添加后初筛不通过并归档：候选人已经入库，按添加完成返回，由前端关弹窗并刷新
      const screeningFailed = !existing && (application.archivedReason === 'screening failed' || application.screeningResult?.passed === false);
      if (screeningFailed) {
        return { candidate, application, invite: null, screeningFailed: true };
      }
      httpError(application.archivedReason === 'screening failed' || application.screeningResult?.passed === false ? '初筛未通过，已归档' : '该候选人已归档，请先重新加入流程');
    }
    if (!sendInvite) {
      return { candidate, application, invite: null };
    }
    if (!canInviteJob(job)) {
      httpError('该职位没有可用的 AI 面试');
    }
    const invite = await inviteOne({ tenantId, job, application, candidate, expires, actor });
    return { candidate, application, invite };
  };

  const requireBatchJob = async (tenantId, jobId) => {
    const job = await requireJob(tenantId, jobId);
    if (job.status !== 'active') {
      httpError('职位未开放投递');
    }
    return job;
  };

  /** 投递前查重：候选人是否已在该职位中，匹配口径与实际投递一致 */
  const checkBatchInvite = async ({ tenantId, jobId, items = [] }) => {
    const job = await requireBatchJob(tenantId, jobId);
    const results = await Promise.all(
      items.map(async ({ key, email, phone }) => {
        const candidate = await findCandidate({ tenantId, email: String(email || '').trim(), phone: normalizeInvitePhone(phone) });
        const application = candidate ? await models.taApplication.findOne({ where: { tenantId, jobId: job.id, candidateId: candidate.id } }) : null;
        return { key, stage: boardStageOf(application?.stage || '') };
      })
    );
    return { canInvite: canInviteJob(job), results };
  };

  /** 重试时沿用首次投递的候选人，改了联系方式也不会再建一份 */
  const retryBatchApplication = async ({ tenantId, job, applicationId, name, email, phone, resume }) => {
    const application = await requireApplication(tenantId, applicationId);
    const candidate = application.taCandidate;
    if (String(application.jobId) !== String(job.id) || !candidate) {
      httpError('投递记录不存在', 404);
    }
    await candidate.update({ name, email, phone, resumeParsed: Object.assign({}, candidate.resumeParsed, resume ? resumeDraftOf(resume) : {}) });
    return { application, candidate, created: false };
  };

  const joinBatchJob = async ({ tenantId, job, name, email, phone, resumeFileId, resume }) => {
    const candidate = await upsertCandidate({ tenantId, name, email, phone, resumeFileId, resumeParsed: resume ? resumeDraftOf(resume) : {} });
    const existing = await models.taApplication.findOne({ where: { tenantId, jobId: job.id, candidateId: candidate.id } });
    if (existing) {
      return { application: existing, candidate, created: false };
    }
    const channel = await models.taChannel.findOne({ where: { jobId: job.id, tenantId, type: 'default' } });
    return { application: await createApplication({ tenantId, job, candidate, channelId: channel?.id }), candidate, created: true };
  };

  const submitBatchItem = async ({ tenantId, job, item, sendInvite, expires, actor }) => {
    const name = String(item.name || '').trim();
    const email = String(item.email || '').trim();
    const phone = normalizeInvitePhone(item.phone);
    if (!name) {
      httpError('请填写姓名');
    }
    if (!email && !phone) {
      httpError('邮箱或手机至少填写一项');
    }
    const input = { tenantId, job, name, email, phone, resumeFileId: item.resumeFileId, resume: item.resume };
    const { application, candidate, created } = item.applicationId ? await retryBatchApplication(Object.assign({ applicationId: item.applicationId }, input)) : await joinBatchJob(input);
    const invites = sendInvite ? await models.taInvite.findAll({ where: { tenantId, applicationId: application.id } }) : [];
    const action = batchActionOf({ stage: application.stage, created, sendInvite, invited: hasActiveInvite(invites), pipeline: job.pipelineConfig });
    if (action === 'archived') {
      httpError('该候选人已归档，请先重新加入流程');
    }
    if (action !== 'invite') {
      return { ok: true, status: action, applicationId: application.id };
    }
    try {
      await inviteOne({ tenantId, job, application, candidate, expires, actor });
      return { ok: true, status: 'invited', applicationId: application.id };
    } catch (e) {
      return { ok: false, joined: true, applicationId: application.id, error: e.message };
    }
  };

  const batchInvite = async ({ tenantId, jobId, items = [], sendInvite = true, expires, actor }) => {
    const job = await requireBatchJob(tenantId, jobId);
    const results = [];
    for (const item of items) {
      try {
        results.push(Object.assign({ key: item.key }, await submitBatchItem({ tenantId, job, item, sendInvite: sendInvite && canInviteJob(job), expires, actor })));
      } catch (e) {
        results.push({ key: item.key, ok: false, error: e.message });
      }
    }
    return { results };
  };

  const listInvites = async ({ tenantId, jobId, currentPage, perPage }) => {
    const page = pageOf({ currentPage, perPage });
    const where = tenantWhere(tenantId);
    if (jobId) {
      where.jobId = jobId;
    }
    const { rows, count } = await models.taInvite.findAndCountAll({
      where,
      include: [{ model: models.taApplication, include: [models.taCandidate] }],
      offset: page.offset,
      limit: page.perPage,
      order: [['createdAt', 'DESC']]
    });
    return { pageData: rows, totalCount: count };
  };

  /** 给已在流程中的候选人发 AI 面试邀请 */
  const inviteApplication = async ({ tenantId, id, expires, actor }) => {
    const application = await requireApplication(tenantId, id);
    const { taJob: job, taCandidate: candidate, stage } = application;
    if (!canInviteJob(job)) {
      httpError('该职位没有可用的 AI 面试');
    }
    if (stage === 'archived' || (stage !== 'ai_interview' && !canMove(stage, 'ai_interview', job.pipelineConfig))) {
      httpError('候选人当前阶段不能发送 AI 面试邀请');
    }
    if (!candidate?.email && !candidate?.phone) {
      httpError('邮箱或手机至少填写一项');
    }
    const invites = await models.taInvite.findAll({ where: { tenantId, applicationId: application.id } });
    if (hasActiveInvite(invites)) {
      httpError('候选人已有有效的邀请，请使用重新发送');
    }
    return inviteOne({ tenantId, job, application, candidate, expires, actor });
  };

  const resendInvite = async ({ tenantId, id, expires }) => {
    const invite = await models.taInvite.findOne({ where: Object.assign({ id }, tenantWhere(tenantId)) });
    if (!invite) {
      httpError('邀请不存在', 404);
    }
    const job = await requireJob(tenantId, invite.jobId);
    await services.aiInterview.resendInvite({ tenantId, body: { id: invite.inviteId, projectId: job.projectId, expires } });
    await invite.update({ status: 'resent', lastSentAt: new Date(), expiresAt: expires });
    return invite;
  };

  const modifyInviteExpires = async ({ tenantId, id, expires }) => {
    const invite = await models.taInvite.findOne({ where: Object.assign({ id }, tenantWhere(tenantId)) });
    if (!invite) {
      httpError('邀请不存在', 404);
    }
    const job = await requireJob(tenantId, invite.jobId);
    await services.aiInterview.modifyInviteExpires({
      tenantId,
      body: { id: invite.inviteId, projectId: job.projectId, expires }
    });
    await invite.update({ expiresAt: expires });
    return invite;
  };

  const findRemoteInvite = async ({ tenantId, projectId, inviteId }) => {
    const perPage = 100;
    for (let currentPage = 1; ; currentPage += 1) {
      const remote = await services.aiInterview.listInvites({ tenantId, projectId, currentPage, perPage });
      const rows = remote?.pageData || [];
      const row = rows.find(item => String(item.id) === String(inviteId));
      if (row || rows.length < perPage) {
        return row || null;
      }
    }
  };

  /** 作废 AI 面试：链接立即失效，已进入的面试记录一并取消；之后可以重新邀请 */
  const cancelInvite = async ({ tenantId, id, actor }) => {
    const invite = await models.taInvite.findOne({ where: Object.assign({ id }, tenantWhere(tenantId)) });
    if (!invite) {
      httpError('邀请不存在', 404);
    }
    if (invite.status === 'canceled') {
      return invite;
    }
    const application = await requireApplication(tenantId, invite.applicationId);
    const job = await requireJob(tenantId, invite.jobId);
    // 候选人可能刚进入或刚答完，本地状态还没同步，以远端为准
    const remote = await findRemoteInvite({ tenantId, projectId: job.projectId, inviteId: invite.inviteId });
    if (isInterviewDone(remote?.clientUser?.status || application.interviewStatus)) {
      httpError('候选人已完成 AI 面试，不能作废');
    }
    // 开放接口没有撤回邀请：先让链接过期，否则取消面试记录后候选人仍能用原链接重新进入
    await services.aiInterview.modifyInviteExpires({ tenantId, body: { id: invite.inviteId, projectId: job.projectId, expires: new Date().toISOString() } });
    if (remote?.clientUser?.id && remote.clientUser.status !== 'cancel') {
      await services.aiInterview.cancelInterview({ tenantId, body: { id: String(remote.clientUser.id) } });
    }
    await invite.update({ status: 'canceled' });
    await application.update({ interviewStatus: 'canceled', interviewId: null, clientUserId: null, riskFlags: [] });
    await logStage({ tenantId, applicationId: application.id, fromStage: application.stage, toStage: application.stage, actor, note: 'invite canceled' });
    return invite;
  };

  const listApplications = async ({ tenantId, jobId, currentPage, perPage, filter = {}, keyword: keywordQuery }) => {
    const page = pageOf({ currentPage, perPage });
    const where = tenantWhere(tenantId);
    if (jobId) {
      where.jobId = jobId;
    }
    const stage = filterValueOf(filter.stage);
    if (stage) {
      where.stage = stage === 'applied' ? { [Op.in]: ['applied', 'screening'] } : stage;
    }
    if (filterValueOf(filter.interview) === 'done') {
      where.interviewStatus = { [Op.in]: INTERVIEW_DONE_STATUSES };
    }
    const jobFilter = filterValueOf(filter.jobId);
    if (jobFilter) {
      where.jobId = jobFilter;
    }
    const include = [{ model: models.taCandidate, required: true }, { model: models.taJob }, { model: models.taChannel }];
    const keyword = filterValueOf(filter.keyword) || filterValueOf(keywordQuery);
    if (keyword) {
      include[0].where = {
        [Op.or]: [{ name: { [Op.like]: `%${keyword}%` } }, { email: { [Op.like]: `%${keyword}%` } }]
      };
    }
    const { rows, count } = await models.taApplication.findAndCountAll({
      where,
      include,
      offset: page.offset,
      limit: page.perPage,
      order: [['updatedAt', 'DESC']]
    });
    const related = { where: Object.assign({ applicationId: rows.map(item => item.id) }, tenantWhere(tenantId)), order: [['createdAt', 'ASC']] };
    const [logs, invites, interviews] = rows.length ? await Promise.all([models.taStageLog.findAll(related), models.taInvite.findAll(related), models.taInterview.findAll(related)]) : [[], [], []];
    const ofApplication = (list, id) => list.filter(row => String(row.applicationId) === String(id));
    const pageData = rows.map(item => {
      const history = { logs: ofApplication(logs, item.id), invites: ofApplication(invites, item.id) };
      return Object.assign(item.toJSON(), {
        stage: boardStageOf(item.stage),
        card: boardCardOf(Object.assign({ application: item }, history)),
        lastActivity: lastActivityOf(history),
        // 与详情接口一致按时间倒序，供列表判断可用操作
        invites: history.invites.slice().reverse(),
        interviews: ofApplication(interviews, item.id).reverse()
      });
    });
    return { pageData, totalCount: count };
  };

  const BOARD_PAGE_SIZE = 20;

  const boardPageOf = async ({ tenantId, jobId, stage, currentPage = 1 }) => {
    const page = pageOf({ currentPage, perPage: BOARD_PAGE_SIZE });
    const applications = await models.taApplication.findAll({
      where: { tenantId, jobId, stage: stage === 'applied' ? { [Op.in]: ['applied', 'screening'] } : stage },
      include: [models.taCandidate, models.taChannel],
      order: [
        ['updatedAt', 'DESC'],
        ['id', 'DESC']
      ],
      offset: page.offset,
      limit: page.perPage
    });
    if (!applications.length) {
      return [];
    }
    const related = { where: { tenantId, applicationId: applications.map(item => item.id) }, order: [['createdAt', 'ASC']] };
    const [logs, invites, interviews] = await Promise.all([models.taStageLog.findAll(related), models.taInvite.findAll(related), models.taInterview.findAll(related)]);
    const ofApplication = (rows, id) => rows.filter(row => String(row.applicationId) === String(id));
    return applications.map(item => {
      const history = { logs: ofApplication(logs, item.id), invites: ofApplication(invites, item.id) };
      return Object.assign(item.toJSON(), {
        stage: boardStageOf(item.stage),
        card: boardCardOf(Object.assign({ application: item }, history)),
        // 与详情接口一致按时间倒序，供看板卡片判断可用操作
        invites: history.invites.slice().reverse(),
        interviews: ofApplication(interviews, item.id).reverse()
      });
    });
  };

  /** 看板每列先返回第一页，统计数按全部投递计算 */
  const pipelineBoard = async ({ tenantId, jobId }) => {
    const job = await requireJob(tenantId, jobId);
    const applications = await models.taApplication.findAll({ where: { tenantId, jobId }, attributes: ['stage', 'channelId', 'interviewStatus'] });
    const funnel = funnelOf(applications);
    const columns = await Promise.all(
      STAGES.filter(stage => stage !== 'screening').map(async stage => {
        const total = applications.filter(item => boardStageOf(item.stage) === stage).length;
        return { stage, total, items: total ? await boardPageOf({ tenantId, jobId, stage }) : [] };
      })
    );
    const channelCounts = {};
    applications.forEach(item => {
      if (item.channelId) {
        channelCounts[item.channelId] = (channelCounts[item.channelId] || 0) + 1;
      }
    });
    const readyReports = applications.filter(item => isInterviewDone(item.interviewStatus) && item.interviewStatus !== REPORT_FAILED_STATUS).length;
    return { job: jobView(job), columns, funnel, channelCounts, readyReports, perPage: BOARD_PAGE_SIZE };
  };

  const pipelineColumn = async ({ tenantId, jobId, stage, currentPage }) => {
    await requireJob(tenantId, jobId);
    if (!STAGES.includes(stage)) {
      httpError('阶段不存在');
    }
    return { items: await boardPageOf({ tenantId, jobId, stage, currentPage }) };
  };

  const applicationDetail = async ({ tenantId, id }) => {
    const application = await requireApplication(tenantId, id);
    const notes = await models.taNote.findAll({ where: { applicationId: id, tenantId }, order: [['createdAt', 'DESC']] });
    const logs = await models.taStageLog.findAll({ where: { applicationId: id, tenantId }, order: [['createdAt', 'ASC']] });
    const invites = await models.taInvite.findAll({ where: { applicationId: id, tenantId }, order: [['createdAt', 'DESC']] });
    const interviews = await models.taInterview.findAll({ where: { applicationId: id, tenantId }, order: [['createdAt', 'DESC']] });
    const candidate = application.taCandidate;
    let parsedSource = candidate?.resumeParsed || {};
    if (candidate?.resumeFileId && resumeParseStale(parsedSource)) {
      const refreshed = await parseResumeFile(candidate.resumeFileId, { force: true });
      if (refreshed && Object.keys(refreshed).length) {
        await candidate.update({ resumeParsed: refreshed });
        parsedSource = refreshed;
      }
    }
    let fileUrl = '';
    let filename = parsedSource.filename || candidate?.resumeParsed?.filename || '';
    if (candidate?.resumeFileId) {
      try {
        fileUrl = await fastify.fileManager.services.getFileUrl({ id: candidate.resumeFileId });
      } catch (e) {
        fileUrl = `${String(fastify.config.ORIGIN || '').replace(/\/$/, '')}/api/v1/static/file-id/${encodeURIComponent(candidate.resumeFileId)}`;
      }
      if (!filename) {
        try {
          const file = await fastify.fileManager.services.fileRecord.getFileInstance({ id: candidate.resumeFileId });
          filename = file?.filename || '';
        } catch (e) {
          filename = '';
        }
      }
    }
    return {
      application,
      offerError: application.offerStatus === 'failed' ? await services.taOffer.failureOf(id) : '',
      notes,
      logs,
      invites,
      interviews,
      resume: {
        fileId: candidate?.resumeFileId || '',
        filename,
        parsed: normalizeParsedResume(parsedSource),
        fileUrl
      }
    };
  };

  const saveApplicationResume = async ({ tenantId, id, resume }) => {
    if (!resume || typeof resume !== 'object') {
      httpError('简历内容无效', 400);
    }
    const application = await requireApplication(tenantId, id);
    const candidate = application.taCandidate;
    if (!candidate) {
      httpError('候选人不存在', 404);
    }
    const current = candidate.resumeParsed && typeof candidate.resumeParsed === 'object' ? candidate.resumeParsed : {};
    const patch = resumeEditOf(resume);
    const next = normalizeParsedResume(Object.assign({}, current, patch, { resumeEdited: true }));
    const update = { resumeParsed: next };
    if (String(next.name || '').trim()) {
      update.name = String(next.name).trim();
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'email')) {
      update.email = String(patch.email || '').trim();
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'phone')) {
      update.phone = String(patch.phone || '').trim();
    }
    await candidate.update(update);
    return applicationDetail({ tenantId, id });
  };

  const advanceApplication = async ({ tenantId, id, stage, note, actor }) => {
    const application = await requireApplication(tenantId, id);
    const job = application.taJob || (await requireJob(tenantId, application.jobId));
    const fromArchived = application.stage === 'archived';
    if (fromArchived && !stage) {
      httpError('请选择重新加入的阶段');
    }
    const target = stage || nextStage(application.stage, job.pipelineConfig);
    if (fromArchived && !pipelineStages(job.pipelineConfig).includes(target)) {
      httpError('该阶段未开启');
    }
    await moveStage({ application, toStage: target, actor, note: note || (fromArchived ? 'restored' : note), pipeline: job.pipelineConfig });
    // 重新加入已投递时按当前筛选条件重跑，通过/不通过仍走职位上的筛选后动作
    if (fromArchived && target === 'applied') {
      await applyScreening({ job, application, parsed: application.taCandidate?.resumeParsed });
    }
    return applicationDetail({ tenantId, id });
  };

  const archiveApplication = async ({ tenantId, id, reason, actor }) => {
    const application = await requireApplication(tenantId, id);
    // archivedReason 与阶段日志 note 都是 STRING(255)
    const note =
      String(reason || '')
        .trim()
        .slice(0, 255) || 'manual';
    await moveStage({ application, toStage: 'archived', actor, note });
    return applicationDetail({ tenantId, id });
  };

  // 标记由系统添加，用户只能删除；manual 是改版前用户手填的标记，screening 由归档原因得出，没有存过记录
  const removeFlag = async ({ tenantId, id, key }) => {
    const application = await requireApplication(tenantId, id);
    if (key === 'manual') {
      await application.update({ flag: '' });
      return application;
    }
    const riskFlags = application.riskFlags || [];
    if (key !== 'screening' && !riskFlags.some(item => item.key === key)) {
      httpError('标记不存在', 404);
    }
    await application.update({ riskFlags: [...riskFlags.filter(item => item.key !== key), { key, removed: true }] });
    return application;
  };

  const addNote = async ({ tenantId, id, content, author }) => {
    await requireApplication(tenantId, id);
    return models.taNote.create({ tenantId, applicationId: id, content, author: author || '' });
  };

  const requireNote = async (tenantId, id) => {
    const note = await models.taNote.findOne({ where: Object.assign({ id }, tenantWhere(tenantId)) });
    if (!note) {
      httpError('备注不存在', 404);
    }
    return note;
  };

  const updateNote = async ({ tenantId, id, content }) => {
    if (!String(content || '').trim()) {
      httpError('备注内容不能为空');
    }
    const note = await requireNote(tenantId, id);
    await note.update({ content });
    return note;
  };

  const removeNote = async ({ tenantId, id }) => {
    const note = await requireNote(tenantId, id);
    await note.destroy();
    return { id: note.id };
  };

  const interviewReport = async ({ tenantId, id }) => {
    const application = await requireApplication(tenantId, id);
    const setting = await services.aiInterview.detail({ tenantId });
    let interview = null;
    if (application.interviewId) {
      interview = await services.aiInterview.getInterviewDetail({ tenantId, id: application.interviewId });
      const riskFlags = mergeRiskFlags(application.riskFlags, interview?.feedback);
      const keysOf = list => list.map(item => item.key).join();
      if (keysOf(riskFlags) !== keysOf(application.riskFlags || [])) {
        await application.update({ riskFlags });
      }
    }
    return {
      application,
      interview,
      remote: { url: setting.cdnUrl, version: setting.version },
      apiHost: setting.apiUrl ? services.aiInterview.getAjaxBaseUrl(setting.apiUrl) : ''
    };
  };

  // 与发送时同一套查找规则：租户启用的模板优先，其次系统模板
  const findMailTemplate = async ({ tenantId, language }) => {
    const code = `TAHUMANINTERVIEW[${language === 'en-US' ? 'en-US' : 'zh-CN'}]`;
    const model = fastify.message?.models?.template;
    if (!model) {
      return null;
    }
    for (const key of [String(tenantId), '']) {
      const rows = await model.findAll({ where: { code, type: 0, tenantId: key }, order: [['level', 'DESC']] });
      const target = rows.find(item => Number(item.status) === 0);
      if (target) {
        return { template: target, customized: key !== '' };
      }
    }
    return null;
  };

  // 与 AI 面试邀请函同一套版式；主题格式对齐 AI 面试的「[职位]AI视频面试 邀请函」
  /** 公司 Logo 的固定链接：字段里存的是文件 id（可能带 ?文件名），不使用会过期的存储签名地址 */
  const logoUrlOf = logo => {
    const value = String(logo?.id || logo || '').trim();
    const id = value.match(/\/file-id\/([^/?#]+)/)?.[1] || (/^https?:/i.test(value) ? '' : value.split('?')[0]);
    return id ? `${String(fastify.config.ORIGIN || '').replace(/\/$/, '')}/api/v1/static/file-id/${encodeURIComponent(id)}` : '';
  };

  const humanInterviewMailProps = async ({ tenantId, language, candidateName, jobName, scheduledAt, location }) => {
    let tenant = null;
    try {
      tenant = await fastify.tenant.services.tenant.detail({ id: tenantId });
    } catch (e) {
      fastify.log.warn(`TA mail tenant: ${e.message}`);
    }
    const plain = tenant && typeof tenant.get === 'function' ? tenant.get({ plain: true }) : tenant;
    return {
      themeColor: plain?.themeColor || '#4183F0',
      companyName: plain?.company?.name || plain?.name || '',
      logoUrl: logoUrlOf(plain?.logo || plain?.company?.logo),
      candidateName: candidateName || '',
      jobName: jobName || '',
      scheduledAt: scheduledAt || (await formatProjectMessage(fastify, language, 'ta.toBeConfirmed', {}, options.name)),
      location: location || (await formatProjectMessage(fastify, language, 'ta.toBeConfirmed', {}, options.name))
    };
  };

  const humanInterviewTemplate = async ({ tenantId, language }) => {
    const found = await findMailTemplate({ tenantId, language });
    if (!found) {
      return null;
    }
    const tpl = found.template.get({ plain: true });
    const props = await humanInterviewMailProps({ tenantId, language, candidateName: '', jobName: '', scheduledAt: '', location: '' });
    return {
      code: tpl.code,
      name: tpl.name,
      customized: found.customized,
      subject: String(tpl.subject || ''),
      html: String(tpl.content || ''),
      themeColor: props.themeColor,
      companyName: props.companyName
    };
  };

  const sameTemplateText = (left, right) =>
    String(left || '')
      .replace(/\r\n/g, '\n')
      .trim() ===
    String(right || '')
      .replace(/\r\n/g, '\n')
      .trim();

  const normalizeHumanInterview = async ({ tenantId, language, humanInterview }) => {
    const next = Object.assign({}, DEFAULT_HUMAN, humanInterview || {});
    const html = String(next.html || '').trim();
    const subject = String(next.subject || '').trim();
    if (!html) {
      return Object.assign({}, next, { subject: '', html: '' });
    }
    const checked = validateTemplateHtml(html);
    if (!checked.ok) {
      httpError(checked.error || '邀请邮件模板无法编译');
    }
    if (subject) {
      const subjectChecked = validateTemplateHtml(subject);
      if (!subjectChecked.ok) {
        httpError(subjectChecked.error || '邀请邮件主题无法编译');
      }
    }
    const found = await findMailTemplate({ tenantId, language });
    const system = found ? found.template.get({ plain: true }) : null;
    if (system && sameTemplateText(html, system.content) && sameTemplateText(subject, system.subject)) {
      return Object.assign({}, next, { subject: '', html: '' });
    }
    return Object.assign({}, next, { subject, html });
  };

  const upsertInviteTemplate = async ({ tenantId, code, language, subject, html }) => {
    const model = fastify.message?.models?.template;
    if (!model) {
      httpError('邮件模板不可用');
    }
    const where = { code, type: 0, level: 1, tenantId: String(tenantId) };
    const name = await formatProjectMessage(fastify, language, 'ta.interviewInviteName', {}, options.name);
    const row = await model.findOne({ where });
    if (row) {
      await row.update({ subject, content: html, status: 0, name });
      return;
    }
    await model.create(Object.assign({}, where, { subject, content: html, status: 0, name }));
  };

  // 未传 html 用职位模板；传了且与职位模板不同，则只对这位候选人生效，不改职位模板
  const resolveInviteTemplate = async ({ tenantId, job, applicationId, subject, html }) => {
    const language = job.aiInterview?.language === 'en-US' ? 'en-US' : 'zh-CN';
    const jobTemplate = { subject: String(job.humanInterview?.subject || '').trim(), html: String(job.humanInterview?.html || '').trim() };
    const custom = String(html || '').trim() ? await normalizeHumanInterview({ tenantId, language, humanInterview: { subject, html } }) : jobTemplate;
    const same = sameTemplateText(custom.html, jobTemplate.html) && sameTemplateText(custom.subject, jobTemplate.subject);
    if (!custom.html || same) {
      // 停用这位候选人上一次的专属模板，重发时不会误用旧内容
      await fastify.message?.models?.template?.update({ status: 1 }, { where: { code: `TAAPPLICATIONINVITE[${applicationId}]`, type: 0, level: 1, tenantId: String(tenantId) } });
    }
    if (!custom.html) {
      return { code: `TAHUMANINTERVIEW[${language}]` };
    }
    const code = same ? `TAJOBINVITE[${job.id}]` : `TAAPPLICATIONINVITE[${applicationId}]`;
    await upsertInviteTemplate({ tenantId, code, language, subject: custom.subject || job.name, html: custom.html });
    return { code, level: 1 };
  };

  const resolveResendTemplate = async ({ tenantId, job, applicationId }) => {
    const code = `TAAPPLICATIONINVITE[${applicationId}]`;
    const own = await fastify.message?.models?.template?.findOne({ where: { code, type: 0, level: 1, tenantId: String(tenantId), status: 0 } });
    return own ? { code, level: 1 } : resolveInviteTemplate({ tenantId, job, applicationId });
  };

  const sendOffer = async ({ tenantId, id, templateId, values, email, actor }) => {
    const application = await requireApplication(tenantId, id);
    const job = application.taJob;
    if (job.offerHired && job.offerHired.offerEnabled === false) {
      httpError('该职位未开启 Offer');
    }
    const stages = pipelineStages(job.pipelineConfig);
    const offerIndex = stages.indexOf('offer');
    const beforeOffer = offerIndex > 0 ? stages[offerIndex - 1] : '';
    if (application.stage !== 'offer' && application.stage !== beforeOffer) {
      httpError('当前阶段不能发送 Offer');
    }
    const { to } = await services.taOffer.requireSendable({ tenantId, application, templateId, values, email });
    // 条件更新，避免同时点两次发出两封
    const previous = application.offerStatus || '';
    const [claimed] = await models.taApplication.update({ offerStatus: 'sending' }, { where: { id: application.id, tenantId, offerStatus: { [Op.or]: [{ [Op.ne]: 'sending' }, { [Op.is]: null }] } } });
    if (!claimed) {
      httpError('Offer 正在发送，请等待完成');
    }
    try {
      await services.taOffer.startTask({ tenantId, application, templateId, values, email: to, actor });
    } catch (e) {
      await models.taApplication.update({ offerStatus: previous }, { where: { id: application.id, tenantId } });
      throw e;
    }
    return applicationDetail({ tenantId, id });
  };

  const onOfferSent = async ({ task }) => {
    const { tenantId, applicationId, actor, fromStage } = task.input;
    const application = await requireApplication(tenantId, applicationId);
    await application.update({ offerStatus: 'sent' });
    // 发送期间阶段被人改过就不再推进
    if (application.stage === fromStage && fromStage !== 'offer' && canMove(fromStage, 'offer')) {
      await moveStage({ application, toStage: 'offer', actor, note: 'offer sent' });
    }
  };

  const onOfferFailed = async ({ task }) => {
    const { tenantId, applicationId } = task.input;
    await models.taApplication.update({ offerStatus: 'failed' }, { where: { id: applicationId, tenantId, offerStatus: 'sending' } });
  };

  const markHired = async ({ tenantId, id, actor }) => {
    const application = await requireApplication(tenantId, id);
    const job = application.taJob;
    if (job?.offerHired && job.offerHired.hiredEnabled === false) {
      httpError('该职位未开启入职');
    }
    const stages = pipelineStages(job.pipelineConfig);
    const hiredIndex = stages.indexOf('hired');
    const beforeHired = hiredIndex > 0 ? stages[hiredIndex - 1] : '';
    if (application.stage !== beforeHired && application.stage !== 'offer') {
      httpError('当前阶段不能确认入职');
    }
    await application.update({ offerStatus: application.offerStatus || 'accepted' });
    await moveStage({ application, toStage: 'hired', actor, note: 'hired' });
    return applicationDetail({ tenantId, id });
  };

  const listChannels = async ({ tenantId, jobId }) => {
    const job = await requireJob(tenantId, jobId);
    const channels = await ensureDefaultChannels(job);
    return channels.map(item => Object.assign(item.toJSON(), { applyUrl: applyUrl(item.code) }));
  };

  const saveChannel = async payload => {
    const { tenantId, jobId } = payload;
    const data = payload.data && typeof payload.data === 'object' ? payload.data : payload;
    await requireJob(tenantId, jobId);
    if (data.id) {
      const channel = await models.taChannel.findOne({ where: { id: data.id, tenantId, jobId } });
      if (!channel) {
        httpError('渠道不存在', 404);
      }
      await channel.update({ name: data.name ?? channel.name, status: data.status ?? channel.status, meta: Object.assign({}, channel.meta, data.meta || {}) });
      return Object.assign(channel.toJSON(), { applyUrl: applyUrl(channel.code) });
    }
    const channel = await models.taChannel.create({
      tenantId,
      jobId,
      type: data.type || 'custom',
      name: data.name,
      code: makeCode('cu'),
      status: 'active',
      meta: data.meta || {}
    });
    return Object.assign(channel.toJSON(), { applyUrl: applyUrl(channel.code) });
  };

  const publishSeek = async ({ tenantId, jobId, published }) => {
    const channel = await models.taChannel.findOne({ where: { tenantId, jobId, type: 'seek' } });
    if (!channel) {
      httpError('Seek 渠道不存在', 404);
    }
    await channel.update({
      status: published ? 'published' : 'unpublished',
      meta: Object.assign({}, channel.meta, { lastActionAt: new Date().toISOString(), apiConnected: false })
    });
    return channel;
  };

  const publicJob = async ({ code }) => {
    const channel = await models.taChannel.findOne({ where: { code } });
    if (!channel || channel.status === 'closed') {
      httpError('投递链接无效', 404);
    }
    const job = await models.taJob.findByPk(channel.jobId);
    if (!job || job.status !== 'active') {
      httpError('职位未开放投递', 404);
    }
    return {
      job: { id: job.id, name: job.name, department: job.department, location: job.location, jd: job.jd, deadline: job.deadline },
      channel: { id: channel.id, name: channel.name, type: channel.type, code: channel.code }
    };
  };

  const publicApply = async ({ code, name, email, phone, resumeFileId }) => {
    const channel = await models.taChannel.findOne({ where: { code } });
    if (!channel) {
      httpError('投递链接无效', 404);
    }
    const job = await models.taJob.findByPk(channel.jobId);
    if (!job || job.status !== 'active') {
      httpError('职位未开放投递');
    }
    const parsed = await parseResumeFile(resumeFileId);
    const candidate = await upsertCandidate({
      tenantId: job.tenantId,
      name: name || parsed.name || 'Candidate',
      email,
      phone,
      resumeFileId,
      resumeParsed: parsed
    });
    const application = await createApplication({ tenantId: job.tenantId, job, candidate, channelId: channel.id });
    return { applicationId: application.id, stage: boardStageOf(application.stage), screeningResult: application.screeningResult };
  };

  const parseResume = async ({ id }) => parseResumeFile(id);

  /** 批量核对用：失败只返回原因码，堆栈留在服务端日志 */
  const parseBatchResume = async ({ id, force }) => {
    try {
      return { resume: await readResumeFile(id, { force }) };
    } catch (e) {
      fastify.log.warn(`TA batch resume parse: ${e.stack || e.message}`);
      return { error: batchParseErrorOf(e) };
    }
  };

  const publicParseResume = async ({ code, id }) => {
    await publicJob({ code });
    return parseResumeFile(id);
  };

  const publicUpload = async ({ code, file }) => {
    await publicJob({ code });
    if (!file) {
      httpError('请上传简历文件');
    }
    const uploaded = await fastify.fileManager.services.uploadToFileSystem({ file });
    const id = uploaded?.id || uploaded;
    return { id, filename: file.filename };
  };

  const syncJobInvites = async (job, { throwOnError = false } = {}) => {
    try {
      const remote = await services.aiInterview.listInvites({ tenantId: job.tenantId, projectId: job.projectId, currentPage: 1, perPage: 100 });
      const rows = remote?.pageData || remote?.list || [];
      for (const row of rows) {
        const inviteId = String(row.id || row.inviteId || '');
        if (!inviteId) {
          continue;
        }
        const invite = await models.taInvite.findOne({ where: { tenantId: job.tenantId, jobId: job.id, inviteId } });
        if (!invite || invite.status === 'canceled') {
          continue;
        }
        const clientUserId = String(row.clientUser?.id || invite.clientUserId || '');
        await invite.update({
          status: row.status || invite.status,
          clientUserId: clientUserId || invite.clientUserId,
          shorten: row.shorten || row.shortenUrl || invite.shorten
        });
        if (clientUserId) {
          await models.taApplication.update({ clientUserId }, { where: { id: invite.applicationId, tenantId: job.tenantId } });
        }
      }
    } catch (e) {
      if (throwOnError) {
        throw e;
      }
      fastify.log.warn(`TA sync invites ${job.id}: ${e.message}`);
    }
  };

  const syncJobInterviews = async (job, { throwOnError = false } = {}) => {
    if (!job.projectId) {
      return 0;
    }
    await syncJobInvites(job, { throwOnError });
    let updated = 0;
    try {
      const interviews = await services.aiInterview.getInterviewList({ tenantId: job.tenantId, projectId: job.projectId, currentPage: 1, perPage: 100 });
      const rows = interviews?.pageData || [];
      for (const row of rows) {
        const clientUserId = String(row.id || '');
        const application = clientUserId ? await models.taApplication.findOne({ where: { tenantId: job.tenantId, jobId: job.id, clientUserId } }) : null;
        if (!application) {
          continue;
        }
        const reportFailed = isReportFailed(row);
        const status = reportFailed ? REPORT_FAILED_STATUS : row.status || row.interviewStatus || '';
        const score = reportFailed ? null : (interviewScoreOf(row) ?? application.aiScore);
        await application.update({
          interviewId: String(row.id || application.interviewId || ''),
          interviewStatus: status,
          aiScore: score == null ? null : Number(score),
          aiRank: score == null ? null : application.aiRank,
          riskFlags: mergeRiskFlags(application.riskFlags, row.feedback)
        });
        if (isInterviewDone(status) && application.stage === 'ai_interview') {
          await moveStage({ application, toStage: stageAfterInterview(job.pipelineConfig), actor: 'sync', note: 'interview completed' });
        }
        updated += 1;
      }
      const ranked = await models.taApplication.findAll({
        where: { tenantId: job.tenantId, jobId: job.id, aiScore: { [Op.ne]: null } },
        order: [['aiScore', 'DESC']]
      });
      const ranks = ranksOf(ranked.map(item => item.aiScore));
      for (let i = 0; i < ranked.length; i += 1) {
        await ranked[i].update({ aiRank: ranks[i] });
      }
    } catch (e) {
      if (throwOnError) {
        throw e;
      }
      fastify.log.warn(`TA sync job ${job.id}: ${e.message}`);
    }
    return updated;
  };

  const syncAllInterviews = async () => {
    const jobs = await models.taJob.findAll({ where: { status: 'active', projectId: { [Op.ne]: null } } });
    let total = 0;
    for (const job of jobs) {
      total += await syncJobInterviews(job);
    }
    return { jobs: jobs.length, updated: total };
  };

  const listInterviewSyncTargets = async () => {
    const jobs = await models.taJob.findAll({
      where: { status: 'active', projectId: { [Op.ne]: null } },
      attributes: ['id', 'name', 'tenantId']
    });
    return jobs.map(job => ({
      targetType: 'taJob',
      targetId: String(job.id),
      name: `同步面试进度 ${job.name || job.id}`,
      input: { jobId: String(job.id), tenantId: String(job.tenantId), name: `同步面试进度 ${job.name || job.id}` },
      maxRetries: 0
    }));
  };

  const syncJobInterviewsTask = async ({ jobId }) => {
    const job = await models.taJob.findByPk(String(jobId));
    if (!job || job.status !== 'active' || !job.projectId) {
      return { skipped: true, updated: 0 };
    }
    const updated = await syncJobInterviews(job, { throwOnError: true });
    return { skipped: false, updated };
  };

  const listJobInterviews = async job => {
    const rows = [];
    for (let currentPage = 1; currentPage <= 10; currentPage += 1) {
      const result = await services.aiInterview.getInterviewList({ tenantId: job.tenantId, projectId: job.projectId, currentPage, perPage: 100 });
      const pageData = result?.pageData || [];
      rows.push(...pageData);
      if (pageData.length < 100) {
        break;
      }
    }
    return rows;
  };

  const jobInsights = async ({ tenantId, jobId }) => {
    const job = await requireJob(tenantId, jobId);
    await syncJobInterviews(job);
    const applications = await models.taApplication.findAll({ where: { tenantId, jobId }, include: [models.taChannel] });
    const channels = await models.taChannel.findAll({ where: { tenantId, jobId } });
    let dashboard = null;
    let interviews = [];
    if (job.projectId) {
      try {
        dashboard = await services.aiInterview.statisticsDashboard({ tenantId, query: { projectId: job.projectId } });
      } catch (e) {
        fastify.log.warn(`TA dashboard: ${e.message}`);
      }
      try {
        interviews = await listJobInterviews(job);
      } catch (e) {
        fastify.log.warn(`TA insight interviews: ${e.message}`);
      }
    }
    const scores = applications.map(item => item.aiScore).filter(value => value != null);
    const [invites, stageLogs] = await Promise.all([
      models.taInvite.findAll({ where: { tenantId, jobId } }),
      applications.length ? models.taStageLog.findAll({ where: { tenantId, applicationId: applications.map(item => item.id) }, attributes: ['applicationId', 'fromStage', 'toStage'] }) : []
    ]);
    const mapped = mapDashboard(dashboard);
    const abilities = interviewAbilityStats(interviews);
    const local = interviewAbilityStats(scores.map(score => ({ score })));
    const overall = abilities.overall || local.overall;
    const completed = applications.filter(item => isInterviewDone(item.interviewStatus)).length;
    const participated = applications.filter(item => item.interviewStatus && !['invited', 'canceled'].includes(item.interviewStatus)).length;
    return {
      job: jobView(job),
      funnel: funnelOf(applications),
      conversionFunnel: cumulativeFunnelOf(applications, stageLogs, job.pipelineConfig),
      channels: channelStats(applications, channels),
      timeToHireDays: timeToHireDays(applications),
      screening: {
        passed: applications.filter(item => item.screeningResult?.passed).length,
        failed: applications.filter(item => item.screeningResult && item.screeningResult.passed === false).length,
        rules: screeningRuleStats(job.screeningRules, applications)
      },
      scores: {
        count: overall?.values.length || 0,
        avg: overall?.avg ?? (mapped.avgScore || null),
        min: overall?.min ?? mapped.minScore,
        max: overall?.max ?? mapped.maxScore,
        soft: abilities.soft?.avg ?? mapped.softScore,
        hard: abilities.hard?.avg ?? mapped.hardScore,
        oral: abilities.oral?.avg ?? mapped.oralScore
      },
      abilities: { overall, soft: abilities.soft, hard: abilities.hard, oral: abilities.oral },
      usage: {
        applications: applications.length,
        invites: mapped.inviteCount ?? invites.length,
        participated: mapped.participateCount ?? participated,
        completed: mapped.completeCount ?? completed,
        reports: mapped.reportCount ?? completed
      },
      bigFive: mapped.bigFive,
      antiCheat: mapped.antiCheat,
      riskCount: applications.filter(hasRiskFlag).length,
      dashboard
    };
  };

  const moduleInsights = async ({ tenantId }) => {
    const kpis = await jobKpis({ tenantId });
    const applications = await models.taApplication.findAll({ where: tenantWhere(tenantId) });
    const jobs = await models.taJob.findAll({ where: tenantWhere(tenantId) });
    const scores = applications.map(item => item.aiScore).filter(value => value != null);
    const projectIds = jobs.map(item => item.projectId).filter(Boolean);
    let dashboard = null;
    if (projectIds.length) {
      try {
        dashboard = await services.aiInterview.statisticsDashboard({ tenantId, query: { projectIds: projectIds.join(',') } });
      } catch (e) {
        fastify.log.warn(`TA module dashboard: ${e.message}`);
      }
    }
    const mapped = mapDashboard(dashboard);
    return {
      kpis,
      funnel: funnelOf(applications),
      timeToHireDays: timeToHireDays(applications),
      jobs: jobs.length,
      hired: applications.filter(item => item.stage === 'hired').length,
      activeJobs: jobs.filter(item => item.status === 'active').length,
      screening: {
        passed: applications.filter(item => item.screeningResult?.passed).length,
        failed: applications.filter(item => item.screeningResult && item.screeningResult.passed === false).length
      },
      scores: {
        count: scores.length,
        avg: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : mapped.avgScore || null,
        soft: mapped.softScore,
        hard: mapped.hardScore,
        oral: mapped.oralScore
      },
      usage: {
        invites: mapped.inviteCount,
        participated: mapped.participateCount,
        completed: applications.filter(item => isInterviewDone(item.interviewStatus)).length,
        reports: applications.filter(item => isInterviewDone(item.interviewStatus)).length
      },
      bigFive: mapped.bigFive,
      antiCheat: mapped.antiCheat,
      riskCount: applications.filter(hasRiskFlag).length,
      channels: channelStats(applications, await models.taChannel.findAll({ where: tenantWhere(tenantId) })),
      dashboard
    };
  };

  const aiStatus = async ({ tenantId }) => services.aiInterview.detail({ tenantId });

  const listModels = async ({ tenantId, currentPage, perPage, filter = {}, keyword: keywordQuery }) => {
    const language = filterValueOf(filter.language);
    const keyword = String(filterValueOf(filter.keyword) || filterValueOf(filter.name) || filterValueOf(keywordQuery) || '')
      .trim()
      .toLowerCase();
    const result = await services.aiInterview.listQuestionModels({
      tenantId,
      currentPage: 1,
      perPage: 100,
      filter: { scene: SCENE, type: SCENE }
    });
    const rawList = Array.isArray(result) ? result : result?.pageData || result?.list || [];
    const matched = rawList.filter(item => {
      if (String(item.type || '') !== SCENE) {
        return false;
      }
      if (language && String(item.language || '') !== String(language)) {
        return false;
      }
      if (!keyword) {
        return true;
      }
      return String(item.name || item.title || '')
        .toLowerCase()
        .includes(keyword);
    });
    const page = Math.max(1, Number(currentPage) || 1);
    const size = Math.max(1, Number(perPage) || 20);
    const pageData = matched.slice((page - 1) * size, (page - 1) * size + size);
    return {
      pageData: await withQuestionCounts(tenantId, pageData),
      totalCount: matched.length
    };
  };

  const defaultDigitalId = async tenantId => {
    const result = await listDigitals({ tenantId });
    const rows = result.pageData || [];
    const preferred = rows.find(item => item.isDefault) || rows[0];
    return preferred ? String(preferred.digitalId || preferred.digital?.id || preferred.id || '') : '';
  };

  const withQuestionCounts = async (tenantId, pageData) => {
    const digitalId = await defaultDigitalId(tenantId);
    if (!digitalId) {
      return pageData || [];
    }
    return Promise.all(
      (pageData || []).map(async item => {
        try {
          const questions = await loadModelQuestions({ tenantId, questionModelId: item.id, digitalId });
          return Object.assign({}, item, { questionCount: questions.length });
        } catch (e) {
          fastify.log.warn(`TA model questionCount: ${e.message}`);
          return item;
        }
      })
    );
  };

  const mapDigitalQuestions = (result, digitalId) =>
    (result?.pageData || result?.list || []).map(item => {
      const digitals = item.questionDigitals || [];
      const matched = digitals.find(entry => String(entry.digitalId || entry.digital?.id || '') === String(digitalId));
      return {
        id: item.id,
        title: item.title || item.name,
        answerType: item.answerType,
        language: item.language,
        groups: item.groups || [],
        skill: (item.groups || []).map(group => group.name || group.title || group).filter(Boolean)[0] || '',
        questionDigitalId: matched?.id || digitals[0]?.id || item.questionDigitalId || item.id,
        dimensionTypes: item.dimensionTypes || matched?.dimensionTypes || [],
        targetType: item.targetType || [],
        answerMinTime: item.answerMinTime ?? null,
        answerMaxTime: item.answerMaxTime ?? null,
        hasProbe: !!item.hasProbe,
        answerOptions: Array.isArray(item.options?.answerOptions) ? item.options.answerOptions : []
      };
    });

  const loadModelQuestions = async ({ tenantId, questionModelId, digitalId }) => {
    if (digitalId) {
      const result = await services.aiInterview.clientRequest({
        tenantId,
        pathname: 'client/question-model/digital-list',
        query: {
          questionModelId,
          perPage: 200,
          currentPage: 1,
          filter: { scene: SCENE, digitalId: String(digitalId) }
        }
      });
      return mapDigitalQuestions(result, digitalId);
    }
    const rel = await services.aiInterview.listMultiRelations({
      tenantId,
      query: { questionModelId, scene: SCENE }
    });
    return rel?.pageData || rel?.list || [];
  };

  const modelDetail = async ({ tenantId, id, digitalId }) => {
    const model = await services.aiInterview.getQuestionModel({ tenantId, id });
    let questions = [];
    try {
      questions = await loadModelQuestions({ tenantId, questionModelId: id, digitalId: digitalId || (await defaultDigitalId(tenantId)) });
    } catch (e) {
      fastify.log.warn(`TA model questions: ${e.message}`);
    }
    return { model, questions };
  };

  const modelQuestions = async ({ tenantId, id, digitalId, keyword, currentPage, perPage }) => {
    const resolvedDigitalId = digitalId || (await defaultDigitalId(tenantId));
    let questions = [];
    try {
      questions = await loadModelQuestions({ tenantId, questionModelId: id, digitalId: resolvedDigitalId });
    } catch (e) {
      fastify.log.warn(`TA model questions: ${e.message}`);
    }
    const query = String(keyword || '')
      .trim()
      .toLowerCase();
    const matched = query ? questions.filter(item => [item.title, item.skill].filter(Boolean).some(text => String(text).toLowerCase().includes(query))) : questions;
    const page = Math.max(1, Number(currentPage) || 1);
    const size = Math.max(1, Number(perPage) || 20);
    return {
      pageData: matched.slice((page - 1) * size, page * size),
      totalCount: matched.length
    };
  };

  const previewQuestions = async ({ tenantId, id, digitalId }) => {
    const resolvedDigitalId = digitalId || (await defaultDigitalId(tenantId));
    if (!resolvedDigitalId) {
      return { pageData: [] };
    }
    const result = await services.aiInterview.clientRequest({
      tenantId,
      pathname: 'client/question-model/digital-list',
      query: {
        questionModelId: id,
        perPage: 200,
        currentPage: 1,
        filter: { scene: SCENE, digitalId: String(resolvedDigitalId) }
      }
    });
    const digitals = await listDigitals({ tenantId });
    const digitalRow = (digitals.pageData || []).find(item => String(item.digitalId || item.digital?.id || item.id) === String(resolvedDigitalId));
    const fallbackDigital = digitalRow?.digital || digitalRow || null;
    const pageData = (result?.pageData || result?.list || [])
      .map(item => {
        const entries = item.questionDigitals || [];
        const matched = entries.find(entry => String(entry.digitalId || entry.digital?.id || '') === String(resolvedDigitalId));
        if (!matched) {
          return null;
        }
        const digital = matched.digital || fallbackDigital;
        const horizontal = matched.horizontalVideo || matched.video || '';
        const vertical = matched.verticalVideo || '';
        const waiting = digital?.display?.horizontal?.waitingVideo || digital?.display?.vertical?.waitingVideo || digital?.waitingVideo;
        if (!horizontal && !vertical && !waiting) {
          return null;
        }
        return {
          questionTitle: item.title || item.name,
          questionTips: item.tips || '',
          answerType: item.answerType,
          options: Array.isArray(item.options?.answerOptions) ? { answerOptions: item.options.answerOptions } : {},
          digital,
          questionVideos: { horizontal, vertical },
          questionDigitalId: matched.id
        };
      })
      .filter(Boolean);
    return { pageData };
  };

  const previewContext = async ({ tenantId }) => {
    const setting = await services.aiInterview.detail({ tenantId });
    return {
      remote: { url: setting.cdnUrl, version: setting.version },
      apiHost: setting.apiUrl ? services.aiInterview.getAjaxBaseUrl(setting.apiUrl) : ''
    };
  };

  const listDigitals = async ({ tenantId }) => {
    const result = await services.aiInterview.listDigitals({ tenantId });
    if (Array.isArray(result)) {
      return { pageData: result, totalCount: result.length };
    }
    return {
      pageData: result?.pageData || result?.list || [],
      totalCount: result?.totalCount ?? result?.total ?? (result?.pageData || []).length
    };
  };

  const listDigitalsWithMedia = async ({ tenantId }) => {
    const result = await listDigitals({ tenantId });
    const pageData = await Promise.all(
      result.pageData.map(async item => {
        const digital = item.digital || item;
        const [coverUrl, previewUrl] = await Promise.all(
          [digital.cover || digital.display?.cover, digital.display?.horizontal?.waitingVideo || digital.display?.vertical?.waitingVideo || digital.waitingVideo].map(id => services.aiInterview.resolveFileUrl({ tenantId, id }))
        );
        return Object.assign({}, item, { coverUrl, previewUrl });
      })
    );
    return Object.assign({}, result, { pageData });
  };

  const listJobQuestions = async ({ tenantId, id }) => {
    const job = await requireJob(tenantId, id);
    const ai = Object.assign({}, DEFAULT_AI, job.aiInterview || {});
    if (!ai.questionModelId) {
      return { pageData: [] };
    }
    try {
      const pageData = await loadModelQuestions({
        tenantId,
        questionModelId: ai.questionModelId,
        digitalId: ai.digitalId
      });
      return { pageData };
    } catch (e) {
      fastify.log.warn(`TA job questions: ${e.message}`);
      return { pageData: [] };
    }
  };

  const settingGuide = async ({ tenantId }) => {
    const detail = await services.aiInterview.detail({ tenantId });
    return { configured: !!(detail.apiUrl && detail.appId && detail.hasSecretKey), detail };
  };

  const sendOwnerDigest = async (job, { throwOnError = false } = {}) => {
    const ai = Object.assign({}, DEFAULT_AI, job.aiInterview || {});
    if (!ai.ownerDigest || !job.ownerEmail) {
      return { skipped: true, sent: 0 };
    }
    const since = new Date(Date.now() - 86400000);
    const applications = await models.taApplication.findAll({ where: { tenantId: job.tenantId, jobId: job.id } });
    const newCandidates = applications.filter(item => item.createdAt >= since).length;
    const newReports = applications.filter(item => isInterviewDone(item.interviewStatus) && item.updatedAt >= since).length;
    const language = ai.language === 'en-US' ? 'en-US' : 'zh-CN';
    try {
      await fastify.message.services.sendMessage({
        name: job.ownerEmail,
        type: 0,
        code: `TADIGEST[${language}]`,
        props: {
          ownerName: job.ownerName || '',
          jobName: job.name,
          newCandidates,
          newReports,
          total: applications.length
        },
        options: { title: await formatProjectMessage(fastify, language, 'ta.digestTitle', { jobName: job.name }, options.name) }
      });
      return { skipped: false, sent: 1 };
    } catch (e) {
      if (throwOnError) {
        throw e;
      }
      fastify.log.warn(`TA digest ${job.id}: ${e.message}`);
      return { skipped: false, sent: 0 };
    }
  };

  const sendOwnerDigests = async () => {
    const jobs = await models.taJob.findAll({ where: { status: 'active' } });
    let sent = 0;
    for (const job of jobs) {
      sent += (await sendOwnerDigest(job)).sent;
    }
    return { jobs: jobs.length, sent };
  };

  const listOwnerDigestTargets = async () => {
    const jobs = await models.taJob.findAll({ where: { status: 'active' } });
    return jobs
      .filter(job => {
        const ai = Object.assign({}, DEFAULT_AI, job.aiInterview || {});
        return ai.ownerDigest && job.ownerEmail;
      })
      .map(job => ({
        targetType: 'taJob',
        targetId: String(job.id),
        name: `招聘摘要 ${job.name || job.id}`,
        input: { jobId: String(job.id), tenantId: String(job.tenantId), name: `招聘摘要 ${job.name || job.id}` },
        maxRetries: 0
      }));
  };

  const sendOwnerDigestTask = async ({ jobId }) => {
    const job = await models.taJob.findByPk(String(jobId));
    if (!job || job.status !== 'active') {
      return { skipped: true, sent: 0 };
    }
    return sendOwnerDigest(job, { throwOnError: true });
  };

  Object.assign(fastify[options.name].services, {
    ta: {
      listJobs,
      jobKpis,
      createJob,
      saveJob,
      parseJd,
      activateJob,
      closeJob,
      jobDetail,
      parseResume,
      parseBatchResume,
      inviteCandidate,
      batchInvite,
      checkBatchInvite,
      listInvites,
      inviteApplication,
      resendInvite,
      modifyInviteExpires,
      cancelInvite,
      listApplications,
      pipelineBoard,
      pipelineColumn,
      applicationDetail,
      saveApplicationResume,
      advanceApplication,
      archiveApplication,
      removeFlag,
      addNote,
      updateNote,
      removeNote,
      interviewReport,
      requireApplication,
      logStage,
      humanInterviewMailProps,
      resolveInviteTemplate,
      resolveResendTemplate,
      sendOffer,
      onOfferSent,
      onOfferFailed,
      markHired,
      listChannels,
      saveChannel,
      publishSeek,
      publicJob,
      publicApply,
      publicParseResume,
      publicUpload,
      syncAllInterviews,
      listInterviewSyncTargets,
      syncJobInterviewsTask,
      jobInsights,
      moduleInsights,
      aiStatus,
      listModels,
      modelDetail,
      listDigitals,
      listDigitalsWithMedia,
      modelQuestions,
      previewQuestions,
      previewContext,
      listJobQuestions,
      settingGuide,
      humanInterviewTemplate,
      sendOwnerDigests,
      listOwnerDigestTargets,
      sendOwnerDigestTask
    }
  });
});
