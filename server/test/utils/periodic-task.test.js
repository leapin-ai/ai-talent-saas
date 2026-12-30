const test = require('node:test');
const assert = require('node:assert/strict');
const { scheduleFromCron, maxFailuresOf, consecutiveFailedCount, pauseIfFailedTooMany } = require('../../libs/utils/periodic-task');

test('scheduleFromCron 空值不注册周期，非空带上海时区', () => {
  assert.equal(scheduleFromCron(''), null);
  assert.equal(scheduleFromCron('   '), null);
  assert.deepEqual(scheduleFromCron('*/5 * * * *'), { cron: '*/5 * * * *', timezone: 'Asia/Shanghai' });
});

test('maxFailuresOf 读取配置，非法值回退默认 5', () => {
  assert.equal(maxFailuresOf({ config: { PERIODIC_TASK_MAX_FAILURES: 3 } }), 3);
  assert.equal(maxFailuresOf({ config: { PERIODIC_TASK_MAX_FAILURES: 0 } }), 5);
  assert.equal(maxFailuresOf({ config: {} }), 5);
});

test('consecutiveFailedCount 只统计最近连续失败', async () => {
  const rows = [{ status: 'failed' }, { status: 'failed' }, { status: 'success' }, { status: 'failed' }];
  const fastify = {
    sequelize: { Sequelize: { Op: { in: 'in' } } },
    task: {
      models: {
        task: {
          findAll: async () => rows
        }
      }
    }
  };
  assert.equal(await consecutiveFailedCount(fastify, { type: 'readiness-answer-sync', targetType: 'tenant', targetId: 't1' }, 5), 2);
});

test('连续失败未达上限不暂停，达到后 pauseSchedule', async () => {
  const paused = [];
  const makeFastify = statuses => ({
    config: { PERIODIC_TASK_MAX_FAILURES: 3 },
    log: { warn: () => {} },
    sequelize: { Sequelize: { Op: { in: 'in' } } },
    task: {
      models: {
        task: {
          findAll: async () => statuses.map(status => ({ status }))
        }
      },
      services: {
        pauseSchedule: async payload => {
          paused.push(payload);
        }
      }
    }
  });
  const task = { type: 'readiness-answer-sync', targetType: 'tenant', targetId: 358 };

  assert.equal(await pauseIfFailedTooMany(makeFastify(['failed', 'failed']), task), false);
  assert.equal(paused.length, 0);

  assert.equal(await pauseIfFailedTooMany(makeFastify(['failed', 'failed', 'failed']), task), true);
  assert.deepEqual(paused, [{ type: 'readiness-answer-sync', targetType: 'tenant', targetId: '358' }]);
});
