const fp = require('fastify-plugin');
const { Op } = require('sequelize');
const ensureSlash = require('@kne/ensure-slash');
const { REMIND_BEFORE_MS, MAX_REMINDER_ATTEMPTS, normalizeSchedule, normalizeFeedback, normalizeEmail, reminderStatusFor, interviewTimeText, interviewMailVars } = require('../utils/ta-interview');

const FEEDBACK_SHORTEN_TYPE = 'taInterviewFeedback';
const FEEDBACK_TTL_MS = 14 * 86400000;
const INVALID_LINK_MESSAGE = '反馈链接无效或已过期';

const httpError = (message, statusCode = 400) => {
  throw Object.assign(new Error(message), { statusCode });
};

/** 人工面试：安排与邀请、开始前 1 小时提醒、反馈（管理员填写或短链免登录填写） */
module.exports = fp(async (fastify, options) => {
  const { models, services } = fastify[options.name];

  const languageOf = job => (job?.aiInterview?.language === 'en-US' ? 'en-US' : 'zh-CN');

  const mailPropsOf = async ({ tenantId, job, candidate, interview }) => {
    const language = languageOf(job);
    const props = await services.ta.humanInterviewMailProps({ tenantId, language, candidateName: candidate?.name, jobName: job?.name });
    return Object.assign(props, interviewMailVars(interview, language === 'en-US'));
  };

  const requireInterview = async (tenantId, id) => {
    const interview = id ? await models.taInterview.findOne({ where: { id: String(id), tenantId: String(tenantId) } }) : null;
    if (!interview) {
      httpError('面试安排不存在', 404);
    }
    return interview;
  };

  const sendInvitation = async ({ tenantId, job, candidate, interview, template }) => {
    try {
      const props = await mailPropsOf({ tenantId, job, candidate, interview });
      await fastify.message.services.sendMessage(Object.assign({ name: candidate.email, type: 0, tenantId, props }, template));
      await interview.update({ mailStatus: 'sent' });
    } catch (e) {
      fastify.log.warn(`TA interview mail ${interview.id}: ${e.message}`);
      await interview.update({ mailStatus: 'failed' });
    }
  };

  const schedule = async ({ tenantId, id, startAt, endAt, type, address, link, subject, html, actor }) => {
    const application = await services.ta.requireApplication(tenantId, id);
    if (application.stage !== 'interview') {
      httpError('当前阶段不能安排面试');
    }
    const arrangement = normalizeSchedule({ startAt, endAt, type, address, link });
    const job = application.taJob;
    const candidate = application.taCandidate;
    // 模板校验放在落库前，模板有误时不留下半成品安排
    const template = candidate.email ? await services.ta.resolveInviteTemplate({ tenantId, job, applicationId: application.id, subject, html }) : null;

    const values = Object.assign({}, arrangement, {
      scheduledBy: actor || '',
      mailStatus: 'none',
      reminderStatus: reminderStatusFor({ startAt: arrangement.startAt, email: candidate.email }),
      reminderAttempts: 0
    });
    // 未反馈的安排视为改期；已有反馈则是下一轮
    const current = await models.taInterview.findOne({ where: { applicationId: application.id, tenantId: String(tenantId) }, order: [['createdAt', 'DESC']] });
    const interview = current && !current.feedbackAt ? await current.update(values) : await models.taInterview.create(Object.assign({ tenantId, jobId: job.id, applicationId: application.id }, values));
    await services.ta.logStage({ tenantId, applicationId: application.id, fromStage: 'interview', toStage: 'interview', actor, note: `scheduled ${interviewTimeText(interview.startAt)}` });

    if (template) {
      await sendInvitation({ tenantId, job, candidate, interview, template });
    }
    return interview;
  };

  const resendInvitation = async ({ tenantId, id }) => {
    const interview = await requireInterview(tenantId, id);
    if (interview.mailStatus !== 'failed' || interview.feedbackAt) {
      httpError('该场面试的邀请邮件无需重发');
    }
    const application = await services.ta.requireApplication(tenantId, interview.applicationId);
    if (application.stage !== 'interview') {
      httpError('当前阶段不能重发面试邀请');
    }
    const job = application.taJob;
    const candidate = application.taCandidate;
    if (!candidate?.email) {
      httpError('候选人没有邮箱');
    }
    const template = await services.ta.resolveResendTemplate({ tenantId, job, applicationId: application.id });
    await sendInvitation({ tenantId, job, candidate, interview, template });
    if (interview.mailStatus !== 'sent') {
      httpError('邀请邮件发送失败，请稍后重试');
    }
    return interview;
  };

  const sendReminder = async (interview, now) => {
    const own = { id: interview.id, startAt: interview.startAt };
    // 先占用再发送，多实例或上一轮未结束时不会重复发；改期会改 startAt，占用随之失效
    const [claimed] = await models.taInterview.update({ reminderStatus: 'sending', reminderAttempts: interview.reminderAttempts + 1 }, { where: Object.assign({ reminderStatus: 'pending' }, own) });
    if (!claimed) {
      return false;
    }
    const finish = reminderStatus => models.taInterview.update({ reminderStatus }, { where: Object.assign({ reminderStatus: 'sending' }, own) });
    try {
      const application = await models.taApplication.findOne({ where: { id: interview.applicationId, tenantId: interview.tenantId }, include: [models.taJob, models.taCandidate] });
      const email = application?.taCandidate?.email;
      if (!email || application.stage !== 'interview') {
        await finish('skipped');
        return false;
      }
      const job = application.taJob;
      const props = await mailPropsOf({ tenantId: interview.tenantId, job, candidate: application.taCandidate, interview });
      await fastify.message.services.sendMessage({ name: email, type: 0, code: `TAINTERVIEWREMIND[${languageOf(job)}]`, tenantId: interview.tenantId, props });
      await finish('sent');
      return true;
    } catch (e) {
      fastify.log.warn(`TA interview reminder ${interview.id}: ${e.message}`);
      const retry = interview.reminderAttempts + 1 < MAX_REMINDER_ATTEMPTS && new Date(interview.startAt).getTime() > now;
      await finish(retry ? 'pending' : 'failed');
      return false;
    }
  };

  const dueReminderWhere = (now = Date.now()) => ({
    reminderStatus: 'pending',
    feedbackAt: null,
    startAt: { [Op.gt]: new Date(now), [Op.lte]: new Date(now + REMIND_BEFORE_MS) }
  });

  const sendReminders = async () => {
    const now = Date.now();
    const rows = await models.taInterview.findAll({ where: dueReminderWhere(now) });
    let sent = 0;
    for (const interview of rows) {
      if (await sendReminder(interview, now)) {
        sent += 1;
      }
    }
    return { due: rows.length, sent };
  };

  /** 只给进入提醒窗口、且还没有未完成提醒任务的面试各建一条任务 */
  const enqueueDueReminders = async () => {
    const rows = await models.taInterview.findAll({ where: dueReminderWhere() });
    let created = 0;
    for (const interview of rows) {
      const existing = await fastify.task.models.task.findOne({
        where: {
          type: 'ta-interview-remind',
          targetType: 'taInterview',
          targetId: String(interview.id),
          status: { [Op.in]: ['pending', 'running', 'waiting'] }
        }
      });
      if (existing) {
        continue;
      }
      const application = await models.taApplication.findOne({
        where: { id: interview.applicationId, tenantId: interview.tenantId },
        include: [models.taCandidate]
      });
      const candidateName = application?.taCandidate?.name || '';
      await fastify.task.services.create({
        type: 'ta-interview-remind',
        targetType: 'taInterview',
        targetId: String(interview.id),
        runnerType: 'system',
        maxRetries: 0,
        input: {
          name: candidateName ? `面试提醒 ${candidateName}` : `面试提醒 ${interview.id}`,
          interviewId: String(interview.id),
          tenantId: String(interview.tenantId)
        }
      });
      created += 1;
    }
    return { due: rows.length, created };
  };

  const sendReminderTask = async ({ interviewId, tenantId }) => {
    const where = interviewId ? { id: String(interviewId) } : null;
    if (where && tenantId) {
      where.tenantId = String(tenantId);
    }
    const interview = where ? await models.taInterview.findOne({ where }) : null;
    if (!interview) {
      return { skipped: true, sent: 0 };
    }
    const sent = await sendReminder(interview, Date.now());
    return { skipped: false, sent: sent ? 1 : 0, interviewId: String(interview.id), reminderStatus: interview.reminderStatus };
  };

  const logFeedback = async ({ interview, actor }) => {
    const application = await models.taApplication.findOne({ where: { id: interview.applicationId, tenantId: interview.tenantId } });
    if (application) {
      await services.ta.logStage({ tenantId: interview.tenantId, applicationId: application.id, fromStage: application.stage, toStage: application.stage, actor, note: 'interview feedback' });
    }
  };

  const saveFeedback = async ({ tenantId, id, result, rating, content, actor }) => {
    const interview = await requireInterview(tenantId, id);
    const feedback = Object.assign(normalizeFeedback({ result, rating, content }), { author: actor || '', via: 'admin' });
    await interview.update({ feedback, feedbackAt: new Date() });
    await logFeedback({ interview, actor });
    return interview;
  };

  const recipientOf = async ({ tenantId, email, userId }) => {
    if (!userId) {
      return { email: normalizeEmail(email), name: '' };
    }
    const user = await fastify.tenant.services.user.detail({ tenantId, id: String(userId) });
    if (!user?.email) {
      httpError('该用户没有邮箱，请改为填写邮箱');
    }
    return { email: normalizeEmail(user.email), name: user.name || '' };
  };

  const requestFeedback = async ({ tenantId, id, email, userId }) => {
    const interview = await requireInterview(tenantId, id);
    if (interview.feedbackAt) {
      httpError('该场面试已有反馈');
    }
    const recipient = await recipientOf({ tenantId, email, userId });
    const application = await services.ta.requireApplication(tenantId, interview.applicationId);
    const job = application.taJob;
    const expiresAt = new Date(Math.max(Date.now(), new Date(interview.startAt).getTime()) + FEEDBACK_TTL_MS);
    const shorten = fastify.shorten.services;
    // 短链只指向这一场面试的反馈表单，不含也不换取任何登录态
    const code = await shorten.sign(JSON.stringify({ type: FEEDBACK_SHORTEN_TYPE, tenantId: String(tenantId), interviewId: String(interview.id), email: recipient.email, name: recipient.name }), expiresAt);
    try {
      const props = await mailPropsOf({ tenantId, job, candidate: application.taCandidate, interview });
      await fastify.message.services.sendMessage({
        name: recipient.email,
        type: 0,
        code: `TAINTERVIEWFEEDBACK[${languageOf(job)}]`,
        tenantId,
        props: Object.assign(props, {
          recipientName: recipient.name,
          feedbackUrl: `${ensureSlash(fastify.config.ORIGIN || '')}/ta-interview-feedback?code=${encodeURIComponent(code)}`,
          expiresText: `${interviewTimeText(expiresAt)} (GMT+8)`
        })
      });
    } catch (e) {
      await shorten.remove(code);
      fastify.log.warn(`TA interview feedback mail ${interview.id}: ${e.message}`);
      httpError('反馈链接发送失败，请稍后重试');
    }
    await interview.update({ feedbackRequests: (interview.feedbackRequests || []).concat({ email: recipient.email, name: recipient.name, sentAt: new Date(), expiresAt }) });
    return interview;
  };

  const decodeFeedback = async code => {
    let payload = null;
    try {
      payload = JSON.parse(await fastify.shorten.services.decode(String(code)));
    } catch (e) {
      httpError(INVALID_LINK_MESSAGE, 404);
    }
    if (payload?.type !== FEEDBACK_SHORTEN_TYPE || !payload.tenantId || !payload.interviewId) {
      httpError(INVALID_LINK_MESSAGE, 404);
    }
    const interview = await models.taInterview.findOne({ where: { id: payload.interviewId, tenantId: payload.tenantId } });
    if (!interview) {
      httpError(INVALID_LINK_MESSAGE, 404);
    }
    return { payload, interview };
  };

  /** 免登录页只给填写反馈必需的信息，不返回联系方式、简历和已提交的反馈内容 */
  const publicFeedbackDetail = async ({ code }) => {
    const { payload, interview } = await decodeFeedback(code);
    const application = await services.ta.requireApplication(payload.tenantId, interview.applicationId);
    const job = application.taJob;
    const props = await mailPropsOf({ tenantId: payload.tenantId, job, candidate: application.taCandidate, interview });
    return {
      language: languageOf(job),
      companyName: props.companyName,
      candidateName: props.candidateName,
      jobName: props.jobName,
      startAt: interview.startAt,
      endAt: interview.endAt,
      type: interview.type,
      submitted: !!interview.feedbackAt
    };
  };

  const publicSubmitFeedback = async ({ code, result, rating, content }) => {
    const { payload, interview } = await decodeFeedback(code);
    const author = payload.name || payload.email;
    const feedback = Object.assign(normalizeFeedback({ result, rating, content }), { author, via: 'link' });
    const [updated] = await models.taInterview.update({ feedback, feedbackAt: new Date() }, { where: { id: interview.id, feedbackAt: null } });
    if (!updated) {
      httpError('该场面试的反馈已提交');
    }
    await logFeedback({ interview, actor: author });
    return { submitted: true };
  };

  Object.assign(fastify[options.name].services, {
    taInterview: { schedule, resendInvitation, sendReminders, enqueueDueReminders, sendReminderTask, saveFeedback, requestFeedback, publicFeedbackDetail, publicSubmitFeedback }
  });
});
