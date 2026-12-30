const DISPLAY_TZ = 'Asia/Shanghai';

const DEFAULT_MAX_FAILURES = 5;

const scheduleFromCron = cron => {
  const value = String(cron || '').trim();
  if (!value) {
    return null;
  }
  return { cron: value, timezone: DISPLAY_TZ };
};

const maxFailuresOf = fastify => {
  const value = Number(fastify.config?.PERIODIC_TASK_MAX_FAILURES);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_MAX_FAILURES;
};

const consecutiveFailedCount = async (fastify, task, limit) => {
  const { Op } = fastify.sequelize.Sequelize;
  const rows = await fastify.task.models.task.findAll({
    where: {
      type: task.type,
      targetType: task.targetType,
      targetId: String(task.targetId),
      status: { [Op.in]: ['success', 'failed'] }
    },
    attributes: ['status'],
    order: [
      ['completedAt', 'DESC'],
      ['id', 'DESC']
    ],
    limit
  });
  let count = 0;
  for (const row of rows) {
    if (row.status !== 'failed') {
      break;
    }
    count += 1;
  }
  return count;
};

const pauseIfFailedTooMany = async (fastify, task) => {
  const maxFailures = maxFailuresOf(fastify);
  const failed = await consecutiveFailedCount(fastify, task, maxFailures);
  if (failed < maxFailures) {
    return false;
  }
  if (typeof fastify.task?.services?.pauseSchedule !== 'function') {
    fastify.log.warn(`periodic task pause skipped: pauseSchedule unavailable type=${task.type} target=${task.targetId}`);
    return false;
  }
  await fastify.task.services.pauseSchedule({
    type: task.type,
    targetType: task.targetType,
    targetId: String(task.targetId)
  });
  fastify.log.warn(`periodic task paused after ${failed} consecutive failures type=${task.type} targetType=${task.targetType} targetId=${task.targetId}`);
  return true;
};

const resumeScheduleSafe = async (fastify, { type, targetType, targetId }) => {
  if (typeof fastify.task?.services?.resumeSchedule !== 'function' || targetId == null || targetId === '') {
    return;
  }
  try {
    await fastify.task.services.resumeSchedule({
      type,
      targetType,
      targetId: String(targetId)
    });
  } catch (e) {
    fastify.log.debug?.(`resumeSchedule ${type} ${targetId}: ${e.message}`);
  }
};

const resumeTenantInterviewSchedules = async (fastify, tenantId) => {
  await resumeScheduleSafe(fastify, { type: 'readiness-answer-sync', targetType: 'tenant', targetId: tenantId });
  const jobs = await fastify.project.models.taJob.findAll({
    where: { tenantId: String(tenantId), status: 'active' },
    attributes: ['id']
  });
  for (const job of jobs) {
    await resumeScheduleSafe(fastify, { type: 'ta-interview-sync', targetType: 'taJob', targetId: job.id });
    await resumeScheduleSafe(fastify, { type: 'ta-owner-digest', targetType: 'taJob', targetId: job.id });
  }
};

module.exports = {
  DISPLAY_TZ,
  DEFAULT_MAX_FAILURES,
  scheduleFromCron,
  maxFailuresOf,
  consecutiveFailedCount,
  pauseIfFailedTooMany,
  resumeScheduleSafe,
  resumeTenantInterviewSchedules
};
