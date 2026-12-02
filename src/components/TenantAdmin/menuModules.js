export const MODULE_STRATEGY = 'strategy';
export const MODULE_MANAGEMENT = 'management';
export const MODULE_DEVELOPMENT = 'development';

export const MODULE_KEYS = [MODULE_STRATEGY, MODULE_MANAGEMENT, MODULE_DEVELOPMENT];

export const MODULE_STORAGE_KEY = 'tenant-admin-menu-module';

/** 应用中心左菜单子应用：培训 / 入职类，归入「人才发展」 */
const TRAINING_APP_RE = /培训|入职|training|onboard|onboarding/i;

export const isTrainingApp = (app, locale) => {
  if (!app) {
    return false;
  }
  const labels = [app.name, app.label, locale ? app.labelI18n?.[locale] : null, ...Object.values(app.labelI18n || {})].filter(Boolean);
  return labels.some(text => TRAINING_APP_RE.test(String(text)));
};

/**
 * 根据当前 pathname（已去掉 base）推断模块；全局路由返回 null（不强制改模块）。
 */
export const resolveModuleFromPath = (pathname = '') => {
  const path = pathname.startsWith('/') ? pathname : `/${pathname}`;
  if (path === '/workforce' || path.startsWith('/workforce/') || path === '/position' || path.startsWith('/position/') || path === '/employee' || path.startsWith('/employee/')) {
    return MODULE_STRATEGY;
  }
  if (path === '/market' || path.startsWith('/market/') || path === '/talent-review' || path.startsWith('/talent-review/')) {
    return MODULE_MANAGEMENT;
  }
  if (path === '/ext' || path.startsWith('/ext/')) {
    return MODULE_DEVELOPMENT;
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
