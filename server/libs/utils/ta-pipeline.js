const STAGES = ['applied', 'screening', 'ai_interview', 'interview', 'offer', 'hired', 'archived'];

const DEFAULT_PIPELINE = {
  screening: true,
  aiInterview: true,
  interview: true,
  offer: true,
  hired: true
};

const DEFAULT_SCREENING = {
  enabled: true,
  minYears: 0,
  requiredKeywords: [],
  education: '',
  autoAdvance: true,
  passToAi: false,
  failArchive: true
};

/** 旧数据只有 autoAdvance：开则通过进 AI、不通过归档；关则两项都不动 */
const screeningRulesOf = (rules = {}) => {
  const raw = rules && typeof rules === 'object' ? rules : {};
  const merged = Object.assign({}, DEFAULT_SCREENING, raw);
  if (!Object.prototype.hasOwnProperty.call(raw, 'passToAi') && !Object.prototype.hasOwnProperty.call(raw, 'failArchive') && Object.prototype.hasOwnProperty.call(raw, 'autoAdvance')) {
    merged.passToAi = raw.autoAdvance !== false;
    merged.failArchive = raw.autoAdvance !== false;
  } else {
    merged.passToAi = merged.passToAi === true;
    merged.failArchive = merged.failArchive !== false;
  }
  return merged;
};

/** 初筛已并入已投递，历史 screening 按已投递处理 */
const boardStageOf = stage => (stage === 'screening' ? 'applied' : stage);

const DEFAULT_AI = {
  questionModelId: '',
  digitalId: '',
  language: 'zh-CN',
  answerOrder: 'video',
  abilityMix: { soft: 40, hard: 40, oral: 20 },
  autoSendPersonalReport: false,
  ownerDigest: false
};

const DEFAULT_HUMAN = {
  enabled: true,
  subject: '',
  html: '',
  body: ''
};

const DEFAULT_OFFER = {
  offerEnabled: true,
  hiredEnabled: true
};

const textOf = value => String(value || '').toLowerCase();

const resumeText = parsed => {
  if (!parsed || typeof parsed !== 'object') {
    return '';
  }
  return [parsed.name, parsed.summary, parsed.education, parsed.school, parsed.major, parsed.experience, parsed.skills, JSON.stringify(parsed)].filter(Boolean).join(' ').toLowerCase();
};

const DEGREE_TEXT = {
  10: '初中',
  20: '中专',
  30: '高中',
  40: '大专',
  50: '本科',
  60: '硕士',
  70: '博士',
  75: '博士后'
};

const yearsOf = parsed => {
  const raw = parsed?.years ?? parsed?.workYears ?? parsed?.experienceYears;
  const num = Number(raw);
  if (Number.isFinite(num) && num > 0) {
    return num;
  }
  if (parsed?.workStartTime) {
    const start = new Date(parsed.workStartTime);
    if (!Number.isNaN(start.getTime())) {
      return Math.max(0, Math.round((Date.now() - start.getTime()) / (365.25 * 86400000)));
    }
  }
  return Number.isFinite(num) ? num : 0;
};

const normalizeParsedResume = parsed => {
  const raw = parsed && typeof parsed === 'object' ? parsed : {};
  const skills = raw.skills || (Array.isArray(raw.skillList) ? raw.skillList.map(item => item.name || item).filter(Boolean) : raw.skillList);
  const structuredEducation = [raw.college, raw.major, DEGREE_TEXT[raw.degree]].filter(Boolean).join(' ');
  const education = structuredEducation || (raw.education && !/\b999\b/.test(String(raw.education)) ? raw.education : '');
  return Object.assign({}, raw, {
    years: yearsOf(raw),
    skills,
    education,
    summary: raw.summary || raw.rawContent || raw.experience || ''
  });
};

const RESUME_EDIT_KEYS = [
  'name',
  'nameEn',
  'gender',
  'birthday',
  'phone',
  'email',
  'city',
  'address',
  'college',
  'major',
  'degree',
  'expectJob',
  'expectSalary',
  'expectIndustry',
  'applyJob',
  'currentStatus',
  'workStartTime',
  'educationList',
  'workList',
  'projectList',
  'trainingList',
  'skillList',
  'languageList',
  'certificateList',
  'cont_my_desc'
];

const DATED_RESUME_KEYS = ['educationList', 'workList', 'projectList', 'trainingList'];

const datedResumeList = list =>
  Array.isArray(list)
    ? list.map(item => {
        if (!item || typeof item !== 'object') {
          return item;
        }
        const end = String(item.endDate || '').trim();
        const sofar = item.sofar === true || item.sofar === 'true' || end === '至今' || !end;
        return Object.assign({}, item, { sofar, endDate: sofar ? '' : item.endDate });
      })
    : list;

const pickKeys = (source, keys) => Object.fromEntries(keys.filter(key => Object.prototype.hasOwnProperty.call(source, key)).map(key => [key, source[key]]));

/** 标准简历提交内容里允许修改的字段 */
const resumeEditOf = resume => {
  const patch = pickKeys(resume, RESUME_EDIT_KEYS);
  DATED_RESUME_KEYS.filter(key => key in patch).forEach(key => {
    patch[key] = datedResumeList(patch[key]);
  });
  if ('phone' in patch) {
    const phone = patch.phone && typeof patch.phone === 'object' ? patch.phone.phone || patch.phone.number : patch.phone;
    patch.phone = String(phone || '').trim();
  }
  return patch;
};

/** 投递前核对过的简历；保留原文供初筛匹配，年限和技能按修改后的内容重新计算 */
const resumeDraftOf = resume => {
  const kept = pickKeys(resume, ['avatar', 'filename', 'rawContent', 'summary', 'experience', 'education']);
  if (!resume.workStartTime) {
    Object.assign(kept, pickKeys(resume, ['years']));
  }
  if (!Object.prototype.hasOwnProperty.call(resume, 'skillList')) {
    Object.assign(kept, pickKeys(resume, ['skills']));
  }
  return normalizeParsedResume(Object.assign(kept, resumeEditOf(resume), { resumeEdited: true }));
};

/** 看板卡片需要、但投递表里没有的字段；logs / invites 均按时间升序 */
const boardCardOf = ({ application, logs = [], invites = [] }) => {
  const resume = normalizeParsedResume(application.taCandidate?.resumeParsed);
  const enteredIndex = logs.findLastIndex(log => log.toStage === application.stage && log.fromStage !== log.toStage);
  const scheduled = logs.slice(Math.max(enteredIndex, 0)).findLast(log => String(log.note || '').startsWith('scheduled '));
  return {
    stageAt: logs[enteredIndex]?.createdAt || application.appliedAt || null,
    fromStage: logs[enteredIndex]?.fromStage || '',
    scheduledAt: scheduled ? scheduled.note.slice('scheduled '.length).trim() : '',
    inviteExpiresAt: invites[invites.length - 1]?.expiresAt || null,
    years: resume.years,
    education: resume.education || ''
  };
};

/** 候选人列表的最近活动：取阶段日志与邀请发送中较新的一条；logs、invites 按时间升序 */
const lastActivityOf = ({ logs = [], invites = [] }) => {
  const log = logs[logs.length - 1];
  const invite = invites[invites.length - 1];
  const sentAt = invite?.lastSentAt;
  if (sentAt && (!log || new Date(sentAt) > new Date(log.createdAt))) {
    return { note: 'invited', toStage: 'ai_interview', at: sentAt };
  }
  return log ? { note: log.note || '', toStage: log.toStage, at: log.createdAt } : null;
};

/** 按规则给简历打分并判定通过/不通过 */
const runScreening = (rules = {}, parsed = {}) => {
  const merged = screeningRulesOf(rules);
  if (!merged.enabled) {
    return { passed: true, score: 100, reasons: ['screening_disabled'] };
  }
  const resume = normalizeParsedResume(parsed);
  const reasons = [];
  let score = 100;
  const years = yearsOf(resume);
  if (merged.minYears && years < Number(merged.minYears)) {
    reasons.push(`years_below_${merged.minYears}`);
    score -= 40;
  }
  const haystack = resumeText(normalizeParsedResume(parsed));
  (merged.requiredKeywords || []).forEach(keyword => {
    const key = textOf(keyword).trim();
    if (key && !haystack.includes(key)) {
      reasons.push(`missing_${key}`);
      score -= 15;
    }
  });
  if (merged.education && !haystack.includes(textOf(merged.education))) {
    reasons.push(`education_${merged.education}`);
    score -= 20;
  }
  score = Math.max(0, score);
  return { passed: reasons.length === 0, score, reasons, years };
};

const pipelineStages = (pipeline = {}) => {
  const config = Object.assign({}, DEFAULT_PIPELINE, pipeline || {});
  const order = ['applied'];
  if (config.aiInterview) order.push('ai_interview');
  if (config.interview) order.push('interview');
  if (config.offer) order.push('offer');
  if (config.hired) order.push('hired');
  return order;
};

const nextStage = (current, pipeline = {}) => {
  const order = pipelineStages(pipeline);
  const index = order.indexOf(boardStageOf(current));
  if (index < 0 || index >= order.length - 1) {
    return boardStageOf(current);
  }
  return order[index + 1];
};

const canMove = (from, to, pipeline) => {
  if (!STAGES.includes(to) || to === 'screening') {
    return false;
  }
  const fromStage = boardStageOf(from);
  if (to === 'archived') {
    return fromStage !== 'hired' && fromStage !== 'archived';
  }
  if (fromStage === 'hired') {
    return false;
  }
  if (fromStage === 'archived') {
    return pipelineStages(pipeline).includes(to);
  }
  const order = pipelineStages(pipeline);
  const fromIndex = order.indexOf(fromStage);
  const toIndex = order.indexOf(to);
  return fromIndex >= 0 && toIndex > fromIndex;
};

/** 远端面试完成后推进到人工面试或后续阶段 */
const stageAfterInterview = (pipeline = {}) => {
  const config = Object.assign({}, DEFAULT_PIPELINE, pipeline || {});
  if (config.interview) return 'interview';
  if (config.offer) return 'offer';
  if (config.hired) return 'hired';
  return 'ai_interview';
};

/** 面试已完成，但报告没有产生有效得分（远端 report.status=failed，此时 total_score 固定为 0） */
const REPORT_FAILED_STATUS = 'report_failed';

const isReportFailed = row => row?.report?.status === 'failed';

const CHEAT_TYPES = ['read', 'change', 'keyboard', 'digital', 'device', 'camera', 'hand'];

/** AI 面试被标记作弊时的标记 key：每种作弊类型一条，没有具体类型时只有一条 cheat */
const cheatKeysOf = feedback => {
  const marks = Object.values(feedback?.marks || {}).filter(mark => mark?.isCheat === 'yes');
  if (!feedback?.hasCheat && !marks.length) {
    return [];
  }
  const types = marks.flatMap(mark => (Array.isArray(mark.cheatType) ? mark.cheatType : []));
  const keys = CHEAT_TYPES.filter(type => types.includes(type)).map(type => `cheat:${type}`);
  return keys.length ? keys : ['cheat'];
};

/** 按最新的作弊结果重算系统标记；用户删除过的保留 removed，避免下次同步又加回来 */
const mergeRiskFlags = (riskFlags, feedback) => {
  const list = riskFlags || [];
  const keys = cheatKeysOf(feedback);
  return [...list.filter(item => item.removed || keys.includes(item.key)), ...keys.filter(key => !list.some(item => item.key === key)).map(key => ({ key }))];
};

const hasRiskFlag = application => (application.riskFlags || []).some(item => item.key && !item.removed);

const INTERVIEW_DONE_STATUSES = [REPORT_FAILED_STATUS, 'completed', 'complete', 'finished', 'done', 'reported', 'success', 'check', 'ended'];

const isInterviewDone = status => {
  const value = String(status || '').toLowerCase();
  return INTERVIEW_DONE_STATUSES.includes(value);
};

const funnelOf = applications => {
  const counts = STAGES.reduce((acc, stage) => {
    acc[stage] = 0;
    return acc;
  }, {});
  (applications || []).forEach(item => {
    const stage = boardStageOf(STAGES.includes(item.stage) ? item.stage : 'applied');
    counts[stage] += 1;
  });
  return counts;
};

/** 累计转化漏斗：按流程顺序统计到达过各阶段的人数（单调递减），已归档候选人按历史到达的最远阶段计入 */
const cumulativeFunnelOf = (applications = [], logs = [], pipeline = {}) => {
  const order = pipelineStages(pipeline);
  const indexOf = stage => order.indexOf(boardStageOf(stage));
  const logsByApp = new Map();
  (logs || []).forEach(log => {
    const key = String(log.applicationId);
    const list = logsByApp.get(key) || [];
    list.push(log);
    logsByApp.set(key, list);
  });
  const counts = order.reduce((acc, stage) => {
    acc[stage] = 0;
    return acc;
  }, {});
  (applications || []).forEach(item => {
    let furthest = indexOf(item.stage);
    (logsByApp.get(String(item.id)) || []).forEach(log => {
      furthest = Math.max(furthest, indexOf(log.fromStage), indexOf(log.toStage));
    });
    if (furthest < 0) {
      furthest = 0;
    }
    for (let i = 0; i <= furthest; i += 1) {
      counts[order[i]] += 1;
    }
  });
  return counts;
};

const channelStats = (applications, channels) => {
  const map = {};
  (channels || []).forEach(channel => {
    map[String(channel.id)] = { id: channel.id, name: channel.name, type: channel.type, count: 0, hired: 0 };
  });
  (applications || []).forEach(item => {
    const key = String(item.channelId || '');
    if (!map[key]) {
      map[key] = { id: item.channelId, name: 'unknown', type: 'unknown', count: 0, hired: 0 };
    }
    map[key].count += 1;
    if (item.stage === 'hired') {
      map[key].hired += 1;
    }
  });
  return Object.values(map);
};

const timeToHireDays = applications => {
  const hired = (applications || []).filter(item => item.stage === 'hired' && item.appliedAt && item.hiredAt);
  if (!hired.length) {
    return null;
  }
  const total = hired.reduce((sum, item) => sum + (new Date(item.hiredAt) - new Date(item.appliedAt)), 0);
  return Math.round(total / hired.length / 86400000);
};

const makeCode = (prefix = 'ta') => `${prefix}${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;

const filterValueOf = value => (value && typeof value === 'object' && !Array.isArray(value) ? (value.value ?? value.id ?? value) : value);

const pickNumber = (source, keys) => {
  if (!source || typeof source !== 'object') {
    return null;
  }
  for (const key of keys) {
    const raw = source[key];
    const num = Number(raw);
    if (raw != null && Number.isFinite(num)) {
      return num;
    }
  }
  return null;
};

const BIG_FIVE_KEYS = ['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism'];

const ANTI_CHEAT_CHECKS = ['faceDetection', 'audioReading', 'maskDetection', 'headPoseDetection', 'faceSwitchDetection'];

// 上游没有样本时五项都返回 0，按无数据处理
const bigFiveOf = distribution => {
  if (!distribution || typeof distribution !== 'object') {
    return null;
  }
  const result = {};
  BIG_FIVE_KEYS.forEach(key => {
    result[key] = Number(distribution[key]?.score) || 0;
  });
  return BIG_FIVE_KEYS.some(key => result[key] > 0) ? result : null;
};

const antiCheatOf = stats => {
  if (!stats || typeof stats !== 'object') {
    return null;
  }
  const checks = ANTI_CHEAT_CHECKS.map(key => {
    const passed = Number(stats[`${key}Passed`]) || 0;
    return { key, passed, total: passed + (Number(stats[`${key}Failed`]) || 0) };
  }).filter(item => item.total > 0);
  const suspects = Number(stats.cheatSuspectCount) || 0;
  const exceptions = Number(stats.exceptionCount) || 0;
  return checks.length || suspects || exceptions || Number(stats.totalChecked) ? { suspects, exceptions, checks } : null;
};

const mapDashboard = dashboard => {
  const data = dashboard && typeof dashboard === 'object' ? dashboard : {};
  const nested = data.data && typeof data.data === 'object' ? data.data : data;
  const overview = nested.overview && typeof nested.overview === 'object' ? nested.overview : null;
  const source = Object.assign({}, nested, overview);
  // 没有已出分的面试时上游分数为 0，不能当作真实得分
  const scored = !overview || Number(overview.averageScore) > 0 || Number(overview.maxScore) > 0;
  const finished = overview ? ['submittedInterviews', 'checkInterviews', 'completedInterviews'].reduce((sum, key) => sum + (Number(overview[key]) || 0), 0) : null;
  return {
    raw: dashboard || null,
    avgScore: scored ? pickNumber(source, ['avgScore', 'averageScore', 'scoreAvg', 'avg']) : null,
    minScore: scored ? pickNumber(source, ['minScore', 'scoreMin', 'min']) : null,
    maxScore: scored ? pickNumber(source, ['maxScore', 'scoreMax', 'max']) : null,
    softScore: pickNumber(source, ['softScore', 'softSkillScore', 'avgSoftScore']),
    hardScore: pickNumber(source, ['hardScore', 'hardSkillScore', 'avgHardScore']),
    oralScore: pickNumber(source, ['oralScore', 'speakingScore', 'avgOralScore']),
    inviteCount: pickNumber(source, ['inviteCount', 'invitedCount', 'invited', 'usage']),
    participateCount: pickNumber(source, ['participateCount', 'attendedCount', 'participated', 'started']),
    completeCount: finished ?? pickNumber(source, ['completeCount', 'completed', 'finished']),
    reportCount: pickNumber(source, ['reportCount', 'reports', 'completedInterviews']),
    bigFive: bigFiveOf(nested.bigFiveDistribution) || nested.bigFive || nested.big5 || nested.personality || null,
    antiCheat: antiCheatOf(nested.antiCheatingStats)
  };
};

const interviewScoreOf = row => {
  if (isReportFailed(row)) {
    return null;
  }
  const score = row?.score ?? row?.totalScore ?? row?.options?.reportScore ?? row?.report?.total_score ?? row?.report?.score;
  return score == null || score === '' || !Number.isFinite(Number(score)) ? null : Number(score);
};

const round1 = value => Math.round(value * 10) / 10;

const scoreStatsOf = values => {
  const list = (values || []).filter(value => value != null && value !== '' && Number.isFinite(Number(value))).map(value => round1(Number(value)));
  if (!list.length) {
    return null;
  }
  return { avg: round1(list.reduce((sum, value) => sum + value, 0) / list.length), min: Math.min(...list), max: Math.max(...list), values: list };
};

const interviewAbilityStats = rows => {
  const list = (rows || []).filter(row => !isReportFailed(row));
  return {
    overall: scoreStatsOf(list.map(interviewScoreOf)),
    soft: scoreStatsOf(list.map(row => row.report?.soft_skill?.score)),
    hard: scoreStatsOf(list.map(row => row.report?.hard_skill?.score)),
    oral: scoreStatsOf(list.map(row => row.report?.oral?.score))
  };
};

/** 按分数降序的名次，同分并列（1、1、3）；scores 须已降序 */
const ranksOf = scores => scores.map(score => scores.indexOf(score) + 1);

/** 各条实际参与筛选的规则命中人数；未启用筛选时的记录不计入 */
const screeningRuleStats = (rules = {}, applications = []) => {
  const results = applications.map(item => item.screeningResult).filter(item => item && item.passed != null && !(item.reasons || []).includes('screening_disabled'));
  const hits = test => results.filter(item => !(item.reasons || []).some(test)).length;
  const list = [];
  if (rules.enabled === false) {
    return list;
  }
  if (Number(rules.minYears) > 0) {
    list.push({ type: 'experience', value: Number(rules.minYears), passed: hits(reason => reason.startsWith('years_below_')), total: results.length });
  }
  if (rules.education) {
    list.push({ type: 'education', value: rules.education, passed: hits(reason => reason.startsWith('education_')), total: results.length });
  }
  if ((rules.requiredKeywords || []).length) {
    list.push({ type: 'skills', value: rules.requiredKeywords.join(', '), passed: hits(reason => reason.startsWith('missing_')), total: results.length });
  }
  return list;
};

module.exports = {
  STAGES,
  DEFAULT_PIPELINE,
  DEFAULT_SCREENING,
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
};
