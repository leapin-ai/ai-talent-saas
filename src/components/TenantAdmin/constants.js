const myArchiveCard = code => [`tenant-admin:general:home:${code}`, `tenant-admin:general:home:${code}:view`];

export const TENANT_ADMIN_PERMISSIONS = {
  home: ['tenant-admin:general:home', 'tenant-admin:general:home:view'],
  talentMarketplace: ['tenant-admin:management:talent-marketplace', 'tenant-admin:management:talent-marketplace:view'],
  /** 组织人才战略 · 总览（与岗位转型解耦） */
  workforceOverview: ['tenant-admin:strategy:workforce-overview', 'tenant-admin:strategy:workforce-overview:view'],
  positionManagement: ['tenant-admin:strategy:position-management', 'tenant-admin:strategy:position-management:view'],
  positionCreate: ['tenant-admin:strategy:position-management:create'],
  positionEdit: ['tenant-admin:strategy:position-management:edit'],
  positionPublish: ['tenant-admin:strategy:position-management:publish'],
  positionRemove: ['tenant-admin:strategy:position-management:remove'],
  positionAnalysis: ['tenant-admin:strategy:position-management:analyze'],
  /** 岗位列表与详情：发送评估邀请（员工/经理共用，可同时控制） */
  positionInvite: ['tenant-admin:strategy:position-management:invite'],
  /** 岗位详情：邀请记录查看与管理（链接/重发/取消/看结果） */
  positionInviteRecords: ['tenant-admin:strategy:position-management:invite-records'],
  /** 邀请记录：手动修改完成状态 */
  positionInviteStatus: ['tenant-admin:strategy:position-management:invite-status'],
  /** 岗位列表：多选分享岗位洞察报告 */
  positionShare: ['tenant-admin:strategy:position-management:share'],
  employeeProfile: ['tenant-admin:strategy:employee-profile', 'tenant-admin:strategy:employee-profile:view'],
  employeeCreate: ['tenant-admin:strategy:employee-profile:create'],
  employeeEdit: ['tenant-admin:strategy:employee-profile:edit'],
  employeeRemove: ['tenant-admin:strategy:employee-profile:remove'],
  employeeLinkUser: ['tenant-admin:strategy:employee-profile:link-user'],
  /** 人才列表：多选分享就绪度报告 */
  employeeShare: ['tenant-admin:strategy:employee-profile:share'],
  /** 人员就绪度 · 人才详情（与「我的档案」分离；不再按 Card/Tab 细拆） */
  talent: ['tenant-admin:strategy:employee-profile:talent', 'tenant-admin:strategy:employee-profile:talent:view'],
  /** 应用中心（通用入口） */
  appCenter: ['tenant-admin:general:app-center', 'tenant-admin:general:app-center:view'],
  /** 人才发展 · AI入职（侧栏模块与培训类应用菜单） */
  aiOnboarding: ['tenant-admin:development:ai-onboarding', 'tenant-admin:development:ai-onboarding:view'],
  talentReview: ['tenant-admin:management:talent-review', 'tenant-admin:management:talent-review:view'],
  talentReviewCreate: ['tenant-admin:management:talent-review:create'],
  talentReviewInvite: ['tenant-admin:management:talent-review:invite'],
  companySetting: ['setting:company-setting', 'setting:company-setting:view'],
  orgSetting: ['setting:org', 'setting:org:view'],
  userManagement: ['setting:user-manager', 'setting:user-manager:view'],
  homeSetting: ['setting:home-setting', 'setting:home-setting:view']
};

/** 「我的档案」各 Card/Tab 显示权限；传给 Home 页 TalentProfile，未传的 Card 默认展示 */
export const TALENT_PROFILE_CARD_PERMISSIONS = {
  header: myArchiveCard('header'),
  /** 控制个人信息卡右侧「档案数据与详情」（完成度环、说明与查看来源） */
  profileData: myArchiveCard('profile-data'),
  /** 控制整个「就绪度」Tab（总览 / 优先差距 / 未来任务） */
  readiness: myArchiveCard('readiness'),
  advantages: myArchiveCard('advantages'),
  duration: myArchiveCard('duration'),
  certificates: myArchiveCard('certificates'),
  promotionHistory: myArchiveCard('promotion-history'),
  skillMetrics: myArchiveCard('skill-metrics'),
  targetPosition: myArchiveCard('target-position'),
  mobilityPreference: myArchiveCard('mobility-preference'),
  hobbies: myArchiveCard('hobbies'),
  performanceReview: myArchiveCard('performance-review'),
  /** 控制整个「成长计划」Tab */
  careerPlan: myArchiveCard('career-plan'),
  /** 控制整个「岗位匹配」Tab */
  aiRecommend: myArchiveCard('ai-recommend')
};

export const DEFAULT_HOME_PATH = '/profile';

export const normalizeHomePath = value => {
  let path = value == null || value === '' ? DEFAULT_HOME_PATH : String(value).trim();
  if (!path.startsWith('/')) {
    path = `/${path}`;
  }
  if (path.length > 1 && path.endsWith('/')) {
    path = path.replace(/\/+$/, '');
  }
  // 兼容旧配置：首页曾挂在 /tenant/ 或 /tenant/home，统一迁到 /tenant/profile
  if (!path || path === '/' || path === '/home') {
    return DEFAULT_HOME_PATH;
  }
  return path;
};

/** baseUrl 一般为 '' 或带前缀；homePath 如 /profile 或 /market → /tenant/profile 或 /tenant/market */
export const resolveTenantHomeUrl = (baseUrl = '', homePath = DEFAULT_HOME_PATH) => {
  const path = normalizeHomePath(homePath);
  const tenantBase = `${baseUrl || ''}/tenant`.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/tenant';
  return `${tenantBase}${path}`;
};
