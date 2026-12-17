const test = require('node:test');
const assert = require('node:assert/strict');
const { getEmployeeOrgIds, resolvePositionId, buildPositionOrgMap, resolveDepartmentOrgId, collectOrgSubtreeIds, employeeBelongsToOrgTree, assignEmployeeOrgId } = require('../../libs/utils/employee-department');

const positions = [
  { id: 11, tenantOrgId: 'org-sales' },
  { id: '12', tenantOrgId: 'org-hr' }
];
const positionOrgMap = buildPositionOrgMap(positions);
const orgs = [
  { id: 'org-root', parentId: null, tenantId: 'tenant-a' },
  { id: 'org-sales', parentId: 'org-root', tenantId: 'tenant-a' },
  { id: 'org-hr', parentId: 'org-root', tenantId: 'tenant-a' },
  { id: 'org-sales-east', parentId: 'org-sales', tenantId: 'tenant-a' }
];

test('department prefers position.tenantOrgId over tenantOrgIds', () => {
  const employee = { id: 'emp-1', options: { position: 11 }, tenantOrgIds: ['org-hr'] };
  assert.equal(resolveDepartmentOrgId(employee, positionOrgMap), 'org-sales');
});

test('department falls back to tenantOrgIds when position has no org', () => {
  const employee = { id: 'emp-2', options: { position: { id: 99 } }, tenantOrgIds: ['org-hr'] };
  assert.equal(resolveDepartmentOrgId(employee, positionOrgMap), 'org-hr');
});

test('normalizes object tenantOrgIds and does not treat tenantUserId as org', () => {
  const employee = { id: 'emp-3', tenantUserId: 'user-9', tenantOrgIds: [{ id: 'org-sales' }] };
  assert.deepEqual(getEmployeeOrgIds(employee), ['org-sales']);
  assert.equal(resolveDepartmentOrgId(employee, positionOrgMap), 'org-sales');
});

test('true unassigned: no position org and no tenantOrgIds', () => {
  const employee = { id: 'emp-4', tenantUserId: 'user-1', options: {}, tenantOrgIds: [] };
  assert.equal(resolveDepartmentOrgId(employee, positionOrgMap), null);
  assert.equal(assignEmployeeOrgId(employee, { orgs, positionOrgMap }), null);
});

test('unknown org id is not kept as a department (would otherwise show as unassigned in the tree)', () => {
  const employee = { id: 'emp-5', tenantOrgIds: ['org-other-tenant'] };
  assert.equal(resolveDepartmentOrgId(employee, positionOrgMap), 'org-other-tenant');
  assert.equal(assignEmployeeOrgId(employee, { orgs, positionOrgMap }), null);
});

test('position department is kept when it exists on this tenant tree even if tenantOrgIds is empty', () => {
  const employee = { id: 'emp-6', options: { position: { id: 11 } }, tenantOrgIds: [] };
  assert.equal(assignEmployeeOrgId(employee, { orgs, positionOrgMap }), 'org-sales');
});

test('subtree of sales includes east and itself, not hr', () => {
  const subtree = collectOrgSubtreeIds(orgs, 'org-sales');
  assert.deepEqual([...subtree].sort(), ['org-sales', 'org-sales-east']);
  const inSales = { id: 'e1', options: { position: 11 }, tenantOrgIds: [] };
  const inEast = { id: 'e2', tenantOrgIds: ['org-sales-east'] };
  const inHr = { id: 'e3', options: { position: 12 }, tenantOrgIds: [] };
  const otherTenantEmp = { id: 'e4', tenantOrgIds: ['org-other-tenant'] };
  assert.equal(employeeBelongsToOrgTree(inSales, positionOrgMap, subtree), true);
  assert.equal(employeeBelongsToOrgTree(inEast, positionOrgMap, subtree), true);
  assert.equal(employeeBelongsToOrgTree(inHr, positionOrgMap, subtree), false);
  assert.equal(employeeBelongsToOrgTree(otherTenantEmp, positionOrgMap, subtree), false);
});

test('resolvePositionId ignores non-numeric user-like ids', () => {
  assert.equal(resolvePositionId('user-abc'), null);
  assert.equal(resolvePositionId({ id: 11 }), '11');
});
