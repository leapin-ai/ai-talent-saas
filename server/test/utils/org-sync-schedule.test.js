const test = require('node:test');
const assert = require('node:assert/strict');
const { INTERVAL_SCHEDULE, isManagedTenant, nextSyncAt, resolveRecordSchedule, listOrgSyncTargets } = require('../../libs/utils/org-sync-schedule');

test('nextSyncAt 未同步立即到期，已同步按间隔推迟', () => {
  const now = new Date('2026-12-30T04:00:00.000Z');
  assert.equal(nextSyncAt(null, now, now), null);
  assert.equal(nextSyncAt({ every: 1, unit: 'day' }, null, now).toISOString(), now.toISOString());
  assert.equal(nextSyncAt({ every: 1, unit: 'day' }, '2026-12-29T04:00:00.000Z', now).toISOString(), now.toISOString());
  assert.equal(nextSyncAt({ every: 1, unit: 'week' }, '2026-12-29T04:00:00.000Z', now).toISOString(), '2027-01-05T04:00:00.000Z');
  assert.equal(nextSyncAt({ every: 2, unit: 'day' }, '2026-12-29T04:00:00.000Z', now).toISOString(), '2026-12-31T04:00:00.000Z');
  assert.deepEqual(INTERVAL_SCHEDULE.monthly, { every: 1, unit: 'month' });
  assert.deepEqual(resolveRecordSchedule({ syncInterval: 'weekly' }), { every: 1, unit: 'week' });
  assert.deepEqual(resolveRecordSchedule({ syncInterval: 'daily', schedule: { every: 3, unit: 'day' } }), { every: 3, unit: 'day' });
  assert.equal(resolveRecordSchedule({ syncInterval: 'off' }), null);
});

test('nextSyncAt 有执行时间时对齐到该时刻', () => {
  const lastSyncAt = '2026-12-29T18:00:00.000Z'; // 上海 2026-12-30 02:00
  assert.equal(nextSyncAt({ every: 1, unit: 'day', sendAt: '02:00', timezone: 'Asia/Shanghai' }, lastSyncAt).toISOString(), '2026-12-30T18:00:00.000Z');
  const next = (schedule, last = lastSyncAt) => nextSyncAt(Object.assign({ sendAt: '02:00', timezone: 'Asia/Shanghai' }, schedule), last).toISOString();
  assert.equal(next({ every: 2, unit: 'day' }), '2026-12-31T18:00:00.000Z');
  // 当天执行时间之前刚同步过，当天仍执行（上海 12-30 01:00 → 12-30 02:00）
  assert.equal(next({ every: 1, unit: 'day' }, '2026-12-29T17:00:00.000Z'), '2026-12-29T18:00:00.000Z');
  // 2026-12-30 是周三，最近的周一是 2027-01-04
  assert.equal(next({ every: 1, unit: 'week', weekday: 1 }), '2027-01-03T18:00:00.000Z');
  assert.equal(next({ every: 2, unit: 'week', weekday: 1 }), '2027-01-10T18:00:00.000Z');
  assert.equal(next({ every: 1, unit: 'week', weekday: 7 }), '2027-01-02T18:00:00.000Z');
  // 周一执行完，下一次是下周一
  assert.equal(next({ every: 1, unit: 'week', weekday: 1 }, '2027-01-03T18:00:30.000Z'), '2027-01-10T18:00:00.000Z');
  // 没选星期、按月：从上次同步当天顺延
  assert.equal(next({ every: 1, unit: 'week' }), '2027-01-05T18:00:00.000Z');
  assert.equal(next({ every: 1, unit: 'month' }), '2027-01-29T18:00:00.000Z');
});

test('托管租户识别 managedBy.hostTenantId', () => {
  assert.equal(isManagedTenant({ options: { managedBy: { hostTenantId: 'h1' } } }), true);
  assert.equal(isManagedTenant({ options: {} }), false);
});

test('listOrgSyncTargets 只返回开启周期且非托管的租户，未到期带 runAt', async () => {
  const now = new Date('2026-12-30T04:00:00.000Z');
  const fastify = {
    log: { warn: () => {} },
    tenant: {
      models: {
        orgSync: {
          findAll: async () => [
            { tenantId: 't-daily', type: 'wecom', status: 'success', lastSyncAt: '2026-12-30T03:00:00.000Z', config: { syncInterval: 'daily', targetId: 'cfg' } },
            { tenantId: 't-off', type: 'wecom', status: 'success', lastSyncAt: null, config: { syncInterval: 'off', targetId: 'cfg' } },
            { tenantId: 't-managed', type: 'wecom', status: 'success', lastSyncAt: null, config: { syncInterval: 'daily', targetId: 'cfg' } },
            { tenantId: 't-due', type: 'dingtalk', status: 'failed', lastSyncAt: '2026-12-28T04:00:00.000Z', config: { syncInterval: 'daily', targetId: 'cfg' } },
            { tenantId: 't-custom', type: 'wecom', status: 'success', lastSyncAt: '2026-12-29T04:00:00.000Z', config: { syncInterval: 'daily', targetId: 'cfg', schedule: { every: 3, unit: 'day' } } }
          ]
        },
        tenant: {
          findAll: async () => [
            { id: 't-daily', name: '日报租户', status: 'open', options: {} },
            { id: 't-off', name: '关闭周期', status: 'open', options: {} },
            { id: 't-managed', name: '托管', status: 'open', options: { managedBy: { hostTenantId: 'host' } } },
            { id: 't-due', name: '到期租户', status: 'open', options: {} },
            { id: 't-custom', name: '每三天', status: 'open', options: {} }
          ]
        }
      },
      services: {
        orgSync: {
          getConfig: async ({ tenantId }) => ({
            enabled: true,
            source: tenantId === 't-due' ? 'dingtalk' : 'wecom',
            targetId: 'cfg',
            syncInterval: tenantId === 't-off' ? 'off' : 'daily',
            schedule: tenantId === 't-custom' ? { every: 3, unit: 'day' } : { every: 1, unit: 'day' },
            props: { agentid: '1' }
          })
        }
      }
    }
  };

  const targets = await listOrgSyncTargets(fastify, { now });
  assert.deepEqual(
    targets.map(item => item.targetId),
    ['t-daily', 't-due', 't-custom']
  );
  assert.equal(targets[0].runAt.toISOString(), '2026-12-31T03:00:00.000Z');
  assert.equal(targets[0].schedule.unit, 'day');
  assert.equal(targets[1].runAt, undefined);
  assert.equal(targets[1].input.syncSource, 'dingtalk');
  assert.equal(targets[2].schedule.every, 3);
  assert.equal(targets[2].runAt.toISOString(), '2027-01-01T04:00:00.000Z');
});
