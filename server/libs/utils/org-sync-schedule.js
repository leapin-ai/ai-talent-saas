const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const { DISPLAY_TZ } = require('./periodic-task');

dayjs.extend(utc);
dayjs.extend(timezone);

const INTERVAL_SCHEDULE = {
  daily: { every: 1, unit: 'day' },
  weekly: { every: 1, unit: 'week' },
  monthly: { every: 1, unit: 'month' },
  yearly: { every: 1, unit: 'year' }
};

const isManagedTenant = tenant => !!(tenant && tenant.options && tenant.options.managedBy && tenant.options.managedBy.hostTenantId);

const SCHEDULE_UNITS = ['day', 'week', 'month', 'year'];

const resolveRecordSchedule = config => {
  if (!config || config.syncInterval === 'off') {
    return null;
  }
  const stored = config.schedule;
  const every = stored && Number(stored.every);
  if (stored && Number.isInteger(every) && every > 0 && SCHEDULE_UNITS.includes(stored.unit)) {
    const schedule = { every, unit: stored.unit };
    if (typeof stored.sendAt === 'string' && /^\d{1,2}:\d{2}$/.test(stored.sendAt)) {
      schedule.sendAt = stored.sendAt;
    }
    const weekday = Number(stored.weekday);
    if (stored.unit === 'week' && Number.isInteger(weekday) && weekday >= 1 && weekday <= 7) {
      schedule.weekday = weekday;
    }
    if (stored.timezone) {
      schedule.timezone = stored.timezone;
    }
    return schedule;
  }
  return INTERVAL_SCHEDULE[config.syncInterval] || null;
};

const weekdayToDayjs = weekday => (weekday === 7 ? 0 : weekday);

const nextSyncAt = (schedule, lastSyncAt, now = new Date()) => {
  const spec = schedule && schedule.unit ? schedule : INTERVAL_SCHEDULE[schedule];
  if (!spec || !spec.unit) {
    return null;
  }
  if (!lastSyncAt) {
    return now;
  }
  const every = spec.every || 1;
  if (!spec.sendAt || !SCHEDULE_UNITS.includes(spec.unit)) {
    return dayjs(lastSyncAt).add(every, spec.unit).toDate();
  }
  const [hour, minute] = spec.sendAt.split(':').map(Number);
  const tz = spec.timezone || DISPLAY_TZ;
  const last = dayjs(lastSyncAt).tz(tz);
  const atSendTime = date => date.hour(hour).minute(minute).second(0).millisecond(0);
  // 按月、按年，以及没选星期的按周，没有固定日期，从上次同步当天顺延
  if (spec.unit !== 'day' && !(spec.unit === 'week' && spec.weekday)) {
    return atSendTime(last.add(every, spec.unit)).toDate();
  }
  // 先取上次同步之后最近的执行点，每 N 天/周再顺延 N-1 个周期
  let next = atSendTime(last);
  if (spec.unit === 'week') {
    next = next.add((weekdayToDayjs(spec.weekday) - next.day() + 7) % 7, 'day');
  }
  if (!next.isAfter(last)) {
    next = next.add(1, spec.unit);
  }
  next = next.add(every - 1, spec.unit);
  return next.toDate();
};

const listOrgSyncTargets = async (fastify, { now = new Date() } = {}) => {
  const orgSyncModel = fastify.tenant?.models?.orgSync;
  const tenantModel = fastify.tenant?.models?.tenant;
  const orgSyncService = fastify.tenant?.services?.orgSync;
  if (!orgSyncModel || !orgSyncService) {
    return [];
  }

  const records = await orgSyncModel.findAll();
  if (!records.length) {
    return [];
  }

  const tenantIds = [...new Set(records.map(record => String(record.tenantId)).filter(Boolean))];
  const tenants = tenantModel
    ? await tenantModel.findAll({
        where: { id: tenantIds },
        attributes: ['id', 'name', 'status', 'options']
      })
    : [];
  const tenantById = new Map(tenants.map(tenant => [String(tenant.id), tenant]));
  const targets = [];

  for (const record of records) {
    const schedule = resolveRecordSchedule(record.config);
    if (!schedule) {
      continue;
    }
    const tenantId = String(record.tenantId);
    const tenant = tenantById.get(tenantId);
    if (!tenant || tenant.status === 'closed' || isManagedTenant(tenant)) {
      continue;
    }

    let config;
    try {
      config = await orgSyncService.getConfig({ tenantId });
    } catch (e) {
      fastify.log.warn(`org sync schedule skip tenant=${tenantId}: ${e.message}`);
      continue;
    }
    if (!config.enabled || !config.targetId || !config.source) {
      continue;
    }

    const name = `组织同步 ${tenant.name || tenantId}`;
    const item = {
      targetType: 'tenant',
      targetId: tenantId,
      name,
      input: {
        tenantId,
        syncSource: config.source,
        config,
        name
      },
      schedule: Object.assign({ timezone: DISPLAY_TZ }, schedule),
      maxRetries: 0
    };

    const dueAt = nextSyncAt(schedule, record.lastSyncAt, now);
    if (record.status === 'running') {
      item.runAt = dueAt && dueAt.getTime() > now.getTime() ? dueAt : dayjs(now).add(1, 'hour').toDate();
    } else if (dueAt && dueAt.getTime() > now.getTime()) {
      item.runAt = dueAt;
    }
    targets.push(item);
  }

  return targets;
};

const refreshOrgSyncSchedule = async (fastify, tenantId) => {
  if (typeof fastify.task?.services?.refreshSchedule !== 'function' || tenantId == null || tenantId === '') {
    return;
  }
  try {
    await fastify.task.services.refreshSchedule({
      type: 'sync-org',
      targetType: 'tenant',
      targetId: String(tenantId)
    });
  } catch (e) {
    fastify.log.warn(`refresh org sync schedule tenant=${tenantId}: ${e.message}`);
  }
};

const bindOrgSyncScheduleRefresh = fastify => {
  const orgSync = fastify.tenant?.services?.orgSync;
  if (!orgSync || orgSync.__scheduleRefreshBound) {
    return;
  }
  const wrap = methodName => {
    const original = orgSync[methodName];
    if (typeof original !== 'function') {
      return;
    }
    orgSync[methodName] = async args => {
      const result = await original(args);
      const tenantId = args && args.tenantId;
      if (methodName === 'saveConfig') {
        const { resumeScheduleSafe } = require('./periodic-task');
        await resumeScheduleSafe(fastify, { type: 'sync-org', targetType: 'tenant', targetId: tenantId });
      }
      await refreshOrgSyncSchedule(fastify, tenantId);
      return result;
    };
  };
  wrap('saveConfig');
  wrap('cancelConfig');
  wrap('triggerSync');
  orgSync.__scheduleRefreshBound = true;
};

module.exports = {
  INTERVAL_SCHEDULE,
  SCHEDULE_UNITS,
  isManagedTenant,
  resolveRecordSchedule,
  nextSyncAt,
  listOrgSyncTargets,
  refreshOrgSyncSchedule,
  bindOrgSyncScheduleRefresh
};
