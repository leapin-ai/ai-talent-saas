/** 与邀请页 / 服务端 UNGROUPED 一致 */
export const UNGROUPED_ORG_ID = '__ungrouped__';

/**
 * 用 orgSource 雇员数据生成 TenantUserSelect 组织列表（userCount = 本节点及下级雇员数）。
 */
export const buildEmployeeOrgTreeList = (orgs = [], employees = [], { ungroupedLabel } = {}) => {
  const orgList = (orgs || []).map(org => ({
    id: String(org.id),
    name: org.name,
    parentId: org.parentId != null && org.parentId !== '' ? String(org.parentId) : null
  }));

  const children = new Map();
  orgList.forEach(org => {
    const parent = org.parentId;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(org.id);
  });

  const direct = new Map();
  let ungrouped = 0;
  (employees || []).forEach(emp => {
    if (!emp?.orgId) {
      ungrouped += 1;
      return;
    }
    const id = String(emp.orgId);
    direct.set(id, (direct.get(id) || 0) + 1);
  });

  const memo = new Map();
  const subtreeCount = id => {
    if (memo.has(id)) return memo.get(id);
    let total = direct.get(id) || 0;
    (children.get(id) || []).forEach(childId => {
      total += subtreeCount(childId);
    });
    memo.set(id, total);
    return total;
  };

  const list = orgList.map(org => ({
    id: org.id,
    name: org.name,
    parentId: org.parentId,
    userCount: subtreeCount(org.id)
  }));

  list.push({
    id: UNGROUPED_ORG_ID,
    name: ungroupedLabel || UNGROUPED_ORG_ID,
    parentId: null,
    userCount: ungrouped
  });

  return list;
};
