const test = require('node:test');
const assert = require('node:assert/strict');
const { sortPeopleReadinessList } = require('../../libs/utils/people-readiness-list-sort');

test('people readiness list orders by progress status, then newer updates', () => {
  const sorted = sortPeopleReadinessList([
    { id: '1', lastAssessment: 'never', readinessSortAt: 300 },
    { id: '2', lastAssessment: 'assessed', readinessSortAt: 100 },
    { id: '3', lastAssessment: 'inProgress', readinessSortAt: 400 },
    { id: '4', lastAssessment: 'assessed', readinessSortAt: 200 }
  ]);
  assert.deepEqual(
    sorted.map(item => item.id),
    ['4', '2', '3', '1']
  );
});

test('people readiness column sort puts empty alignment and profile last', () => {
  const rows = [
    { id: '1', lastAssessment: 'never', readiness: 90, positionPublished: true, profileCompletionPercent: 80 },
    { id: '2', lastAssessment: 'assessed', readiness: 40, positionPublished: true, profileCompletionPercent: 20 },
    { id: '3', lastAssessment: 'assessed', readiness: 70, positionPublished: false, profileCompletionPercent: 50 },
    { id: '4', lastAssessment: 'outdated', readiness: 80, positionPublished: true, profileCompletionPercent: 10 }
  ];
  assert.deepEqual(
    sortPeopleReadinessList(rows, [{ name: 'readiness', sort: 'DESC' }]).map(item => item.id),
    ['4', '2', '3', '1']
  );
  assert.deepEqual(
    sortPeopleReadinessList(rows, [{ name: 'profileCompletion', sort: 'ASC' }]).map(item => item.id),
    ['4', '2', '3', '1']
  );
});

test('people readiness updated-at sort keeps empty times last', () => {
  const rows = [
    { id: '1', readinessSortAt: 0 },
    { id: '2', readinessSortAt: 100 },
    { id: '3', readinessSortAt: 300 },
    { id: '4', readinessUpdatedAt: new Date(200).toISOString() }
  ];
  assert.deepEqual(
    sortPeopleReadinessList(rows, [{ name: 'readinessUpdatedAt', sort: 'DESC' }]).map(item => item.id),
    ['3', '4', '2', '1']
  );
  assert.deepEqual(
    sortPeopleReadinessList(rows, [{ name: 'readinessUpdatedAt', sort: 'ASC' }]).map(item => item.id),
    ['2', '4', '3', '1']
  );
});

test('unknown people readiness sort keeps the default completed-first order', () => {
  const rows = [
    { id: '1', lastAssessment: 'never', readinessSortAt: 300 },
    { id: '2', lastAssessment: 'assessed', readinessSortAt: 100 }
  ];
  assert.deepEqual(
    sortPeopleReadinessList(rows, [{ name: 'name', sort: 'ASC' }]).map(item => item.id),
    ['2', '1']
  );
});

test('people readiness list keeps a newer submitted person behind an older ready person', () => {
  const sorted = sortPeopleReadinessList([
    { id: '1', lastAssessment: 'never', readinessSortAt: 900 },
    { id: '2', lastAssessment: 'inProgress', readinessSortAt: 100 },
    { id: '3', lastAssessment: 'assessed', positionPublished: false, readinessSortAt: 800 },
    { id: '4', lastAssessment: 'assessed', positionPublished: true, readinessSortAt: 50 },
    { id: '5', lastAssessment: 'outdated', readinessSortAt: 700 },
    { id: '6', lastAssessment: 'assessed', positionPublished: false, readinessSortAt: 200 }
  ]);
  assert.deepEqual(
    sorted.map(item => item.id),
    ['4', '3', '6', '5', '2', '1']
  );
});

test('people readiness list breaks equal update time by id desc', () => {
  const sorted = sortPeopleReadinessList([
    { id: '10', lastAssessment: 'never', readinessSortAt: 50 },
    { id: '12', lastAssessment: 'never', readinessSortAt: 50 }
  ]);
  assert.deepEqual(
    sorted.map(item => item.id),
    ['12', '10']
  );
});
