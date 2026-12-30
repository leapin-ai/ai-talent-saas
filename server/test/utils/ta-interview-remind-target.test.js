const test = require('node:test');
const assert = require('node:assert/strict');
const createHandlers = require('../../libs/tasks/handlers');

test('ta-interview-remind 的 targetId 必须是数字，才能写入 BIGINT 列', async () => {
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
  assert.equal(typeof declaration.query, 'function');
  const list = await declaration.query();
  assert.equal(list.length, 1);
  assert.equal(list[0].targetType, 'system');
  assert.match(String(list[0].targetId), /^[0-9]+$/);
});
