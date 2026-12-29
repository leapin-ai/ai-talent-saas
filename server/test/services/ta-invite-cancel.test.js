const test = require('node:test');
const assert = require('node:assert/strict');
const Fastify = require('fastify');
const taService = require('../../libs/services/ta');

const recordOf = data => {
  const record = Object.assign({}, data);
  record.update = async patch => Object.assign(record, patch);
  return record;
};

const setup = async ({ remoteRows = [], invite = {}, application = {} } = {}) => {
  const calls = [];
  const logs = [];
  const created = [];
  const job = recordOf({ id: '1', tenantId: 't', status: 'active', projectId: 'p1', pipelineConfig: {} });
  const row = recordOf(Object.assign({ id: '10', tenantId: 't', jobId: '1', applicationId: '5', inviteId: 'r10', status: 'invited', expiresAt: new Date(Date.now() + 864e5) }, invite));
  const target = recordOf(Object.assign({ id: '5', tenantId: 't', stage: 'ai_interview', interviewStatus: 'invited', interviewId: 'c1', clientUserId: 'c1', taJob: job, taCandidate: { name: 'Lin', email: 'a@b.c' } }, application));
  const record = name => async payload => {
    calls.push([name, payload.body]);
    return {};
  };
  const fastify = Fastify();
  fastify.decorate('ta', {
    models: {
      taInvite: {
        findOne: async ({ where }) => (where.id === row.id || where.inviteId === row.inviteId ? row : null),
        findAll: async () => [row],
        create: async data => {
          created.push(data);
          return recordOf(data);
        }
      },
      taApplication: { findOne: async () => target, findAll: async () => [], update: async patch => Object.assign(target, patch) },
      taJob: { findOne: async () => job, findAll: async () => [job] },
      taStageLog: { create: async data => logs.push(data) }
    },
    services: {
      aiInterview: {
        listInvites: async ({ currentPage, perPage }) => ({ pageData: remoteRows.slice((currentPage - 1) * perPage, currentPage * perPage) }),
        getInterviewList: async () => ({ pageData: [] }),
        modifyInviteExpires: record('expires'),
        cancelInterview: record('cancel'),
        saveInterviewProject: record('save'),
        inviteCandidate: async () => ({ inviteId: 'r11' })
      }
    }
  });
  await fastify.register(taService, { name: 'ta' });
  return { fastify, ta: fastify.ta.services.ta, calls, logs, created, row, target };
};

test('voiding an unopened invite expires the link and never touches an interview record', async () => {
  const { ta, calls, logs, row, target } = await setup({ remoteRows: [{ id: 'r10', clientUser: null }] });
  await ta.cancelInvite({ tenantId: 't', id: '10', actor: 'HR' });
  assert.deepEqual(
    calls.map(([name]) => name),
    ['expires']
  );
  assert.equal(calls[0][1].id, 'r10');
  assert.ok(new Date(calls[0][1].expires).getTime() <= Date.now());
  assert.equal(row.status, 'canceled');
  assert.deepEqual([target.interviewStatus, target.interviewId, target.clientUserId, target.stage], ['canceled', null, null, 'ai_interview']);
  assert.deepEqual([logs[0].note, logs[0].actor], ['invite canceled', 'HR']);
  await ta.cancelInvite({ tenantId: 't', id: '10' });
  assert.equal(calls.length, 1);
});

test('voiding a started interview expires the link first, then cancels the record, even past the first page', async () => {
  const others = Array.from({ length: 100 }, (_, index) => ({ id: `x${index}` }));
  const { ta, calls } = await setup({ remoteRows: [...others, { id: 'r10', clientUser: { id: 'c9', status: 'running' } }] });
  await ta.cancelInvite({ tenantId: 't', id: '10' });
  assert.deepEqual(
    calls.map(([name, body]) => [name, body.id]),
    [
      ['expires', 'r10'],
      ['cancel', 'c9']
    ]
  );
});

test('an interview finished remotely but not synced yet cannot be voided', async () => {
  const { ta, calls, row } = await setup({ remoteRows: [{ id: 'r10', clientUser: { id: 'c1', status: 'check' } }] });
  await assert.rejects(() => ta.cancelInvite({ tenantId: 't', id: '10' }), /已完成 AI 面试/);
  assert.equal(calls.length, 0);
  assert.equal(row.status, 'invited');
});

test('after voiding, sync leaves the old record alone and a new invite can be sent', async () => {
  const { ta, logs, created, row, target } = await setup({ remoteRows: [{ id: 'r10', clientUser: { id: 'c1', status: 'running' } }] });
  await ta.cancelInvite({ tenantId: 't', id: '10' });
  await ta.syncAllInterviews();
  assert.equal(target.clientUserId, null);
  assert.equal(row.status, 'canceled');
  await ta.inviteApplication({ tenantId: 't', id: '5', actor: 'HR' });
  assert.equal(created[0].inviteId, 'r11');
  assert.equal(target.interviewStatus, 'invited');
  assert.deepEqual(
    logs.map(log => log.note),
    ['invite canceled', 'invited']
  );
});

test('pipeline board items carry invites and interviews newest first for card actions', async () => {
  const { fastify, ta, target } = await setup();
  const { models } = fastify.ta;
  models.taApplication.findAll = async () => [Object.assign(target, { toJSON: () => ({ id: target.id, stage: target.stage }) })];
  models.taStageLog.findAll = async () => [];
  models.taInvite.findAll = async () => [
    { id: '1', applicationId: '5' },
    { id: '2', applicationId: '5' }
  ];
  models.taInterview = {
    findAll: async () => [
      { id: 'a', applicationId: '5' },
      { id: 'b', applicationId: '5' }
    ]
  };
  const board = await ta.pipelineBoard({ tenantId: 't', jobId: '1' });
  const [item] = board.columns.find(column => column.stage === 'ai_interview').items;
  assert.deepEqual(
    item.invites.map(row => row.id),
    ['2', '1']
  );
  assert.deepEqual(
    item.interviews.map(row => row.id),
    ['b', 'a']
  );
});

test('pipeline board loads 20 items per column page', async () => {
  const { fastify, ta, target } = await setup();
  const { models } = fastify.ta;
  const queries = [];
  models.taApplication.findAll = async query => {
    queries.push(query);
    return [Object.assign(target, { toJSON: () => ({ id: target.id, stage: target.stage }) })];
  };
  models.taStageLog.findAll = async () => [];
  models.taInterview = { findAll: async () => [] };
  const board = await ta.pipelineBoard({ tenantId: 't', jobId: '1' });
  const column = board.columns.find(item => item.stage === 'ai_interview');
  assert.equal(column.total, 1);
  assert.equal(board.columns.find(item => item.stage === 'offer').total, 0);
  assert.deepEqual([queries[1].offset, queries[1].limit, queries[1].where.stage], [0, 20, 'ai_interview']);
  await ta.pipelineColumn({ tenantId: 't', jobId: '1', stage: 'ai_interview', currentPage: 2 });
  assert.deepEqual([queries[2].offset, queries[2].limit], [20, 20]);
  await assert.rejects(ta.pipelineColumn({ tenantId: 't', jobId: '1', stage: 'nope' }));
});
