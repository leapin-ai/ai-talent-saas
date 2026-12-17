const test = require('node:test');
const assert = require('node:assert/strict');
const { resolvePositionListSort, buildPositionListOrder } = require('../../libs/utils/position-list-sort');

test('position list sort ignores unknown columns and falls back to default', () => {
  assert.equal(resolvePositionListSort([{ name: 'name', sort: 'ASC' }]), null);
  assert.equal(buildPositionListOrder(null).kind, 'default');
  assert.equal(buildPositionListOrder([]).kind, 'default');
});

test('position list sort uses the first supported column and defaults to DESC', () => {
  assert.deepEqual(resolvePositionListSort([{ name: 'timeReleased', sort: 'ASC' }]), {
    field: 'timeReleased',
    direction: 'ASC'
  });
  assert.deepEqual(resolvePositionListSort({ name: 'updatedAt', sort: 'DESC' }), {
    field: 'updatedAt',
    direction: 'DESC'
  });
  assert.equal(resolvePositionListSort([{ name: 'changeMagnitude', sort: 'sideways' }]).direction, 'DESC');
});

test('updatedAt sort is a column order with id tie-break', () => {
  const built = buildPositionListOrder([{ name: 'updatedAt', sort: 'ASC' }]);
  assert.deepEqual(built.order, [
    ['updatedAt', 'ASC'],
    ['id', 'DESC']
  ]);
});

test('AI impact and time saved sort completed values and keep empty last', () => {
  const impact = buildPositionListOrder([{ name: 'changeMagnitude', sort: 'DESC' }]);
  assert.match(impact.expression, /assessment_status = 'completed'/);
  assert.match(impact.expression, /change_magnitude = 'high' THEN 3/);
  assert.match(impact.expression, /DESC NULLS LAST$/);

  const time = buildPositionListOrder([{ name: 'timeReleased', sort: 'ASC' }]);
  assert.match(time.expression, /outlook->>'aiEfficiencyGain'/);
  assert.match(time.expression, /verdict->>'aiEfficiencyGain'/);
  assert.match(time.expression, /ASC NULLS LAST$/);
});
