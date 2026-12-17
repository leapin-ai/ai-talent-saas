const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeReconcileScheduler } = require('../../libs/utils/employee-reconcile-scheduler');

test('debounce merges events per tenant', async () => {
  let runs = 0;
  const seen = [];
  const scheduler = createEmployeeReconcileScheduler({
    debounceMs: 50,
    reconcile: async tenantId => {
      runs += 1;
      seen.push(tenantId);
      await new Promise(r => setTimeout(r, 10));
    }
  });
  scheduler.schedule('t1');
  scheduler.schedule('t1');
  scheduler.schedule('t1');
  await new Promise(r => setTimeout(r, 120));
  assert.equal(runs, 1);
  assert.deepEqual(seen, ['t1']);
});
