const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveOrgLeaderEmployees,
  climbOrgLeaderEmployees,
  buildLeaderLookupMaps
} = require('../../libs/utils/resolve-org-leader-employees');

const employees = [
  { id: 'e1', name: 'A', tenantUserId: 'u1', options: { position: '11' } },
  { id: 'e2', name: 'B', tenantUserId: 'u2', options: { position: '11' } },
  { id: 'e3', name: 'C', tenantUserId: 'u3', options: { position: '12' } }
];
const lookup = buildLeaderLookupMaps(employees);

test('position leader single', () => {
  const r = resolveOrgLeaderEmployees({ options: { leaderPositionId: '12' } }, lookup);
  assert.equal(r.status, 'single');
  assert.deepEqual(
    r.employees.map(e => e.id),
    ['e3']
  );
});

test('position leader multiple', () => {
  const r = resolveOrgLeaderEmployees({ options: { leaderPositionId: '11' } }, lookup);
  assert.equal(r.status, 'multiple');
  assert.equal(r.employees.length, 2);
});

test('user fallback', () => {
  const r = resolveOrgLeaderEmployees({ leaderUserId: 'u3', options: {} }, lookup);
  assert.equal(r.status, 'user_fallback');
  assert.equal(r.employees[0].id, 'e3');
});

test('climb skips self and stops on multiple', () => {
  const orgById = new Map([
    [
      'org1',
      {
        id: 'org1',
        parentId: 'org0',
        options: { leaderPositionId: '11' },
        leaderUserId: null
      }
    ],
    ['org0', { id: 'org0', parentId: null, options: { leaderPositionId: '12' }, leaderUserId: null }]
  ]);
  const multi = climbOrgLeaderEmployees({
    orgId: 'org1',
    orgById,
    ctx: lookup,
    skipEmployeeId: 'e1'
  });
  assert.equal(multi.status, 'multiple');
  assert.equal(multi.employee, null);

  const single = climbOrgLeaderEmployees({
    orgId: 'org0',
    orgById,
    ctx: lookup,
    skipEmployeeId: 'e1'
  });
  assert.equal(single.employee.id, 'e3');
});
