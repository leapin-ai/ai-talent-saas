/** Tenant 管理端前端路由（相对 TenantAdmin baseUrl）— 各大模块子页挂在模块前缀下 */

export const TENANT_ROUTE = {
  strategy: {
    workforce: '/strategy/workforce',
    position: '/strategy/position',
    positionCreate: '/strategy/position/create',
    positionDetail: id => `/strategy/position/${id}`,
    positionEdit: id => `/strategy/position/${id}/edit`,
    positionInviteRecords: id => `/strategy/position/${id}/invite-records`,
    employee: '/strategy/employee',
    employeeDetail: id => `/strategy/employee/${id}`
  },
  management: {
    market: '/management/market',
    marketPosition: '/management/market/position',
    marketPositionDetail: id => `/management/market/position/${id}`,
    marketEmployee: '/management/market/employee',
    marketEmployeeDetail: id => `/management/market/employee/${id}`,
    talentReview: '/management/talent-review',
    talentReviewProjects: '/management/talent-review/projects',
    talentReviewParticipants: '/management/talent-review/participants',
    talentReviewModels: '/management/talent-review/models'
  },
  development: {
    ext: (appName, menuKey) => `/development/ext/${appName}/${menuKey}`
  },
  general: {
    profile: '/profile',
    apps: '/apps',
    setting: '/setting'
  }
};

/** 拼到 navigate：baseUrl + 路由 path */
export const tenantHref = (baseUrl, path) => {
  const prefix = String(baseUrl || '').replace(/\/$/, '');
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${prefix}${suffix}`;
};
