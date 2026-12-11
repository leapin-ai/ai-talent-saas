/**
 * 员工 Excel 导入：部门/岗位名称解析（与系统组织树、岗位表对齐）
 */

const PATH_JOIN = ' / ';

/** 统一匹配键：去空白、小写、路径分隔符归一 */
const normalizeMatchKey = value =>
  String(value == null ? '' : value)
    .replace(/[\u3000\u00a0]/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\s*[/＞>｜|]\s*/g, '/')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ');

const pathVariants = pathKey => {
  if (!pathKey) {
    return [];
  }
  const withSlash = pathKey.includes('/') ? pathKey : null;
  const withSpaces = withSlash ? withSpacesPath(withSlash) : null;
  return [...new Set([pathKey, withSlash, withSpaces].filter(Boolean))];
};

const withSpacesPath = slashPath =>
  slashPath
    .split('/')
    .map(part => part.trim())
    .filter(Boolean)
    .join(PATH_JOIN)
    .toLowerCase();

const pushMap = (map, key, item) => {
  if (!key) {
    return;
  }
  if (!map.has(key)) {
    map.set(key, []);
  }
  const list = map.get(key);
  if (!list.some(existing => String(existing.id) === String(item.id))) {
    list.push(item);
  }
};

/**
 * @param {Array<{id:*, name?:string, parentId?:*, status?:string}>} orgs
 * @returns {Map<string, Array<{id:string,name:string,status?:string}>>}
 */
const buildOrgNameMap = (orgs = []) => {
  const byId = new Map();
  orgs.forEach(org => {
    if (org == null || org.id == null) {
      return;
    }
    byId.set(String(org.id), {
      id: String(org.id),
      name: String(org.name || '').trim(),
      parentId: org.parentId == null || org.parentId === '' ? null : String(org.parentId),
      status: org.status
    });
  });

  const map = new Map();
  byId.forEach(org => {
    if (!org.name) {
      return;
    }
    const item = { id: org.id, name: org.name, status: org.status };
    pushMap(map, normalizeMatchKey(org.name), item);

    const parts = [];
    let currentId = org.id;
    const seen = new Set();
    while (currentId && !seen.has(currentId)) {
      seen.add(currentId);
      const node = byId.get(currentId);
      if (!node || !node.name) {
        break;
      }
      parts.unshift(node.name);
      currentId = node.parentId;
    }
    if (parts.length > 1) {
      const slashPath = normalizeMatchKey(parts.join('/'));
      pathVariants(slashPath).forEach(key => pushMap(map, key, item));
    }
  });
  return map;
};

/**
 * @param {Array<{id:*, name?:string, tenantOrgId?:*, status?:string}>} positions
 */
const buildPositionNameMap = (positions = []) => {
  const map = new Map();
  positions.forEach(position => {
    const name = String(position.name || '').trim();
    if (!name || position.id == null) {
      return;
    }
    const item = {
      id: String(position.id),
      name,
      tenantOrgId: position.tenantOrgId != null && position.tenantOrgId !== '' ? String(position.tenantOrgId) : null,
      status: position.status
    };
    pushMap(map, normalizeMatchKey(name), item);
  });
  return map;
};

/** 同名多条时优先 open/启用，仍多条则视为歧义 */
const pickUnique = (matches = []) => {
  if (!matches.length) {
    return null;
  }
  if (matches.length === 1) {
    return matches[0];
  }
  const open = matches.filter(item => {
    const status = String(item.status || '').toLowerCase();
    return !status || status === 'open' || status === 'active' || status === 'enabled';
  });
  if (open.length === 1) {
    return open[0];
  }
  return null;
};

/**
 * @param {{department?:string, position?:string}} row
 * @param {{orgNameMap:Map, positionNameMap:Map}} maps
 */
const resolveImportRefs = (row, { orgNameMap, positionNameMap }) => {
  let tenantOrgIds = [];
  let positionId = null;
  let departmentMatched = false;
  let positionMatched = false;
  const warnings = [];

  const departmentRaw = row.department != null ? String(row.department).trim() : '';
  const positionRaw = row.position != null ? String(row.position).trim() : '';

  if (departmentRaw) {
    const key = normalizeMatchKey(departmentRaw);
    const matches = orgNameMap.get(key) || [];
    const picked = pickUnique(matches);
    if (picked) {
      tenantOrgIds = [picked.id];
      departmentMatched = true;
    } else if (matches.length > 1) {
      warnings.push('部门名称存在多个同名匹配，已留空');
    } else {
      warnings.push('部门名称未匹配到系统组织，已留空');
    }
  }

  if (positionRaw) {
    let matches = positionNameMap.get(normalizeMatchKey(positionRaw)) || [];
    if (tenantOrgIds[0]) {
      const inOrg = matches.filter(item => item.tenantOrgId === tenantOrgIds[0]);
      if (inOrg.length) {
        matches = inOrg;
      }
    }
    const picked = pickUnique(matches);
    if (picked) {
      positionId = picked.id;
      positionMatched = true;
      if (!tenantOrgIds.length && picked.tenantOrgId) {
        tenantOrgIds = [picked.tenantOrgId];
        departmentMatched = true;
      }
    } else if (matches.length > 1) {
      warnings.push('岗位名称存在多个同名匹配，已留空');
    } else {
      warnings.push('岗位名称未匹配到系统岗位，已留空');
    }
  }

  return { tenantOrgIds, positionId, departmentMatched, positionMatched, warnings, errors: [] };
};

module.exports = {
  PATH_JOIN,
  normalizeMatchKey,
  buildOrgNameMap,
  buildPositionNameMap,
  pickUnique,
  resolveImportRefs
};
