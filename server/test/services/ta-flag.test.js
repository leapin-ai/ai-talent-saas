const test = require('node:test');
const assert = require('node:assert/strict');
const Fastify = require('fastify');
const taService = require('../../libs/services/ta');

const mark = (...cheatType) => ({ isCheat: 'yes', cheatType });

const setup = async (data, feedback) => {
  const application = Object.assign({ id: '1', tenantId: 't', interviewId: 'i', riskFlags: [], flag: '' }, data);
  application.update = async patch => Object.assign(application, patch);
  const remote = { feedback };
  const fastify = Fastify();
  fastify.decorate('ta', {
    models: { taApplication: { findOne: async ({ where }) => (where.tenantId === 't' ? application : null) } },
    services: { aiInterview: { detail: async () => ({}), getInterviewDetail: async () => remote } }
  });
  await fastify.register(taService, { name: 'ta' });
  return { ta: fastify.ta.services.ta, application, remote };
};

test('each cheat type is its own flag, and a removed one does not come back', async () => {
  const { ta, application, remote } = await setup({}, { hasCheat: true, marks: { a: mark('read', 'change'), b: mark('read') } });
  await ta.interviewReport({ tenantId: 't', id: '1' });
  assert.deepEqual(application.riskFlags, [{ key: 'cheat:read' }, { key: 'cheat:change' }]);

  await ta.removeFlag({ tenantId: 't', id: '1', key: 'cheat:read' });
  remote.feedback.marks.c = mark('hand');
  await ta.interviewReport({ tenantId: 't', id: '1' });
  assert.deepEqual(
    application.riskFlags.filter(item => !item.removed).map(item => item.key),
    ['cheat:change', 'cheat:hand']
  );
});

test('a cheat mark withdrawn in the interview system drops the flag', async () => {
  const { ta, application } = await setup({ riskFlags: [{ key: 'cheat' }] }, { hasCheat: false, marks: {} });
  await ta.interviewReport({ tenantId: 't', id: '1' });
  assert.deepEqual(application.riskFlags, []);
});

test('screening and old manual flags can be removed, unknown flags and other tenants cannot', async () => {
  const { ta, application } = await setup({ flag: '优先跟进' });
  await ta.removeFlag({ tenantId: 't', id: '1', key: 'manual' });
  await ta.removeFlag({ tenantId: 't', id: '1', key: 'screening' });
  assert.equal(application.flag, '');
  assert.deepEqual(application.riskFlags, [{ key: 'screening', removed: true }]);
  await assert.rejects(() => ta.removeFlag({ tenantId: 't', id: '1', key: 'cheat' }), /标记不存在/);
  await assert.rejects(() => ta.removeFlag({ tenantId: 'x', id: '1', key: 'manual' }));
});
