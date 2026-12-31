const { DEFAULT_PIPELINE, canMove } = require('./ta-pipeline');

/** 职位是否能发 AI 面试邀请；不能时只加入流程 */
const canInviteJob = job => job?.status === 'active' && !!job.projectId && Object.assign({}, DEFAULT_PIPELINE, job.pipelineConfig || {}).aiInterview !== false;

/** 仍有效的邀请不再重复发送 */
const hasActiveInvite = (invites, now = Date.now()) => (invites || []).some(item => !['canceled', 'expired'].includes(item.status) && (!item.expiresAt || new Date(item.expiresAt).getTime() > now));

/**
 * 加入流程之后的处理：
 * archived 早已归档 | screeningFailed 本次初筛未通过 | joined 只加入 | alreadyInvited 已邀请过 | laterStage 已过 AI 面试 | invite 需要发邀请
 */
const batchActionOf = ({ stage, created, sendInvite, invited, pipeline }) => {
  if (stage === 'archived') {
    return created ? 'screeningFailed' : 'archived';
  }
  if (!sendInvite) {
    return 'joined';
  }
  if (invited) {
    return 'alreadyInvited';
  }
  const current = stage === 'screening' ? 'applied' : stage;
  return current === 'ai_interview' || canMove(current, 'ai_interview', pipeline) ? 'invite' : 'laterStage';
};

/** 批量解析失败只回传页面能展示的原因码，不把任务堆栈交给前端 */
const batchParseErrorOf = error => {
  const text = String(error?.message || error || '');
  if (/\b413\b/.test(text) || /request entity too large/i.test(text) || /resume file too large/i.test(text)) {
    return 'resumeTooLarge';
  }
  return 'parseFailed';
};

module.exports = { canInviteJob, hasActiveInvite, batchActionOf, batchParseErrorOf };
