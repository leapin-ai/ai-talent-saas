const crypto = require('node:crypto');

/**
 * MCP call_api 经 fastify.inject 调业务接口时使用的一次性内部凭证。
 * MCP 已用 Key 完成认证；转发请求不再走 OIDC，随机 nonce 只存在于进程内存。
 */
const HEADER_NAME = 'x-mcp-internal-auth';
const TTL = 60 * 1000;
const pending = new Map();

const cleanup = () => {
  const now = Date.now();
  for (const [nonce, entry] of pending) {
    if (entry.expiresAt <= now) {
      pending.delete(nonce);
    }
  }
};

const issue = userInfo => {
  cleanup();
  const nonce = crypto.randomBytes(24).toString('hex');
  pending.set(nonce, { userInfo, expiresAt: Date.now() + TTL });
  return nonce;
};

// 命中则一次性消费并把用户写入 request（供 authenticate.user / tenantUser 使用）
const consume = request => {
  const nonce = request.headers?.[HEADER_NAME];
  if (!nonce) {
    return false;
  }
  const entry = pending.get(nonce);
  if (!entry) {
    return false;
  }
  pending.delete(nonce);
  if (entry.expiresAt <= Date.now()) {
    return false;
  }
  request.userInfo = entry.userInfo;
  return true;
};

module.exports = { HEADER_NAME, issue, consume };
