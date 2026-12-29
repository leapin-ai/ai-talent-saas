const test = require('node:test');
const assert = require('node:assert/strict');
const Fastify = require('fastify');
const taService = require('../../libs/services/ta');

const setup = async ({ screeningRules, pipelineConfig, resumeParsed, stage = 'archived' } = {}) => {
  const job = {
    id: 'j1',
    tenantId: 't',
    status: 'active',
    pipelineConfig: Object.assign({ screening: true, aiInterview: true, interview: true, offer: true, hired: true }, pipelineConfig),
    screeningRules: Object.assign({ enabled: true, minYears: 0, requiredKeywords: ['java'], education: '', passToAi: false, failArchive: true }, screeningRules)
  };
  const candidate = { id: 'c1', tenantId: 't', resumeParsed: resumeParsed || { skills: 'Python' } };
  const application = {
    id: '1',
    tenantId: 't',
    jobId: job.id,
    stage,
    archivedReason: 'screening failed',
    screeningResult: { passed: false, reasons: ['missing_java'] },
    taJob: job,
    taCandidate: candidate
  };
  application.update = async patch => Object.assign(application, patch);
  const logs = [];
  const empty = { findAll: async () => [] };
  const fastify = Fastify();
  fastify.decorate('config', { ORIGIN: '' });
  fastify.decorate('ta', {
    models: {
      taApplication: { findOne: async ({ where }) => (where.id === application.id && where.tenantId === application.tenantId ? application : null) },
      taNote: empty,
      taStageLog: {
        create: async row => {
          logs.push(row);
          return row;
        },
        findAll: async () => logs
      },
      taInvite: empty,
      taInterview: empty
    },
    services: {}
  });
  await fastify.register(taService, { name: 'ta' });
  return { ta: fastify.ta.services.ta, application, logs };
};

test('restoring to applied re-runs current screening and archives again when it still fails', async () => {
  const { ta, application, logs } = await setup();
  const detail = await ta.advanceApplication({ tenantId: 't', id: '1', stage: 'applied', actor: 'hr' });
  assert.equal(application.stage, 'archived');
  assert.equal(application.archivedReason, 'screening failed');
  assert.equal(application.screeningResult.passed, false);
  assert.equal(detail.application.stage, 'archived');
  assert.deepEqual(
    logs.map(item => [item.fromStage, item.toStage, item.note]),
    [
      ['archived', 'applied', 'restored'],
      ['applied', 'archived', 'screening failed']
    ]
  );
});

test('restoring to applied keeps the candidate when current screening passes', async () => {
  const { ta, application } = await setup({ resumeParsed: { skills: 'Java' } });
  await ta.advanceApplication({ tenantId: 't', id: '1', stage: 'applied', actor: 'hr' });
  assert.equal(application.stage, 'applied');
  assert.equal(application.archivedReason, '');
  assert.equal(application.screeningResult.passed, true);
});

test('restoring to applied follows pass-to-AI when screening passes', async () => {
  const { ta, application } = await setup({
    resumeParsed: { skills: 'Java' },
    screeningRules: { passToAi: true, failArchive: true }
  });
  await ta.advanceApplication({ tenantId: 't', id: '1', stage: 'applied', actor: 'hr' });
  assert.equal(application.stage, 'ai_interview');
  assert.equal(application.screeningResult.passed, true);
});

test('restoring to applied stays applied when fail-archive is off', async () => {
  const { ta, application } = await setup({ screeningRules: { failArchive: false } });
  await ta.advanceApplication({ tenantId: 't', id: '1', stage: 'applied', actor: 'hr' });
  assert.equal(application.stage, 'applied');
  assert.equal(application.screeningResult.passed, false);
});

test('restoring to a later stage does not re-run screening', async () => {
  const { ta, application, logs } = await setup();
  await ta.advanceApplication({ tenantId: 't', id: '1', stage: 'interview', actor: 'hr' });
  assert.equal(application.stage, 'interview');
  assert.equal(application.screeningResult.passed, false);
  assert.deepEqual(
    logs.map(item => [item.fromStage, item.toStage]),
    [['archived', 'interview']]
  );
});
