let oidcClient = null;

const RETURN_TO_KEY = 'kne-oidc:post-logout-returnTo';

const clearLocalOidcState = client => {
  const clientId = client?.config?.clientId || 'oidc-spa';
  const storagePrefix = client?.config?.storageKey || `kne-oidc:${clientId}`;
  window.localStorage.removeItem(`${storagePrefix}:token`);
  window.sessionStorage.removeItem(`${storagePrefix}:tx`);
  window.sessionStorage.removeItem(`${storagePrefix}:relogin-at`);
};

/**
 * OIDC 交互页点「注册 / 忘记密码」若走 SPA navigate，会卸载 Interaction 并触发重新授权，页面被打回登录。
 * 在 components-admin 修复发版前，捕获点击改为整页打开（与直连 /account/register 行为一致）。
 */
export const installOidcPublicAccountHardNavigation = () => {
  if (typeof document === 'undefined' || window.__oidcPublicAccountNavInstalled) {
    return;
  }
  window.__oidcPublicAccountNavInstalled = true;
  document.addEventListener(
    'click',
    event => {
      if (!window.location.pathname.includes('oidc-interaction')) {
        return;
      }
      const btn = event.target?.closest?.('button');
      if (!btn) {
        return;
      }
      const label = String(btn.textContent || '')
        .replace(/\s+/g, '')
        .trim();
      let path = null;
      if (label === '注册' || /^register$/i.test(label)) {
        path = '/account/register';
      } else if (label === '忘记密码' || /forgot/i.test(label)) {
        path = '/account/forget';
      }
      if (!path) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      window.location.assign(path);
    },
    true
  );
};

/** end_session 只能回 `/`。returnTo 只在落地 `/` 的那次 login 恢复；禁止写进交互页/login 页上的 login() */
export const normalizeOidcClientLogout = client => {
  const logout = client.logout.bind(client);
  const login = client.login.bind(client);

  const restartLogin = ({ returnTo = '/' } = {}) => {
    clearLocalOidcState(client);
    return login({ returnTo, prompt: 'login' });
  };

  client.logout = async options => {
    if (window.location.pathname === '/account/login') {
      sessionStorage.removeItem(RETURN_TO_KEY);
    } else {
      sessionStorage.setItem(RETURN_TO_KEY, `${window.location.pathname}${window.location.search}${window.location.hash}`);
    }
    return logout({ ...options, returnTo: undefined });
  };

  client.restartLogin = restartLogin;

  client.login = options => {
    // 回调失败页点「重新登录」：先清本地态再强制交互登录，避免脏 token / 半截授权死循环
    const onCallbackError = window.location.pathname.endsWith('/oidc-callback') && new URLSearchParams(window.location.search).has('error');
    if (onCallbackError) {
      return restartLogin(options);
    }
    const returnTo = sessionStorage.getItem(RETURN_TO_KEY);
    if (returnTo && window.location.pathname === '/') {
      sessionStorage.removeItem(RETURN_TO_KEY);
      return login({ ...options, returnTo });
    }
    return login(options);
  };
  return client;
};

export const setOidcClient = client => {
  oidcClient = client;
};

export const getOidcClient = () => oidcClient;
