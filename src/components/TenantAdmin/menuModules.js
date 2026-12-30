export const MODULE_STRATEGY = 'strategy';
export const MODULE_MANAGEMENT = 'management';
export const MODULE_DEVELOPMENT = 'development';
export const MODULE_ACQUISITION = 'acquisition';

export const MODULE_KEYS = [MODULE_STRATEGY, MODULE_MANAGEMENT, MODULE_ACQUISITION, MODULE_DEVELOPMENT];

export const MODULE_STORAGE_KEY = 'tenant-admin-menu-module';

/** 应用中心左菜单子应用：培训 / 入职类，归入「人才发展 · AI入职」 */
const TRAINING_APP_RE = /培训|入职|training|onboard|onboarding/i;
/** 应用中心左菜单子应用：教练类，归入「人才发展 · AI教练」 */
const COACH_APP_RE = /talent-coach|coach|教练|ai\s*coach|ai教练/i;

const appLabels = (app, locale) => [app?.name, app?.label, locale ? app?.labelI18n?.[locale] : null, ...Object.values(app?.labelI18n || {})].filter(Boolean);

export const isCoachApp = (app, locale) => {
  if (!app) {
    return false;
  }
  return appLabels(app, locale).some(text => COACH_APP_RE.test(String(text)));
};

export const isTrainingApp = (app, locale) => {
  if (!app || isCoachApp(app, locale)) {
    return false;
  }
  return appLabels(app, locale).some(text => TRAINING_APP_RE.test(String(text)));
};

/**
 * 根据当前 pathname（已去掉 base）推断模块；全局路由返回 null（不强制改模块）。
 * 兼容旧路径（无模块前缀）以便 redirect 前仍能切对侧栏。
 */
export const resolveModuleFromPath = (pathname = '') => {
  const path = pathname.startsWith('/') ? pathname : `/${pathname}`;
  if (path === '/strategy' || path.startsWith('/strategy/') || path === '/workforce' || path.startsWith('/workforce/')) {
    return MODULE_STRATEGY;
  }
  // 通用岗位/员工列表不强制切模块
  if (path === '/general' || path.startsWith('/general/')) {
    return null;
  }
  if (path === '/management' || path.startsWith('/management/') || path === '/market' || path.startsWith('/market/') || path === '/talent-review' || path.startsWith('/talent-review/')) {
    return MODULE_MANAGEMENT;
  }
  if (path === '/development' || path.startsWith('/development/') || path === '/ext' || path.startsWith('/ext/')) {
    return MODULE_DEVELOPMENT;
  }
  if (path === '/ta' || path.startsWith('/ta/') || path === '/ai-interview' || path.startsWith('/ai-interview/')) {
    return MODULE_ACQUISITION;
  }
  return null;
};

export const readStoredModule = () => {
  try {
    const value = sessionStorage.getItem(MODULE_STORAGE_KEY);
    return MODULE_KEYS.includes(value) ? value : null;
  } catch (e) {
    return null;
  }
};

export const writeStoredModule = key => {
  if (!MODULE_KEYS.includes(key)) {
    return;
  }
  try {
    sessionStorage.setItem(MODULE_STORAGE_KEY, key);
  } catch (e) {
    // ignore quota / private mode
  }
};

export const firstNavigablePath = items => {
  const hit = (items || []).find(item => typeof item?.path === 'string' && item.path);
  return hit?.path || null;
};

/**
 * 首页落地：优先当前选中模块的第一可导航页；模块无权限/无页面则切到第一个有页面的模块；
 * 模块都没有则落到 fallback（通用菜单如个人档案）第一页。
 * @returns {{ moduleKey: string|null, path: string }|null}
 */
export const resolveLandingTarget = ({ preferredModule, availableModuleKeys = [], moduleItemsMap = {}, fallbackItems = [] } = {}) => {
  const keys = (availableModuleKeys || []).filter(key => MODULE_KEYS.includes(key));
  const pathOf = key => firstNavigablePath(moduleItemsMap?.[key]);

  if (preferredModule && keys.includes(preferredModule)) {
    const path = pathOf(preferredModule);
    if (path) {
      return { moduleKey: preferredModule, path };
    }
  }

  for (const key of keys) {
    const path = pathOf(key);
    if (path) {
      return { moduleKey: key, path };
    }
  }

  const fallbackPath = firstNavigablePath(fallbackItems);
  if (fallbackPath) {
    return { moduleKey: null, path: fallbackPath };
  }

  return null;
};
