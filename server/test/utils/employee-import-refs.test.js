const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeMatchKey,
  buildOrgNameMap,
  buildPositionNameMap,
  resolveImportRefs
} = require('../../libs/utils/employee-import-refs');

const orgs = [
  { id: '1', name: '总部', parentId: null, status: 'open' },
  { id: '2', name: '研发中心', parentId: '1', status: 'open' },
  { id: '3', name: '前端组', parentId: '2', status: 'open' },
  { id: '4', name: '前端组', parentId: '1', status: 'closed' },
  { id: '5', name: '销售部', parentId: '1', status: 'open' }
];

const positions = [
  { id: '101', name: '工程师', tenantOrgId: '3', status: 'open' },
  { id: '102', name: '工程师', tenantOrgId: '5', status: 'open' },
  { id: '103', name: '产品经理', tenantOrgId: '2', status: 'open' },
  { id: '104', name: '旧岗', tenantOrgId: '3', status: 'closed' },
  { id: '105', name: '旧岗', tenantOrgId: '3', status: 'open' }
];

test('normalizeMatchKey unifies path separators and spaces', () => {
  assert.equal(normalizeMatchKey('总部 / 研发中心'), '总部/研发中心');
  assert.equal(normalizeMatchKey('总部/研发中心'), '总部/研发中心');
  assert.equal(normalizeMatchKey('总部＞研发中心'), '总部/研发中心');
});

test('org map matches leaf name and full path', () => {
  const map = buildOrgNameMap(orgs);
  assert.equal(resolveImportRefs({ department: '销售部' }, { orgNameMap: map, positionNameMap: new Map() }).tenantOrgIds[0], '5');
  assert.equal(
    resolveImportRefs({ department: '总部 / 研发中心 / 前端组' }, { orgNameMap: map, positionNameMap: new Map() }).tenantOrgIds[0],
    '3'
  );
  assert.equal(
    resolveImportRefs({ department: '总部/研发中心/前端组' }, { orgNameMap: map, positionNameMap: new Map() }).tenantOrgIds[0],
    '3'
  );
});

test('ambiguous leaf org name prefers single open status', () => {
  const map = buildOrgNameMap(orgs);
  const refs = resolveImportRefs({ department: '前端组' }, { orgNameMap: map, positionNameMap: new Map() });
  assert.equal(refs.tenantOrgIds[0], '3');
  assert.equal(refs.departmentMatched, true);
});

test('position scoped by department when both filled', () => {
  const orgNameMap = buildOrgNameMap(orgs);
  const positionNameMap = buildPositionNameMap(positions);
  const refs = resolveImportRefs(
    { department: '前端组', position: '工程师' },
    { orgNameMap, positionNameMap }
  );
  assert.equal(refs.positionId, '101');
  assert.equal(refs.tenantOrgIds[0], '3');
});

test('position alone fills department from position.tenantOrgId', () => {
  const orgNameMap = buildOrgNameMap(orgs);
  const positionNameMap = buildPositionNameMap(positions);
  const refs = resolveImportRefs({ position: '产品经理' }, { orgNameMap, positionNameMap });
  assert.equal(refs.positionId, '103');
  assert.equal(refs.tenantOrgIds[0], '2');
});

test('unmatched name yields warning and empty refs', () => {
  const orgNameMap = buildOrgNameMap(orgs);
  const positionNameMap = buildPositionNameMap(positions);
  const refs = resolveImportRefs(
    { department: '不存在的部门', position: '不存在的岗位' },
    { orgNameMap, positionNameMap }
  );
  assert.deepEqual(refs.tenantOrgIds, []);
  assert.equal(refs.positionId, null);
  assert.ok(refs.warnings.length >= 2);
});

test('ambiguous open positions stay empty with warning', () => {
  const orgNameMap = buildOrgNameMap(orgs);
  const positionNameMap = buildPositionNameMap(positions);
  const refs = resolveImportRefs({ position: '工程师' }, { orgNameMap, positionNameMap });
  assert.equal(refs.positionId, null);
  assert.ok(refs.warnings.some(item => item.includes('同名')));
});

test('duplicate position names prefer the single open one', () => {
  const orgNameMap = buildOrgNameMap(orgs);
  const positionNameMap = buildPositionNameMap(positions);
  const refs = resolveImportRefs({ department: '前端组', position: '旧岗' }, { orgNameMap, positionNameMap });
  assert.equal(refs.positionId, '105');
});
