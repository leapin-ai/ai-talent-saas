import { buildEmployeeOrgTreeList } from './buildEmployeeOrgTreeList';

/** TenantUserSelect 选中值 → 雇员 id */
export const employeeIdFromSelectValue = value => {
  if (value == null || value === '') {
    return undefined;
  }
  if (typeof value === 'object') {
    const id = value.id ?? value.value;
    return id == null || id === '' ? undefined : id;
  }
  return value;
};

/** 雇员 id → TenantUserSelect 选中值 */
export const selectValueFromEmployeeId = (id, employees = []) => {
  if (id == null || id === '') {
    return undefined;
  }
  const emp = (employees || []).find(item => String(item.id) === String(id));
  return { id: emp?.id ?? id, name: emp?.name || String(id) };
};

/** 用已加载的 orgSource 生成组织树 API（雇员人数，含未分配） */
export const createEmployeeOrgApi = ({ orgs, employees, ungroupedLabel }) => ({
  loader: async () => buildEmployeeOrgTreeList(orgs || [], employees || [], { ungroupedLabel })
});
