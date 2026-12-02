/**
 * 员工所属部门：优先岗位上的部门（position.tenantOrgId），其次员工 tenantOrgIds。
 * 组织选人必须按雇员部门归属，不能把 userId 当成 employeeId。
 */

/** 无法归属到本租户组织树时的虚拟部门（与邀请页 ungrouped 一致） */
const UNGROUPED_ORG_ID = '__ungrouped__';

const getEmployeeOrgIds = employee => {
  if (!employee || !Array.isArray(employee.tenantOrgIds)) {
    return [];
  }
  return [
    ...new Set(
      employee.tenantOrgIds
        .filter(id => id != null && id !== '')
        .map(id => (typeof id === 'object' ? String(id.id || id.value || '') : String(id)))
        .filter(Boolean)
    )
  ];
};

/** 与 employee 服务既有规则一致：岗位引用为对象时取 id，仅接受数字 id */
const resolvePositionId = value => {
  if (value == null || value === '') {
    return null;
  }
  const id = typeof value === 'object' ? value.id : value;
  if (id == null || id === '') {
    return null;
  }
  const str = String(id);
  return /^\d+$/.test(str) ? str : null;
};

const buildPositionOrgMap = (positions = []) => {
  const map = new Map();
  positions.forEach(position => {
    if (!position || position.id == null || position.tenantOrgId == null || position.tenantOrgId === '') {
      return;
    }
    map.set(String(position.id), String(position.tenantOrgId));
  });
  return map;
};

const resolveDepartmentOrgId = (employee, positionOrgMap = new Map()) => {
  const positionRef = employee && employee.options ? employee.options.position : undefined;
  const posId = resolvePositionId(positionRef);
  if (posId && positionOrgMap.has(String(posId))) {
    return positionOrgMap.get(String(posId));
  }
  const employeeOrgIds = getEmployeeOrgIds(employee);
  return employeeOrgIds[0] || null;
};

/** 本租户组织树中，选定节点及其全部子部门 */
const collectOrgSubtreeIds = (orgs = [], rootId) => {
  const ids = new Set();
  if (rootId == null || rootId === '') {
    return ids;
  }
  const root = String(rootId);
  ids.add(root);
  const children = new Map();
  orgs.forEach(org => {
    if (org == null || org.id == null) {
      return;
    }
    const parent = org.parentId == null || org.parentId === '' ? null : String(org.parentId);
    if (!children.has(parent)) {
      children.set(parent, []);
    }
    children.get(parent).push(String(org.id));
  });
  const stack = [root];
  while (stack.length) {
    const current = stack.pop();
    (children.get(current) || []).forEach(child => {
      if (!ids.has(child)) {
        ids.add(child);
        stack.push(child);
      }
    });
  }
  return ids;
};

const employeeBelongsToOrgTree = (employee, positionOrgMap, orgIdSet) => {
  const orgId = resolveDepartmentOrgId(employee, positionOrgMap);
  return !!(orgId && orgIdSet && orgIdSet.has(String(orgId)));
};

/** 仅当解析出的部门属于本租户组织树时保留；否则视为真正无部门（未分配） */
const assignEmployeeOrgId = (employee, { orgs = [], positionOrgMap = new Map() } = {}) => {
  const resolved = resolveDepartmentOrgId(employee, positionOrgMap);
  if (!resolved) {
    return null;
  }
  const orgIds = new Set(orgs.map(org => String(org.id)));
  return orgIds.has(String(resolved)) ? String(resolved) : null;
};

module.exports = {
  UNGROUPED_ORG_ID,
  getEmployeeOrgIds,
  resolvePositionId,
  buildPositionOrgMap,
  resolveDepartmentOrgId,
  collectOrgSubtreeIds,
  employeeBelongsToOrgTree,
  assignEmployeeOrgId
};
