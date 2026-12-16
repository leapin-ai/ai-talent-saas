const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');
const Fastify = require('fastify');
const fp = require('fastify-plugin');

const emptySql = path.join(__dirname, '../helpers/empty-sql');

const boot = async () => {
  fs.mkdirSync(emptySql, { recursive: true });
  const fastify = Fastify({ logger: false });
  await fastify.register(require('@fastify/swagger'), {
    openapi: { info: { title: 'test', version: '1.0.0' } }
  });
  await fastify.register(require('@kne/fastify-intl'), { defaultLocale: 'zh-CN' });
  await fastify.register(require('@kne/fastify-sequelize'), {
    db: { dialect: 'sqlite', storage: ':memory:', logging: false },
    modelsPath: false,
    sqlPath: emptySql
  });
  await fastify.register(require('@kne/fastify-mcp'), {
    prefix: '/api/v1',
    guideMarkdownPath: path.join(__dirname, '../../MCP.md'),
    guideRootDir: path.join(__dirname, '../..'),
    authenticateUser: async request => {
      request.userInfo = { id: String(request.headers['x-test-user'] || 'u1') };
    },
    resolveUser: async subjectId => ({ id: String(subjectId) })
  });
  require('../../libs/utils/mcp-admin-keys').registerMcpAdminKeys(fastify, {
    prefix: '/api/v1',
    authenticate: [
      async request => {
        if (request.headers['x-test-admin'] !== '1') {
          const err = new Error('forbidden');
          err.statusCode = 403;
          throw err;
        }
      }
    ],
    getUserModel: () => ({
      findAll: async ({ where }) => (where.id || []).map(id => ({ id, nickname: `用户${id}`, email: `${id}@example.com`, phone: '' }))
    })
  });
  await fastify.register(
    fp(async instance => {
      await instance.sequelize.sync();
    })
  );
  await fastify.ready();
  return fastify;
};

test('超管可为他人生成密钥、看到全部用户、删除；未授权不能访问', async t => {
  const fastify = await boot();
  t.after(async () => {
    await fastify.close();
  });

  const forbidden = await fastify.inject({ method: 'POST', url: '/api/v1/admin/mcp/mcp-keys', payload: { subjectId: 'u2', name: 'x' } });
  assert.equal(forbidden.statusCode, 403);

  const created = await fastify.inject({
    method: 'POST',
    url: '/api/v1/admin/mcp/mcp-keys',
    headers: { 'x-test-admin': '1' },
    payload: { subjectId: 'u2', name: 'for-u2' }
  });
  assert.equal(created.statusCode, 200);
  const key = created.json();
  assert.match(key.secret, /^[0-9a-f]{64}$/i);
  assert.equal(key.name, 'for-u2');

  const self = await fastify.inject({
    method: 'POST',
    url: '/api/v1/mcp-keys',
    headers: { 'x-test-user': 'u1' },
    payload: { name: 'self' }
  });
  assert.equal(self.statusCode, 200);

  const all = await fastify.inject({ method: 'GET', url: '/api/v1/admin/mcp/mcp-keys', headers: { 'x-test-admin': '1' } });
  assert.equal(all.statusCode, 200);
  const pageData = all.json().pageData;
  assert.ok(pageData.some(item => item.subjectId === 'u2' && item.id === key.id));
  assert.ok(pageData.some(item => item.subjectId === 'u1'));
  assert.equal(
    pageData.find(item => item.id === key.id).user.nickname,
    '用户u2'
  );
  assert.ok(pageData.every(item => item.secret === '********'));

  const u1Self = await fastify.inject({ method: 'GET', url: '/api/v1/mcp-keys', headers: { 'x-test-user': 'u1' } });
  assert.equal(
    u1Self.json().pageData.some(item => item.id === key.id),
    false
  );

  const removed = await fastify.inject({
    method: 'DELETE',
    url: `/api/v1/admin/mcp/mcp-keys/${key.id}`,
    headers: { 'x-test-admin': '1' }
  });
  assert.equal(removed.statusCode, 200);

  const missing = await fastify.inject({
    method: 'DELETE',
    url: `/api/v1/admin/mcp/mcp-keys/${key.id}`,
    headers: { 'x-test-admin': '1' }
  });
  assert.equal(missing.statusCode, 404);

  const u2Self = await fastify.inject({ method: 'GET', url: '/api/v1/mcp-keys', headers: { 'x-test-user': 'u2' } });
  assert.equal(u2Self.json().pageData.length, 0);
});
