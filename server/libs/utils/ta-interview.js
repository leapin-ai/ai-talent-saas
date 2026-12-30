const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');

dayjs.extend(utc);
dayjs.extend(timezone);

const { formatProjectMessageSync } = require('./projectMessage');

const DISPLAY_TZ = 'Asia/Shanghai';
const REMIND_BEFORE_MS = 60 * 60 * 1000;
const MAX_REMINDER_ATTEMPTS = 3;
const INTERVIEW_TYPES = ['onsite', 'remote'];
const FEEDBACK_RESULTS = ['pass', 'hold', 'reject'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const badRequest = message => Object.assign(new Error(message), { statusCode: 400 });
const text = value => String(value == null ? '' : value).trim();

const isHttpUrl = value => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch (e) {
    return false;
  }
};

const normalizeSchedule = ({ startAt, endAt, type, address, link } = {}, now = Date.now()) => {
  const start = new Date(startAt || NaN);
  if (Number.isNaN(start.getTime())) {
    throw badRequest('请选择面试时间');
  }
  if (start.getTime() <= now) {
    throw badRequest('面试时间须晚于当前时间');
  }
  const end = new Date(endAt || NaN);
  if (Number.isNaN(end.getTime()) || end <= start) {
    throw badRequest('请选择有效的面试时间段');
  }
  if (!INTERVIEW_TYPES.includes(type)) {
    throw badRequest('请选择面试类型');
  }
  const location = text(type === 'remote' ? link : address);
  if (!location) {
    throw badRequest(type === 'remote' ? '请填写面试链接' : '请填写面试地址');
  }
  if (location.length > 1000) {
    throw badRequest('面试地址或链接过长');
  }
  if (type === 'remote' && !isHttpUrl(location)) {
    throw badRequest('面试链接须以 http:// 或 https:// 开头');
  }
  return { startAt: start, endAt: end, type, location };
};

const normalizeFeedback = ({ result, rating, content } = {}) => {
  if (!FEEDBACK_RESULTS.includes(result)) {
    throw badRequest('请选择面试结论');
  }
  const score = Number(rating) || 0;
  if (!Number.isInteger(score) || score < 0 || score > 5) {
    throw badRequest('评分须为 1 到 5');
  }
  const body = text(content);
  if (!body) {
    throw badRequest('请填写面试评价');
  }
  if (body.length > 5000) {
    throw badRequest('面试评价不能超过 5000 字');
  }
  return { result, rating: score || null, content: body };
};

const normalizeEmail = value => {
  const email = text(value).toLowerCase();
  if (!EMAIL.test(email)) {
    throw badRequest('请输入有效的邮箱');
  }
  return email;
};

/** 距开始不足 1 小时才安排的，邀请邮件本身就是提醒，不再重复发 */
const reminderStatusFor = ({ startAt, email }, now = Date.now()) => (email && new Date(startAt).getTime() - now > REMIND_BEFORE_MS ? 'pending' : 'skipped');

const interviewTimeText = startAt => dayjs(startAt).tz(DISPLAY_TZ).format('YYYY-MM-DD HH:mm');

const interviewRangeText = ({ startAt, endAt }) => (endAt ? `${interviewTimeText(startAt)}-${dayjs(endAt).tz(DISPLAY_TZ).format('HH:mm')}` : interviewTimeText(startAt));

const interviewMailVars = ({ startAt, endAt, type, location }, english) => {
  const language = english ? 'en-US' : 'zh-CN';
  return {
    scheduledAt: `${interviewRangeText({ startAt, endAt })} (GMT+8)`,
    interviewType: formatProjectMessageSync(language, type === 'remote' ? 'ta.interviewType.remote' : 'ta.interviewType.onsite'),
    location,
    meetingUrl: type === 'remote' ? location : ''
  };
};

module.exports = {
  REMIND_BEFORE_MS,
  MAX_REMINDER_ATTEMPTS,
  normalizeSchedule,
  normalizeFeedback,
  normalizeEmail,
  reminderStatusFor,
  interviewTimeText,
  interviewMailVars
};
