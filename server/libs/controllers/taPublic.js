const fp = require('fastify-plugin');

module.exports = fp(async (fastify, options) => {
  const { services } = fastify[options.name];
  const base = `${options.prefix}/public/ta`;

  fastify.get(`${base}/job`, { schema: { summary: 'TA-公开职位投递页', query: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] } } }, async request => {
    return services.ta.publicJob({ code: request.query.code });
  });

  fastify.post(
    `${base}/apply`,
    {
      schema: {
        summary: 'TA-公开投递',
        body: {
          type: 'object',
          properties: {
            code: { type: 'string' },
            name: { type: 'string' },
            email: { type: 'string' },
            phone: { type: 'string' },
            resumeFileId: { type: 'string' }
          },
          required: ['code', 'name']
        }
      }
    },
    async request => services.ta.publicApply(request.body || {})
  );

  fastify.post(`${base}/upload`, { schema: { summary: 'TA-公开上传简历', query: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] } } }, async request => {
    const file = await request.file();
    return services.ta.publicUpload({ code: request.query.code, file });
  });

  fastify.post(
    `${base}/parse-resume`,
    {
      schema: {
        summary: 'TA-公开解析简历',
        body: {
          type: 'object',
          properties: { code: { type: 'string' }, id: { type: 'string' } },
          required: ['code', 'id']
        }
      }
    },
    async request => services.ta.publicParseResume(request.body || {})
  );

  fastify.get(`${base}/interview-feedback`, { schema: { summary: 'TA-公开面试反馈页', query: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] } } }, async request =>
    services.taInterview.publicFeedbackDetail({ code: request.query.code })
  );

  fastify.post(
    `${base}/interview-feedback`,
    {
      schema: {
        summary: 'TA-公开提交面试反馈',
        body: {
          type: 'object',
          properties: { code: { type: 'string' }, result: { type: 'string' }, rating: { type: 'number' }, content: { type: 'string' } },
          required: ['code', 'result', 'content']
        }
      }
    },
    async request => services.taInterview.publicSubmitFeedback(request.body)
  );
});
