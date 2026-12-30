const test = require('node:test');
const assert = require('node:assert/strict');
const Fastify = require('fastify');
const taService = require('../../libs/services/ta');

test('sync clears the stored score and rank once a report turns out unavailable', async () => {
  const applicationOf = data => {
    const record = Object.assign({ stage: 'interview', riskFlags: [] }, data);
    record.update = async patch => Object.assign(record, patch);
    return record;
  };
  const applications = [applicationOf({ id: '1', clientUserId: 'c1', aiScore: 0, aiRank: 2 }), applicationOf({ id: '2', clientUserId: 'c2', aiScore: null, aiRank: null })];
  const fastify = Fastify();
  fastify.decorate('ta', {
    models: {
      taJob: { findAll: async () => [{ id: 'j', tenantId: 't', projectId: 'p', pipelineConfig: {} }] },
      taApplication: {
        findOne: async ({ where }) => applications.find(item => item.clientUserId === where.clientUserId) || null,
        findAll: async () => applications.filter(item => item.aiScore != null).sort((left, right) => right.aiScore - left.aiScore)
      }
    },
    services: {
      aiInterview: {
        listInvites: async () => ({ pageData: [] }),
        getInterviewList: async () => ({
          pageData: [
            { id: 'c1', status: 'ended', options: { reportScore: 0 }, report: { status: 'failed', total_score: 0 } },
            { id: 'c2', status: 'ended', report: { status: 'success', total_score: 76 } }
          ]
        })
      }
    }
  });
  await fastify.register(taService, { name: 'ta' });
  await fastify.ta.services.ta.syncAllInterviews();
  assert.deepEqual(
    applications.map(item => [item.interviewStatus, item.aiScore, item.aiRank]),
    [
      ['report_failed', null, null],
      ['ended', 76, 1]
    ]
  );
});
