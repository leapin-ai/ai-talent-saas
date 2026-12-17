const test = require('node:test');
const assert = require('node:assert/strict');
const { hasManagerIdentity, nextParticipatingManagerOptions, explicitParticipatingManager, positionManagerFromOptions } = require('../../libs/utils/position-manager');

test('姓名、邮箱、员工 id 任一即可视为参与经理', () => {
  assert.equal(hasManagerIdentity(null), false);
  assert.equal(hasManagerIdentity({}), false);
  assert.equal(hasManagerIdentity({ name: '  ' }), false);
  assert.equal(hasManagerIdentity({ email: 'a@example.com' }), true);
  assert.equal(hasManagerIdentity({ employeeId: 'e1' }), true);
  assert.equal(hasManagerIdentity({ name: '王敏' }), true);
});

test('写入时覆盖旧经理并标为已参与', () => {
  const next = nextParticipatingManagerOptions(
    { managerName: '旧经理', managerEmail: 'old@example.com', managerEmployeeId: 'old', keep: 1 },
    { name: '王敏', email: '', employeeId: 'e9' }
  );
  assert.deepEqual(positionManagerFromOptions(next), {
    name: '王敏',
    email: '',
    employeeId: 'e9',
    participated: true
  });
  assert.equal(next.keep, 1);
});

test('已参与经理优先于组织负责人，缺姓名时用员工档案', () => {
  assert.equal(explicitParticipatingManager({ managerName: '王敏' }), null);
  const shown = explicitParticipatingManager({ managerParticipated: true, managerEmployeeId: 'e9', managerEmail: '' }, [{ id: 'e9', name: '王敏', email: 'wang@example.com' }]);
  assert.deepEqual(shown, { name: '王敏', employeeId: 'e9', status: 'done' });
});

test('只有邮箱时用邮箱作为展示名', () => {
  assert.deepEqual(explicitParticipatingManager({ managerParticipated: true, managerEmail: 'wang@example.com' }), {
    name: 'wang@example.com',
    employeeId: null,
    status: 'done'
  });
});
