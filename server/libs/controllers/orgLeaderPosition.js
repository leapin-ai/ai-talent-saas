const fp = require('fastify-plugin');

module.exports = fp(async (fastify, options) => {
  const { services } = fastify[options.name];
  const { authenticate: tenantAuthenticate } = fastify.tenant;
  const { authenticate } = fastify.account;

  fastify.post(
    `${options.prefix}/tenant/org/set-leader-position`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        'x-mcp-scenarios': ['租户权限与组织'],
        summary: '设置组织业务负责人岗位（写入 options.leaderPositionId，条件回写 leaderUserId）',
        body: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            leaderPositionId: { type: ['string', 'null'] }
          },
          required: ['id']
        }
      }
    },
    async request => {
      return services.orgLeaderPosition.setOrgLeaderPosition(request.tenantUserInfo, request.body);
    }
  );
});
