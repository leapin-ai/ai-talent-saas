'use strict';

/**
 * 组织业务负责人 → 员工列表（岗位优先，否则 leaderUserId → 员工）。
 */

const resolvePositionIdFromEmployee = employee => {
  const raw = employee && employee.options ? employee.options.position : null;
  if (raw == null || raw === '') {
    return null;
  }
  const id = typeof raw === 'object' ? raw.id : raw;
  if (id == null || id === '') {
    return null;
  }
  const str = String(id);
  return /^\d+$/.test(str) ? str : str;
};

/**
 * @param {object} org
 * @param {{ employeesByPositionId: Map<string, object[]>, employeesByTenantUserId: Map<string, object[]> }} ctx
 * @returns {{ employees: object[], status: 'none'|'single'|'multiple'|'user_fallback', leaderPositionId: string|null }}
 */
const resolveOrgLeaderEmployees = (org, ctx = {}) => {
  const employeesByPositionId = ctx.employeesByPositionId || new Map();
  const employeesByTenantUserId = ctx.employeesByTenantUserId || new Map();
  const leaderPositionId =
    org && org.options && org.options.leaderPositionId != null && org.options.leaderPositionId !== ''
      ? String(org.options.leaderPositionId)
      : org && org.leaderPositionId != null && org.leaderPositionId !== ''
        ? String(org.leaderPositionId)
        : null;

  if (leaderPositionId) {
    const list = (employeesByPositionId.get(leaderPositionId) || []).slice();
    if (list.length === 0) {
      return { employees: [], status: 'none', leaderPositionId };
    }
    if (list.length === 1) {
      return { employees: list, status: 'single', leaderPositionId };
    }
    return { employees: list, status: 'multiple', leaderPositionId };
  }

  const leaderUserId = org && org.leaderUserId != null && org.leaderUserId !== '' ? String(org.leaderUserId) : null;
  if (!leaderUserId) {
    return { employees: [], status: 'none', leaderPositionId: null };
  }
  const list = (employeesByTenantUserId.get(leaderUserId) || []).slice();
  if (list.length === 0) {
    return { employees: [], status: 'none', leaderPositionId: null };
  }
  return {
    employees: list,
    status: list.length === 1 ? 'user_fallback' : 'multiple',
    leaderPositionId: null
  };
};

/**
 * 从部门沿 parent 上卷，返回第一个可用负责人员工（跳过 skipEmployeeId）。
 */
const climbOrgLeaderEmployees = ({ orgId, orgById, ctx, skipEmployeeId }) => {
  const seen = new Set();
  let current = orgId ? orgById.get(String(orgId)) : null;
  while (current && !seen.has(String(current.id))) {
    seen.add(String(current.id));
    const resolved = resolveOrgLeaderEmployees(current, ctx);
    const candidates = resolved.employees.filter(emp => String(emp.id) !== String(skipEmployeeId || ''));
    if (resolved.status === 'multiple' || candidates.length > 1) {
      return {
        employee: null,
        status: 'multiple',
        leaderPositionId: resolved.leaderPositionId,
        candidates,
        orgId: String(current.id)
      };
    }
    if (candidates.length === 1) {
      return {
        employee: candidates[0],
        status: resolved.status,
        leaderPositionId: resolved.leaderPositionId,
        orgId: String(current.id)
      };
    }
    const parentId = current.parentId != null && current.parentId !== '' ? String(current.parentId) : null;
    current = parentId ? orgById.get(parentId) : null;
  }
  return { employee: null, status: 'none', leaderPositionId: null, candidates: [] };
};

const buildLeaderLookupMaps = (employees = []) => {
  const employeesByPositionId = new Map();
  const employeesByTenantUserId = new Map();
  employees.forEach(emp => {
    const posId = resolvePositionIdFromEmployee(emp);
    if (posId) {
      if (!employeesByPositionId.has(posId)) {
        employeesByPositionId.set(posId, []);
      }
      employeesByPositionId.get(posId).push(emp);
    }
    if (emp.tenantUserId != null && emp.tenantUserId !== '') {
      const uid = String(emp.tenantUserId);
      if (!employeesByTenantUserId.has(uid)) {
        employeesByTenantUserId.set(uid, []);
      }
      employeesByTenantUserId.get(uid).push(emp);
    }
  });
  return { employeesByPositionId, employeesByTenantUserId };
};

module.exports = {
  resolveOrgLeaderEmployees,
  climbOrgLeaderEmployees,
  buildLeaderLookupMaps,
  resolvePositionIdFromEmployee
};
