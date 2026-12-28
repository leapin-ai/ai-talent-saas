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
    /** 市场列表已迁到通用；别名指向 general */
    marketPosition: '/general/position',
    marketPositionDetail: id => `/general/position/${id}`,
    marketEmployee: '/general/employee',
    marketEmployeeDetail: id => `/general/employee/${id}`,
    talentReview: '/management/talent-review',
    talentReviewProjects: '/management/talent-review/projects',
    talentReviewParticipants: '/management/talent-review/participants',
    talentReviewModels: '/management/talent-review/models'
  },
  development: {
    ext: (appName, menuKey) => `/development/ext/${appName}/${menuKey}`
  },
  acquisition: {
    jobs: '/ta/jobs',
    jobCreate: '/ta/jobs/create',
    jobDetail: id => `/ta/jobs/${id}`,
    candidates: '/ta/candidates',
    candidateDetail: id => `/ta/candidates/${id}`,
    models: '/ai-interview/models',
    modelDetail: id => `/ai-interview/models/${id}`,
    hiringHealth: '/ta/insights/hiring-health',
    aiResults: '/ta/insights/ai-results'
  },
  general: {
    profile: '/profile',
    apps: '/apps',
    setting: '/setting',
    position: '/general/position',
    positionCreate: '/general/position/create',
    positionDetail: id => `/general/position/${id}`,
    positionEdit: id => `/general/position/${id}/edit`,
    positionInviteRecords: id => `/general/position/${id}/invite-records`,
    employee: '/general/employee',
    employeeDetail: id => `/general/employee/${id}`
  }
};

/** 拼到 navigate：baseUrl + 路由 path */
export const tenantHref = (baseUrl, path) => {
  const prefix = String(baseUrl || '').replace(/\/$/, '');
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${prefix}${suffix}`;
};
