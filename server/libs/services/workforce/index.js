const fp = require('fastify-plugin');
const createOverview = require('./overview');
const createTasks = require('./tasks');
const createPersonReadiness = require('./personReadiness');
const createEvidence = require('./evidence');
const createProfile = require('./profile');
const createIssues = require('./issues');
const createInject = require('./inject');

module.exports = fp(async (fastify, options) => {
  const { models, services } = fastify[options.name];
  const { Op } = fastify.sequelize.Sequelize;
  const ctx = { models, services, Op, fastify };

  const overview = createOverview(ctx);
  const tasks = createTasks(ctx);
  const personReadiness = createPersonReadiness(ctx);
  const evidence = createEvidence(ctx);
  const profile = createProfile(ctx);
  const issues = createIssues(ctx);
  const inject = createInject({
    models,
    services,
    replaceTasks: tasks.replaceTasks,
    listTasks: tasks.listTasks,
    listStrategies: tasks.listStrategies,
    markAnalysisCompleted: tasks.markAnalysisCompleted
  });

  Object.assign(services, {
    workforce: {
      ...overview,
      ...tasks,
      ...personReadiness,
      ...evidence,
      ...profile,
      ...issues,
      ...inject
    }
  });
});
