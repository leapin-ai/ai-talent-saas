const toIdList = list =>
  (Array.isArray(list) ? list : [])
    .map(item => {
      if (item == null || item === '') {
        return '';
      }
      if (typeof item === 'object') {
        return item.id != null && item.id !== '' ? String(item.id) : '';
      }
      return String(item);
    })
    .filter(Boolean);

export const buildTenantSelfProfilePayload = (tenantUser, formData = {}) => {
  const synced = !!tenantUser?.synced;
  return {
    id: tenantUser.id,
    name: tenantUser.name,
    email: tenantUser.email,
    phone: tenantUser.phone,
    avatar: formData.avatar || null,
    description: synced ? tenantUser.description || '' : formData.description || '',
    roles: toIdList(tenantUser.roles?.length ? tenantUser.roles : tenantUser.roleDetails),
    tenantOrgIds: toIdList(tenantUser.tenantOrgIds?.length ? tenantUser.tenantOrgIds : tenantUser.tenantOrgs)
  };
};
