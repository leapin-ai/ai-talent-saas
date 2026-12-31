const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderTemplate, validateTemplateHtml } = require('@kne/message-template');
const { normalizeSchedule, normalizeFeedback, normalizeEmail, reminderStatusFor, interviewTimeText, interviewMailVars } = require('../../libs/utils/ta-interview');
const taInterviewPlugin = require('../../libs/services/taInterview');

const NOW = Date.parse('2026-12-28T06:00:00Z');
const START = '2026-12-30T02:00:00Z';
const END = '2026-12-30T02:30:00Z';

test('schedule keeps the field that matches the interview type', () => {
  assert.deepEqual(normalizeSchedule({ startAt: START, endAt: END, type: 'onsite', address: ' 上海 ', link: 'https://x.test' }, NOW), { startAt: new Date(START), endAt: new Date(END), type: 'onsite', location: '上海' });
  assert.equal(normalizeSchedule({ startAt: START, endAt: END, type: 'remote', address: '上海', link: 'https://x.test/a' }, NOW).location, 'https://x.test/a');
});

test('schedule rejects past time, unknown type, missing place and unsafe links', () => {
  assert.throws(() => normalizeSchedule({ startAt: '', type: 'onsite', address: 'a' }, NOW), /选择面试时间/);
  assert.throws(() => normalizeSchedule({ startAt: '2026-12-28T05:00:00Z', type: 'onsite', address: 'a' }, NOW), /晚于当前时间/);
  assert.throws(() => normalizeSchedule({ startAt: START, endAt: START, type: 'onsite', address: 'a' }, NOW), /时间段/);
  assert.throws(() => normalizeSchedule({ startAt: START, endAt: END, type: 'phone', address: 'a' }, NOW), /面试类型/);
  assert.throws(() => normalizeSchedule({ startAt: START, endAt: END, type: 'onsite', link: 'https://x.test' }, NOW), /面试地址/);
  assert.throws(() => normalizeSchedule({ startAt: START, endAt: END, type: 'remote', link: 'javascript:alert(1)' }, NOW), /http/);
});

test('feedback needs a result and content, rating is optional', () => {
  assert.deepEqual(normalizeFeedback({ result: 'pass', content: ' 好 ' }), { result: 'pass', rating: null, content: '好' });
  assert.equal(normalizeFeedback({ result: 'hold', rating: 4, content: 'x' }).rating, 4);
  assert.throws(() => normalizeFeedback({ result: 'x', content: 'x' }), /结论/);
  assert.throws(() => normalizeFeedback({ result: 'pass', rating: 9, content: 'x' }), /评分/);
  assert.throws(() => normalizeFeedback({ result: 'pass', content: ' ' }), /评价/);
  assert.throws(() => normalizeEmail('a@b'), /邮箱/);
});

test('reminder is skipped without email or when the interview is within the hour', () => {
  assert.equal(reminderStatusFor({ startAt: START, email: 'a@x.test' }, NOW), 'pending');
  assert.equal(reminderStatusFor({ startAt: START, email: '' }, NOW), 'skipped');
  assert.equal(reminderStatusFor({ startAt: NOW + 30 * 60000, email: 'a@x.test' }, NOW), 'skipped');
});

test('mail time is always shown in GMT+8', () => {
  assert.equal(interviewTimeText(START), '2026-12-30 10:00');
  assert.equal(interviewMailVars({ startAt: START, endAt: END, type: 'onsite', location: '上海' }).scheduledAt, '2026-12-30 10:00-10:30 (GMT+8)');
});

const htmlOf = fileName =>
  fs
    .readFileSync(path.join(__dirname, '../../messageTemplate', fileName), 'utf8')
    .split('<!-- html -->')[1]
    .trim();

['TAHUMANINTERVIEW[zh-CN]_0_人工面试邀请', 'TAHUMANINTERVIEW[en-US]_0_人工面试邀请', 'TAINTERVIEWREMIND[zh-CN]_0_人工面试提醒', 'TAINTERVIEWREMIND[en-US]_0_人工面试提醒'].forEach(name => {
  test(`${name} shows a link for remote and an address for onsite`, () => {
    const html = htmlOf(`${name}.liquid`);
    assert.equal(validateTemplateHtml(html).ok, true);
    const remote = renderTemplate(html, interviewMailVars({ startAt: START, type: 'remote', location: 'https://x.test/room' }), { type: 'html' });
    assert.match(remote, /<a href="https:\/\/x\.test\/room">/);
    const onsite = renderTemplate(html, interviewMailVars({ startAt: START, type: 'onsite', location: '示例路 1 号' }), { type: 'html' });
    assert.match(onsite, /示例路 1 号/);
    assert.doesNotMatch(onsite, /<a href/);
  });
});

['zh-CN', 'en-US'].forEach(language => {
  test(`feedback request mail renders in ${language}`, () => {
    const html = htmlOf(`TAINTERVIEWFEEDBACK[${language}]_0_人工面试反馈.liquid`);
    assert.equal(validateTemplateHtml(html).ok, true);
    assert.match(renderTemplate(html, { feedbackUrl: 'https://x.test/f?code=1' }, { type: 'html' }), /href="https:\/\/x\.test\/f\?code=1"/);
  });
});

const matches = (row, where) =>
  Object.entries(where).every(([key, value]) => {
    if (key === 'startAt' && value && !(value instanceof Date)) {
      return Object.getOwnPropertySymbols(value).every(op => (String(op).includes('gt') ? row.startAt > value[op] : row.startAt <= value[op]));
    }
    return value instanceof Date ? +row[key] === +value : (row[key] ?? null) === value;
  });

const setup = async ({ candidate = { name: '张三', email: 'c@x.test' }, stage = 'interview', failMail = false } = {}) => {
  const rows = [];
  const mails = [];
  const logs = [];
  const codes = new Map();
  const state = { failMail };
  const application = { id: 'a1', stage, tenantId: 't1', taJob: { id: 'j1', name: '产品经理', aiInterview: {} }, taCandidate: candidate };
  const wrap = row => Object.assign(row, { update: async values => Object.assign(row, values) });
  const taInterview = {
    findOne: async ({ where }) => rows.filter(row => matches(row, where)).at(-1) || null,
    findAll: async ({ where }) => rows.filter(row => matches(row, where)),
    create: async values => {
      const row = wrap(Object.assign({ id: `i${rows.length + 1}` }, values));
      rows.push(row);
      return row;
    },
    update: async (values, { where }) => {
      const hit = rows.filter(row => matches(row, where));
      hit.forEach(row => Object.assign(row, values));
      return [hit.length];
    }
  };
  const services = {
    ta: {
      requireApplication: async () => application,
      logStage: async item => logs.push(item),
      resolveInviteTemplate: async () => ({ code: 'TAHUMANINTERVIEW[zh-CN]' }),
      resolveResendTemplate: async () => ({ code: 'TAAPPLICATIONINVITE[a1]', level: 1 }),
      humanInterviewMailProps: async ({ candidateName, jobName }) => ({ candidateName, jobName, companyName: '公司' })
    }
  };
  const createdTasks = [];
  const fastify = {
    talent: { models: { taInterview, taApplication: { findOne: async () => application }, taCandidate: {}, taJob: {} }, services },
    config: { ORIGIN: 'https://app.test' },
    log: { warn: () => {} },
    task: {
      models: {
        task: {
          findOne: async ({ where }) =>
            createdTasks.find(item => item.type === where.type && item.targetType === where.targetType && String(item.targetId) === String(where.targetId) && ['pending', 'running', 'waiting'].includes(item.status)) || null
        }
      },
      services: {
        create: async values => {
          const task = Object.assign({ id: `task${createdTasks.length + 1}`, status: 'pending' }, values);
          createdTasks.push(task);
          return task;
        }
      }
    },
    tenant: { services: { user: { detail: async ({ id }) => (id === 'u1' ? { name: '李经理', email: 'li@x.test' } : { name: '无邮箱' }) } } },
    shorten: {
      services: {
        sign: async target => {
          const code = `C${codes.size + 1}`;
          codes.set(code, target);
          return code;
        },
        decode: async code => {
          if (!codes.has(code)) {
            throw new Error('shorten error');
          }
          return codes.get(code);
        },
        remove: async code => codes.delete(code)
      }
    },
    message: {
      services: {
        sendMessage: async params => {
          if (state.failMail) {
            throw new Error('smtp');
          }
          mails.push(params);
        }
      }
    }
  };
  await taInterviewPlugin(fastify, { name: 'talent' });
  return { service: services.taInterview, rows, mails, logs, codes, application, state, createdTasks };
};

const later = minutes => new Date(Date.now() + minutes * 60000).toISOString();
const arrange = (service, minutes = 180) => service.schedule({ tenantId: 't1', id: 'a1', startAt: later(minutes), endAt: later(minutes + 30), type: 'remote', link: 'https://x.test/room', actor: '管理员' });

test('rescheduling updates the open interview and resets the reminder, feedback starts a new round', async () => {
  const { service, rows, mails, logs } = await setup();
  await arrange(service);
  rows[0].reminderStatus = 'sent';
  await arrange(service, 300);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reminderStatus, 'pending');
  assert.equal(rows[0].mailStatus, 'sent');
  assert.equal(mails.length, 2);
  assert.match(logs[0].note, /^scheduled \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  await service.saveFeedback({ tenantId: 't1', id: 'i1', result: 'pass', content: '好', actor: '管理员' });
  await arrange(service, 400);
  assert.equal(rows.length, 2);
});

test('a failed invitation keeps the arrangement and is reported', async () => {
  const { service, rows } = await setup({ failMail: true });
  await arrange(service);
  assert.equal(rows[0].mailStatus, 'failed');
  assert.equal(rows[0].reminderStatus, 'pending');
});

test('a failed invitation can be resent with the same template', async () => {
  const { service, rows, mails, state } = await setup({ failMail: true });
  await arrange(service);
  await assert.rejects(service.resendInvitation({ tenantId: 't1', id: 'i1' }), /发送失败/);
  assert.equal(rows[0].mailStatus, 'failed');
  state.failMail = false;
  await service.resendInvitation({ tenantId: 't1', id: 'i1' });
  assert.equal(rows[0].mailStatus, 'sent');
  assert.equal(mails[0].code, 'TAAPPLICATIONINVITE[a1]');
  assert.equal(mails[0].name, 'c@x.test');
  await assert.rejects(service.resendInvitation({ tenantId: 't1', id: 'i1' }), /无需重发/);
});

test('scheduling outside the interview stage is rejected', async () => {
  const { service, rows } = await setup({ stage: 'offer' });
  await assert.rejects(arrange(service), /当前阶段/);
  assert.equal(rows.length, 0);
});

test('reminder goes out once within the hour before start', async () => {
  const { service, rows, mails } = await setup();
  await arrange(service);
  assert.deepEqual(await service.sendReminders(), { due: 0, sent: 0 });
  rows[0].startAt = new Date(Date.now() + 50 * 60000);
  assert.deepEqual(await Promise.all([service.sendReminders(), service.sendReminders()]).then(list => list.reduce((sum, item) => sum + item.sent, 0)), 1);
  assert.equal((await service.sendReminders()).sent, 0);
  assert.equal(mails.filter(item => item.code.startsWith('TAINTERVIEWREMIND')).length, 1);
});

test('enqueue creates one reminder task only when an interview is due', async () => {
  const { service, rows, createdTasks } = await setup();
  await arrange(service);
  assert.deepEqual(await service.enqueueDueReminders(), { due: 0, created: 0 });
  assert.equal(createdTasks.length, 0);
  rows[0].startAt = new Date(Date.now() + 50 * 60000);
  assert.deepEqual(await service.enqueueDueReminders(), { due: 1, created: 1 });
  assert.equal(createdTasks.length, 1);
  assert.equal(createdTasks[0].type, 'ta-interview-remind');
  assert.equal(createdTasks[0].targetType, 'taInterview');
  assert.equal(createdTasks[0].targetId, 'i1');
  assert.equal(createdTasks[0].input.interviewId, 'i1');
  assert.equal(createdTasks[0].input.tenantId, 't1');
  assert.match(createdTasks[0].input.name, /张三/);
  assert.deepEqual(await service.enqueueDueReminders(), { due: 1, created: 0 });
  assert.equal(createdTasks.length, 1);
  assert.deepEqual(await service.sendReminderTask({ interviewId: 'i1', tenantId: 't1' }), { skipped: false, sent: 1, interviewId: 'i1', reminderStatus: 'sent' });
  createdTasks[0].status = 'success';
  assert.deepEqual(await service.enqueueDueReminders(), { due: 0, created: 0 });
});

test('reminder retries up to three times and skips candidates who left the stage', async () => {
  const failing = await setup();
  await arrange(failing.service);
  failing.rows[0].startAt = new Date(Date.now() + 50 * 60000);
  failing.state.failMail = true;
  await failing.service.sendReminders();
  assert.equal(failing.rows[0].reminderStatus, 'pending');
  await failing.service.sendReminders();
  await failing.service.sendReminders();
  assert.equal(failing.rows[0].reminderStatus, 'failed');

  const left = await setup();
  await arrange(left.service);
  left.rows[0].startAt = new Date(Date.now() + 50 * 60000);
  left.application.stage = 'archived';
  assert.equal((await left.service.sendReminders()).sent, 0);
  assert.equal(left.rows[0].reminderStatus, 'skipped');
});

test('feedback link accepts one submission and exposes no contact details', async () => {
  const { service, rows, mails, codes } = await setup();
  await arrange(service);
  await service.requestFeedback({ tenantId: 't1', id: 'i1', userId: 'u1' });
  await service.requestFeedback({ tenantId: 't1', id: 'i1', email: 'Other@x.test' });
  assert.deepEqual(
    rows[0].feedbackRequests.map(item => item.email),
    ['li@x.test', 'other@x.test']
  );
  assert.equal(mails.at(-1).props.feedbackUrl.endsWith('/ta-interview-feedback?code=C2'), true);
  const detail = await service.publicFeedbackDetail({ code: 'C1' });
  assert.deepEqual(Object.keys(detail).sort(), ['candidateName', 'companyName', 'endAt', 'jobName', 'language', 'startAt', 'submitted', 'type']);
  await service.publicSubmitFeedback({ code: 'C1', result: 'pass', rating: 5, content: '好' });
  assert.equal(rows[0].feedback.author, '李经理');
  await assert.rejects(service.publicSubmitFeedback({ code: 'C2', result: 'reject', content: '差' }), /已提交/);
  await assert.rejects(service.requestFeedback({ tenantId: 't1', id: 'i1', email: 'a@x.test' }), /已有反馈/);
  codes.set('OTHER', JSON.stringify({ type: 'readinessConfirm', tenantId: 't1', interviewId: 'i1' }));
  await assert.rejects(service.publicFeedbackDetail({ code: 'OTHER' }), /无效或已过期/);
  await assert.rejects(service.publicFeedbackDetail({ code: 'NONE' }), /无效或已过期/);
});

test('feedback link is dropped when the mail fails or the user has no email', async () => {
  const { service, rows, codes, state } = await setup();
  await arrange(service);
  await assert.rejects(service.requestFeedback({ tenantId: 't1', id: 'i1', userId: 'u2' }), /没有邮箱/);
  state.failMail = true;
  await assert.rejects(service.requestFeedback({ tenantId: 't1', id: 'i1', email: 'a@x.test' }), /发送失败/);
  assert.equal(codes.size, 0);
  assert.equal(rows[0].feedbackRequests, undefined);
});
