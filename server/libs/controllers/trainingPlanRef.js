const fp = require('fastify-plugin');
const { Unauthorized } = require('http-errors');

/**
 * 培训计划参考：平台 Admin → 租户管理 → 某租户 →「就绪度流程」后面的页签。
 * 地址在 /admin/training-plan-ref，鉴权只走超级管理员。暂不对租户端开放。
 * 列表另有开放接口 /open-api/admin/training-plan-ref/list：签名验签，密钥须启用，所属用户须为平台超级管理员。
 */

const fileSchema = {
  type: 'object',
  properties: {
    contentBase64: { type: 'string' },
    filename: { type: 'string' }
  },
  required: ['contentBase64']
};

const mappingSchema = {
  type: 'object',
  properties: {
    title: { type: ['string', 'null'] },
    summary: { type: ['string', 'null'] },
    tags: {
      type: 'array',
      items: { type: 'string' }
    },
    url: { type: ['string', 'null'] }
  }
};

const tagsSchema = {
  type: 'array',
  items: { type: 'string' }
};

module.exports = fp(async (fastify, options) => {
  const { services } = fastify[options.name];
  const { authenticate } = fastify.account;
  const base = `${options.prefix}/admin/training-plan-ref`;
  const onRequest = [authenticate.user, authenticate.admin];
  // 与开放接口（超级管理员）相同：签名 → 密钥启用 → 把验签用户交给平台超管校验
  const openApiAdminAuth = [
    fastify.signature.authenticate.openApi,
    async request => {
      const appId = request.headers['x-openapi-appid'] || request.body?.openApiParams?.appId;
      const secret = await fastify.signature.models.secret.findByPk(String(appId), { attributes: ['status'] });
      if (!secret || Number(secret.status) !== 0) {
        throw new Unauthorized('密钥已停用');
      }
    },
    async request => {
      request.userInfo = request.openApiPayload;
    },
    authenticate.admin
  ];

  const tenantOf = request => {
    const tenantId = String((request.body && request.body.tenantId) || (request.query && request.query.tenantId) || '').trim();
    if (!tenantId) {
      throw new Error('租户不能为空');
    }
    return { tenantId };
  };

  // 样例目录 Excel ~3MB，base64 后约 4MB+，需高于 Fastify 默认 1MB
  const importBodyLimit = 20 * 1024 * 1024;

  fastify.get(
    `${base}/list`,
    {
      onRequest,
      schema: {
        tags: ['管理后台-培训计划参考'],
        'x-mcp-scenarios': ['平台超管'],
        summary: '培训计划参考列表',
        description: 'filter.keyword 全文匹配标题、简介、标签和链接',
        query: {
          type: 'object',
          properties: {
            tenantId: { type: 'string' },
            filter: {
              type: 'object',
              default: {}
            },
            perPage: {
              type: 'number',
              default: 20
            },
            currentPage: {
              type: 'number',
              default: 1
            }
          },
          required: ['tenantId']
        }
      }
    },
    async request => services.trainingPlanRef.list(tenantOf(request), request.query)
  );

  fastify.get(
    `${options.prefix}/open-api/admin/training-plan-ref/list`,
    {
      onRequest: openApiAdminAuth,
      schema: {
        'x-mcp-deny': true,
        tags: ['开放接口-管理员'],
        summary: '培训计划参考列表',
        description: 'filter.keyword 全文匹配标题、简介、标签和链接',
        query: {
          type: 'object',
          properties: {
            tenantId: { type: 'string' },
            filter: {
              type: 'object',
              default: {}
            },
            perPage: {
              type: 'number',
              default: 20
            },
            currentPage: {
              type: 'number',
              default: 1
            }
          },
          required: ['tenantId']
        }
      }
    },
    async request => services.trainingPlanRef.list(tenantOf(request), request.query)
  );

  fastify.get(
    `${base}/tags`,
    {
      onRequest,
      schema: {
        tags: ['管理后台-培训计划参考'],
        'x-mcp-scenarios': ['平台超管'],
        summary: '培训计划参考已有标签',
        query: {
          type: 'object',
          properties: {
            tenantId: { type: 'string' },
            keyword: { type: 'string' }
          },
          required: ['tenantId']
        }
      }
    },
    async request => services.trainingPlanRef.tags(tenantOf(request), request.query)
  );

  fastify.get(
    `${base}/detail`,
    {
      onRequest,
      schema: {
        tags: ['管理后台-培训计划参考'],
        'x-mcp-scenarios': ['平台超管'],
        summary: '培训计划参考详情',
        query: {
          type: 'object',
          properties: {
            tenantId: { type: 'string' },
            id: { type: 'string' }
          },
          required: ['tenantId', 'id']
        }
      }
    },
    async request => services.trainingPlanRef.detail(tenantOf(request), request.query)
  );

  fastify.post(
    `${base}/create`,
    {
      onRequest,
      schema: {
        tags: ['管理后台-培训计划参考'],
        'x-mcp-scenarios': ['平台超管'],
        summary: '创建培训计划参考',
        body: {
          type: 'object',
          properties: {
            tenantId: { type: 'string' },
            title: { type: 'string' },
            summary: { type: 'string' },
            tags: tagsSchema,
            url: { type: 'string' }
          },
          required: ['tenantId', 'title', 'url']
        }
      }
    },
    async request => services.trainingPlanRef.create(tenantOf(request), request.body)
  );

  fastify.post(
    `${base}/save`,
    {
      onRequest,
      schema: {
        tags: ['管理后台-培训计划参考'],
        'x-mcp-scenarios': ['平台超管'],
        summary: '修改培训计划参考',
        body: {
          type: 'object',
          properties: {
            tenantId: { type: 'string' },
            id: { type: 'string' },
            title: { type: 'string' },
            summary: { type: 'string' },
            tags: tagsSchema,
            url: { type: 'string' }
          },
          required: ['tenantId', 'id']
        }
      }
    },
    async request => services.trainingPlanRef.save(tenantOf(request), request.body)
  );

  fastify.post(
    `${base}/remove`,
    {
      onRequest,
      schema: {
        tags: ['管理后台-培训计划参考'],
        'x-mcp-scenarios': ['平台超管'],
        summary: '删除培训计划参考',
        body: {
          type: 'object',
          properties: {
            tenantId: { type: 'string' },
            id: { type: 'string' }
          },
          required: ['tenantId', 'id']
        }
      }
    },
    async request => services.trainingPlanRef.remove(tenantOf(request), request.body)
  );

  fastify.post(
    `${base}/import-preview`,
    {
      onRequest,
      bodyLimit: importBodyLimit,
      schema: {
        tags: ['管理后台-培训计划参考'],
        'x-mcp-scenarios': ['平台超管'],
        summary: '解析培训计划参考 Excel 并预览（LLM 映射表头或使用手动 mapping）',
        body: {
          type: 'object',
          properties: {
            tenantId: { type: 'string' },
            file: fileSchema,
            mapping: mappingSchema
          },
          required: ['tenantId', 'file']
        }
      }
    },
    async request => services.trainingPlanRef.importPreview(tenantOf(request), request.body)
  );

  fastify.post(
    `${base}/import-batch`,
    {
      onRequest,
      bodyLimit: importBodyLimit,
      schema: {
        tags: ['管理后台-培训计划参考'],
        'x-mcp-scenarios': ['平台超管'],
        summary: '按列映射批量导入培训计划参考',
        body: {
          type: 'object',
          properties: {
            tenantId: { type: 'string' },
            file: fileSchema,
            mapping: mappingSchema
          },
          required: ['tenantId', 'file', 'mapping']
        }
      }
    },
    async request => services.trainingPlanRef.importBatch(tenantOf(request), request.body)
  );
});
