const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuditConnections, resolveActor, buildAuditOptions } = require('../../libs/utils/audit-config');

const base = { AUDIT_ENABLED: true, ENV: 'staging', DB_DIALECT: 'postgres', DB_HOST: 'db', DB_PORT: 5432, DB_USERNAME: 'app', DB_PASSWORD: 'app-pass' };

test('仅在配置独立审计库时创建 audit 连接', () => {
  assert.deepEqual(createAuditConnections(base), {});
  assert.deepEqual(createAuditConnections(Object.assign({}, base, { AUDIT_ENABLED: false, AUDIT_DB_DATABASE: 'audit' })), {});

  const same = createAuditConnections(Object.assign({}, base, { AUDIT_DB_DATABASE: 'audit' })).audit;
  assert.equal(same.db.host, 'db');
  assert.equal(same.db.password, 'app-pass');
  assert.equal(same.modelsPath, false);

  const other = createAuditConnections(Object.assign({}, base, { AUDIT_DB_DATABASE: 'audit', AUDIT_DB_HOST: 'audit-db', AUDIT_DB_USERNAME: 'a' })).audit;
  assert.equal(other.db.host, 'audit-db');
  assert.equal(other.db.password, undefined);
});

test('审计身份带上租户，并区分开放接口与第三方登录成员', () => {
  assert.equal(resolveActor({}), null);
  assert.deepEqual(resolveActor({ userInfo: { id: 'u1' }, authenticatePayload: { id: 'u1', tenantId: 't1' } }), { actorType: 'user', actorId: 'u1', tenantId: 't1' });
  assert.equal(resolveActor({ userInfo: { id: 'u1' }, tenantUserInfo: { id: 'm1', tenantId: 't2' } }).tenantId, 't2');
  assert.deepEqual(resolveActor({ userInfo: {}, authenticatePayload: {}, tenantUserInfo: { id: 'm1', tenantId: 't2' } }), { actorType: 'tenantUser', actorId: 'm1', tenantId: 't2' });
  assert.deepEqual(resolveActor({ userInfo: { id: 'u1' }, openApiPayload: { id: 'u1' } }), { actorType: 'openapi', actorId: 'u1' });
});

test('默认不在业务库存 body，并补充登录与 MCP 密钥操作审计', () => {
  const getAuthenticate = () => [];
  const opts = buildAuditOptions(base, { prefix: '/api/v1', release: '1.0.0', tablePrefix: null, storage: null, getAuthenticate });
  assert.equal(opts.getAuthenticate, getAuthenticate);
  assert.equal(opts.prefix, '/api/v1/audit');
  assert.equal(opts.allowSharedDb, false);
  assert.equal(opts.center, true);
  assert.equal(opts.title, 'LeapIn SaaS');
  assert.equal(opts.captureRequests, true);

  const action = route => opts.actionTemplates.find(item => item.pattern && item.pattern.test(route))?.action;
  assert.equal(action('/api/oidc/interaction/:uid/login'), 'account.login');
  assert.equal(action('/api/v1/admin/mcp/mcp-keys'), 'secret.change');
  assert.equal(action('/api/v1/admin/mcp/mcp-allowlist/:id'), 'permission.change');
});
