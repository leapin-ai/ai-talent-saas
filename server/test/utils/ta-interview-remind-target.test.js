const test = require('node:test');
const assert = require('node:assert/strict');
const createHandlers = require('../../libs/tasks/handlers');

test('ta-interview-remind 不注册周期计划，扫描本身不往队列写空记录', () => {
  const handlers = createHandlers({
    config: {
      SYNC_ORG_SYNC_CRON: '',
      READINESS_ANSWER_SYNC_CRON: '',
      TA_INTERVIEW_SYNC_CRON: '',
      TA_INTERVIEW_REMIND_CRON: '* * * * *',
      TA_OWNER_DIGEST_CRON: ''
    }
  });
  const declaration = handlers['ta-interview-remind'];
  assert.equal(typeof declaration, 'function');
  assert.equal(declaration.schedule, undefined);
  assert.equal(declaration.query, undefined);
});

test('ta-interview-remind 执行器只发送指定面试，遗留扫描任务仍走整批发送', async () => {
  const runner = require('../../libs/tasks/ta-interview-remind');
  const calls = [];
  const fastify = {
    project: {
      services: {
        taInterview: {
          sendReminderTask: async args => {
            calls.push(['one', args]);
            return { skipped: false, sent: 1 };
          },
          sendReminders: async () => {
            calls.push(['all']);
            return { due: 2, sent: 2 };
          }
        }
      }
    }
  };
  const one = await runner(fastify, {}, { task: { targetType: 'taInterview', targetId: '88', input: { interviewId: '88', tenantId: 't1', name: '面试提醒 张三' } } });
  assert.deepEqual(one, { name: '面试提醒 张三', skipped: false, sent: 1 });
  const leftover = await runner(fastify, {}, { task: { targetType: 'system', targetId: '1', input: { name: 'TA 面试提醒' } } });
  assert.deepEqual(leftover, { name: 'TA 面试提醒', due: 2, sent: 2 });
  assert.deepEqual(calls, [['one', { interviewId: '88', tenantId: 't1' }], ['all']]);
});
