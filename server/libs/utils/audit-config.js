const audit = require('@kne/fastify-audit');

/**
 * 配置 AUDIT_DB_DATABASE 时审计数据写入独立库；地址和账号缺省沿用业务库。
 * 未配置时共用业务库，body 采集默认关闭。
 */
const createAuditConnections = config => {
  const { AUDIT_ENABLED, AUDIT_DB_HOST, AUDIT_DB_PORT, AUDIT_DB_DATABASE, AUDIT_DB_USERNAME, AUDIT_DB_PASSWORD } = config;
  if (!AUDIT_ENABLED || !AUDIT_DB_DATABASE) {
    return {};
  }
  const sameHost = !AUDIT_DB_HOST;
  return {
    audit: audit.createConnectionConfig(
      {
        dialect: config.DB_DIALECT,
        ...(config.DB_DIALECT === 'sqlite' ? { storage: AUDIT_DB_DATABASE } : {}),
        host: sameHost ? config.DB_HOST : AUDIT_DB_HOST,
        port: AUDIT_DB_PORT || (sameHost ? config.DB_PORT : undefined),
        database: AUDIT_DB_DATABASE,
        username: AUDIT_DB_USERNAME || (sameHost ? config.DB_USERNAME : undefined),
        password: AUDIT_DB_PASSWORD || (sameHost ? config.DB_PASSWORD : undefined)
      },
      { prefix: 't_', forcePrefix: false }
    )
  };
};

// 只采信服务端鉴权写入的身份
const resolveActor = request => {
  const openApiUser = request.openApiPayload;
  if (openApiUser?.id != null) {
    return { actorType: 'openapi', actorId: openApiUser.id };
  }
  const tenantUser = request.tenantUserInfo;
  const user = request.userInfo;
  if (user?.id != null) {
    const payload = request.shortenCode ? null : request.authenticatePayload;
    return { actorType: 'user', actorId: user.id, tenantId: tenantUser?.tenantId || payload?.tenantId || user.tenantId };
  }
  // 第三方登录的租户成员没有平台账号，userInfo 为空对象
  if (tenantUser?.id != null) {
    return { actorType: 'tenantUser', actorId: tenantUser.id, tenantId: tenantUser.tenantId };
  }
  return null;
};

const buildAuditOptions = (config, { prefix, release, tablePrefix, storage, getAuthenticate }) => ({
  app: 'ai-talent-saas',
  title: 'LeapIn SaaS',
  env: config.ENV,
  release,
  // 本系统作为审计中心：自身应用启动时自动登记并继续采集，其他系统在后台登记后上报
  center: true,
  captureRequests: true,
  prefix: `${prefix}/audit`,
  dbTableNamePrefix: tablePrefix ? `${tablePrefix}audit_` : 't_audit_',
  allowSharedDb: !!config.AUDIT_ALLOW_SHARED_DB,
  storage,
  getAuthenticate,
  resolveActor,
  actionTemplates: [
    { pattern: /\/interaction\/:uid\/login$/, action: 'account.login' },
    { pattern: /\/tenant\/third-login$/, action: 'account.thirdLogin' },
    { pattern: /\/mcp-keys(\/:id)?$/, action: 'secret.change', writeOnly: true },
    { pattern: /\/mcp-allowlist(\/|$)/, action: 'permission.change', writeOnly: true },
    'account',
    'export',
    'permission',
    'signature'
  ],
  // /oidc/* 是 oidc-provider 接管的通配路由；SSE 长连接关闭时会被记成慢请求或中断
  skipRoutes: ['/oidc', `${prefix}/task/statistics/sse`, `${prefix}/message/statistics/sse`, `${prefix}/app-manager/app/*/stream`],
  // 开启 body 采集后，这些接口仍只记录摘要
  bodyDenyRoutes: [
    `${prefix}/app-manager`,
    `${prefix}/webhook`,
    `${prefix}/public`,
    `${prefix}/tenant/*third-login*`,
    `${prefix}/tenant/*org-link*`,
    `${prefix}/tenant/*talent-review-setting*`,
    `${prefix}/tenant/*import*`,
    `${prefix}/tenant/ta/setting`,
    `${prefix}/tenant/ta/*offer*`,
    `${prefix}/tenant/ta/invite/batch*`,
    `${prefix}/tenant/ta/channel/*`,
    `${prefix}/tenant/talent-review/project/*performance*`,
    `${prefix}/tenant/talent-review/ai-interview/proxy`,
    `${prefix}/tenant/performance`
  ],
  config: { redactKeys: ['salary', 'address'] }
});

module.exports = { createAuditConnections, resolveActor, buildAuditOptions };
