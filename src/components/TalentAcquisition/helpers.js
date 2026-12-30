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

export const stageTone = stage => {
  if (stage === 'archived') {
    return 'red';
  }
  if (stage === 'interview' || stage === 'offer' || stage === 'hired') {
    return 'blue';
  }
  if (stage === 'ai_interview') {
    return 'green';
  }
  return 'gray';
};

export const interviewState = item => {
  const status = String(item?.interviewStatus || '').toLowerCase();
  if (!status) {
    return '';
  }
  if (['completed', 'complete', 'finished', 'done', 'reported', 'success', 'check', 'ended', 'report_failed'].includes(status)) {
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

/** 面试已完成，但报告没有产生有效得分 */
export const isReportFailed = item => item?.interviewStatus === 'report_failed';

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

const flagTextOf = (formatMessage, key) => {
  const [, type] = key.split(':');
  return type ? formatMessage({ id: 'cheatFlagDetail' }, { detail: formatMessage({ id: `cheatType_${type}` }) }) : formatMessage({ id: 'cheatFlag' });
};

/** 候选人的全部标记，由系统添加，用户只能删除；manual 为改版前手填的旧标记 */
export const flagsOf = (formatMessage, item) => {
  const riskFlags = (item.riskFlags || []).filter(flag => flag.key);
  const flags = riskFlags.filter(flag => !flag.removed).map(flag => ({ key: flag.key, text: flagTextOf(formatMessage, flag.key), tone: 'red' }));
  if (item.archivedReason === 'screening failed' && !riskFlags.some(flag => flag.key === 'screening')) {
    flags.push({ key: 'screening', text: formatMessage({ id: 'listScreeningFailed' }), tone: 'red' });
  }
  if (item.flag) {
    flags.push({ key: 'manual', text: item.flag, tone: 'orange' });
  }
  return flags;
};

export const stageValueOf = value => (value && typeof value === 'object' ? value.value : value);

export const restoreStageOf = (stages, preferred) => (stages.includes(preferred) ? preferred : stages[0]);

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
