const myArchiveCard = code => [`tenant-admin:general:home:${code}`, `tenant-admin:general:home:${code}:view`];

/** 新码在前；旧 strategy 码保留以兼容已授权角色 */
const generalOrLegacy = (moduleCode, action) => {
  const suffix = action ? `:${action}` : '';
  return [`tenant-admin:general:${moduleCode}${suffix}`, `tenant-admin:strategy:${moduleCode}${suffix}`];
};

export const TENANT_ADMIN_PERMISSIONS = {
  home: ['tenant-admin:general:home', 'tenant-admin:general:home:view'],
  /** 内部人才市场 · 发现页（旧入口）；列表见 marketPosition / marketEmployee */
  talentMarketplace: ['tenant-admin:management:talent-marketplace', 'tenant-admin:management:talent-marketplace:view'],
  marketPosition: ['tenant-admin:management:talent-marketplace:position', 'tenant-admin:management:talent-marketplace:position:view'],
  marketPositionCreate: ['tenant-admin:management:talent-marketplace:position:create'],
  marketPositionEdit: ['tenant-admin:management:talent-marketplace:position:edit'],
  marketPositionPublish: ['tenant-admin:management:talent-marketplace:position:publish'],
  marketPositionRemove: ['tenant-admin:management:talent-marketplace:position:remove'],
  marketEmployee: ['tenant-admin:management:talent-marketplace:employee', 'tenant-admin:management:talent-marketplace:employee:view'],
  marketEmployeeCreate: ['tenant-admin:management:talent-marketplace:employee:create'],
  marketEmployeeEdit: ['tenant-admin:management:talent-marketplace:employee:edit'],
  marketEmployeeRemove: ['tenant-admin:management:talent-marketplace:employee:remove'],
  marketEmployeeLinkUser: ['tenant-admin:management:talent-marketplace:employee:link-user'],
  /** 组织人才战略 · 总览 */
  workforceOverview: ['tenant-admin:strategy:workforce-overview', 'tenant-admin:strategy:workforce-overview:view'],
  /** 通用 · 岗位列表（原战略「岗位转型」） */
  positionManagement: [...generalOrLegacy('position-management'), ...generalOrLegacy('position-management', 'view')],
  positionCreate: generalOrLegacy('position-management', 'create'),
  positionEdit: generalOrLegacy('position-management', 'edit'),
  positionPublish: generalOrLegacy('position-management', 'publish'),
  positionRemove: generalOrLegacy('position-management', 'remove'),
  positionAnalysis: generalOrLegacy('position-management', 'analyze'),
  /** 岗位列表与详情：发送评估邀请 */
  positionInvite: generalOrLegacy('position-management', 'invite'),
  /** 岗位详情：邀请记录查看与管理 */
  positionInviteRecords: generalOrLegacy('position-management', 'invite-records'),
  /** 邀请记录：手动修改完成状态 */
  positionInviteStatus: generalOrLegacy('position-management', 'invite-status'),
  /** 岗位列表：多选分享岗位洞察报告 */
  positionShare: generalOrLegacy('position-management', 'share'),
  /** 通用 · 员工列表（原战略「人员就绪度」） */
  employeeProfile: [...generalOrLegacy('employee-profile'), ...generalOrLegacy('employee-profile', 'view')],
  employeeCreate: generalOrLegacy('employee-profile', 'create'),
  employeeEdit: generalOrLegacy('employee-profile', 'edit'),
  employeeRemove: generalOrLegacy('employee-profile', 'remove'),
  employeeLinkUser: generalOrLegacy('employee-profile', 'link-user'),
  /** 人才列表：多选分享就绪度报告 */
  employeeShare: generalOrLegacy('employee-profile', 'share'),
  /** 员工详情 · 人才（与「个人档案」分离） */
  talent: ['tenant-admin:general:employee-profile:talent', 'tenant-admin:general:employee-profile:talent:view', 'tenant-admin:strategy:employee-profile:talent', 'tenant-admin:strategy:employee-profile:talent:view'],
  /** 应用中心（通用入口） */
  appCenter: ['tenant-admin:general:app-center', 'tenant-admin:general:app-center:view'],
  /** 人才发展 · AI入职（侧栏模块与培训类应用菜单） */
  aiOnboarding: ['tenant-admin:development:ai-onboarding', 'tenant-admin:development:ai-onboarding:view'],
  /** 人才发展 · AI教练 / AI Coach（侧栏模块与教练类应用菜单） */
  talentCoach: ['tenant-admin:development:talent-coach', 'tenant-admin:development:talent-coach:view'],
  ta: ['tenant-admin:acquisition:jobs', 'tenant-admin:acquisition:jobs:view'],
  taJobs: ['tenant-admin:acquisition:jobs', 'tenant-admin:acquisition:jobs:view'],
  taCandidates: ['tenant-admin:acquisition:candidates', 'tenant-admin:acquisition:candidates:view'],
  taModels: ['tenant-admin:acquisition:models', 'tenant-admin:acquisition:models:view'],
  taInsights: ['tenant-admin:acquisition:insights', 'tenant-admin:acquisition:insights:view'],
  talentReview: ['tenant-admin:management:talent-review', 'tenant-admin:management:talent-review:view'],
  talentReviewCreate: ['tenant-admin:management:talent-review:create'],
  talentReviewInvite: ['tenant-admin:management:talent-review:invite'],
  companySetting: ['setting:company-setting', 'setting:company-setting:view'],
  orgSetting: ['setting:org', 'setting:org:view'],
  userManagement: ['setting:user-manager', 'setting:user-manager:view'],
  permissionSetting: ['setting:permission', 'setting:permission:role', 'setting:permission:shared-group'],
  mailSetting: ['setting:mail-setting', 'setting:mail-setting:view', 'setting:mail-setting:smtp:view', 'setting:mail-setting:template:view'],
  mfaSetting: ['setting:mfa-setting', 'setting:mfa-setting:view']
};

/** 战略或市场任一即可（详情 / 表单共用页） */
export const orPermissions = (...groups) => groups.flat();

/**
 * 档案展示简化规则：
 * - 有「员工列表/就绪度」模块权限 → 才可能展示就绪度
 * - 有「内部人才市场」模块权限 → 才可能展示成长计划 / 岗位匹配
 * 再与角色 Card 权限取交集（未传 Card 权限则模块门禁即可）
 */
export const MODULE_FEATURE_PERMISSIONS = {
  readiness: TENANT_ADMIN_PERMISSIONS.employeeProfile,
  market: TENANT_ADMIN_PERMISSIONS.talentMarketplace
};

/** 「个人档案」各 Card/Tab 显示权限；传给 Home 页 TalentProfile，未传的 Card 默认展示 */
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
  /** 控制「成长计划」Card */
  careerPlan: myArchiveCard('career-plan'),
  /** 控制「岗位匹配」Card */
  aiRecommend: myArchiveCard('ai-recommend')
};
