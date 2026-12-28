export const initialsOf = name => {
  const text = String(name || '').trim();
  if (!text) {
    return '?';
  }
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return text.slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
};

export const scoreTone = score => {
  if (score == null || score === '') {
    return 'gray';
  }
  const value = Number(score);
  if (value >= 80) {
    return 'green';
  }
  if (value >= 60) {
    return 'orange';
  }
  return 'red';
};

export const stageTone = stage => {
  if (stage === 'archived') {
    return 'red';
  }
  if (stage === 'interview' || stage === 'offer' || stage === 'hired') {
    return 'blue';
  }
  if (stage === 'ai_interview' || stage === 'screening') {
    return 'green';
  }
  return 'gray';
};

export const interviewState = item => {
  const status = String(item?.interviewStatus || '').toLowerCase();
  if (!status) {
    return '';
  }
  if (['completed', 'complete', 'finished', 'done', 'reported', 'success', 'check', 'ended'].includes(status)) {
    return 'done';
  }
  if (['invited', 'pending'].includes(status)) {
    return 'pending';
  }
  if (['cancel', 'canceled', 'cancelled'].includes(status)) {
    return 'canceled';
  }
  return 'progress';
};

/** 候选人列表的「已完成 AI 面试」筛选项，报告提醒条点击后直接套用 */
export const interviewDoneFilterOf = formatMessage => {
  const label = formatMessage({ id: 'cardAiStatus' });
  const option = { value: 'done', label: formatMessage({ id: 'interviewDoneFilter' }) };
  return { label, option, value: [{ name: 'interview', label, value: option }] };
};

/** 没有报告时 AI 面试进行到哪一步；invites 按时间倒序，已开始作答的不再看邀请是否过期 */
export const interviewProgressOf = ({ application, interview, invites = [] }) => {
  const state = interviewState({ interviewStatus: interview?.status || application?.interviewStatus });
  const [invite] = invites;
  if (['done', 'progress', 'canceled'].includes(state)) {
    return state;
  }
  if (!invite) {
    return state || 'notInvited';
  }
  if (invite.status === 'canceled') {
    return 'canceled';
  }
  return invite.status === 'expired' || (invite.expiresAt && new Date(invite.expiresAt).getTime() <= Date.now()) ? 'expired' : 'pending';
};

/** AI 面试邀请可做的操作：send 首次发送 | resend 重新发送 | expires 只改截止时间 */
export const inviteActionsOf = ({ state, application }) => {
  const { stage, taJob: job } = application || {};
  if (['archived', 'hired'].includes(stage) || job?.status !== 'active' || !job?.projectId) {
    return [];
  }
  if (state === 'notInvited') {
    return pipelineOn(job.pipelineConfig, 'aiInterview') && ['applied', 'screening', 'ai_interview'].includes(stage) ? ['send'] : [];
  }
  return { pending: ['resend', 'expires'], expired: ['resend'] }[state] || [];
};

export const stageValueOf = value => (value && typeof value === 'object' ? value.value : value);

export const restoreStageOf = (stages, preferred) => (stages.includes(preferred) ? preferred : stages[0]);

const pipelineOn = (pipeline, key) => pipeline?.[key] !== false;

export const candidateActionsOf = (stage, pipeline = {}) => {
  const interviewOn = pipelineOn(pipeline, 'interview');
  const offerOn = pipelineOn(pipeline, 'offer');
  const hiredOn = pipelineOn(pipeline, 'hired');
  const beforeOffer = interviewOn ? 'interview' : pipelineOn(pipeline, 'aiInterview') ? 'ai_interview' : pipelineOn(pipeline, 'screening') ? 'screening' : 'applied';
  const beforeHired = offerOn ? 'offer' : beforeOffer;
  return {
    schedule: stage === 'interview' && interviewOn,
    offer: offerOn && (stage === beforeOffer || stage === 'offer'),
    hire: hiredOn && (stage === beforeHired || stage === 'offer'),
    flag: stage !== 'archived',
    advance: stage !== 'archived' && stage !== 'hired',
    archive: stage !== 'archived' && stage !== 'hired',
    restore: stage === 'archived'
  };
};

export const previousStageOf = logs => {
  const list = Array.isArray(logs) ? logs : [];
  for (let index = list.length - 1; index >= 0; index -= 1) {
    if (list[index]?.toStage === 'archived') {
      return list[index].fromStage || '';
    }
  }
  return '';
};

export const relativeTimeText = (formatMessage, value, now = Date.now()) => {
  if (!value) {
    return '';
  }
  const minutes = Math.floor((now - new Date(value).getTime()) / 60000);
  if (minutes < 1) {
    return formatMessage({ id: 'justNow' });
  }
  if (minutes < 60) {
    return formatMessage({ id: 'minutesAgo' }, { count: minutes });
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return formatMessage({ id: 'hoursAgo' }, { count: hours });
  }
  return formatMessage({ id: 'daysAgo' }, { count: Math.floor(hours / 24) });
};

export const relativeDays = value => {
  if (!value) {
    return '';
  }
  const days = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 86400000));
  return days;
};
