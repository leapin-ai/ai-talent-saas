const fp = require('fastify-plugin');

module.exports = fp(async (fastify, options) => {
  const { services } = fastify[options.name];
  const { authenticate } = fastify.account;
  const { authenticate: tenantAuthenticate } = fastify.tenant;
  const onRequest = [authenticate.user, tenantAuthenticate.tenantUser];
  const base = `${options.prefix}/tenant/talent-review`;
  const tenantIdOf = request => request.tenantUserInfo.tenantId;

  const idQuery = {
    type: 'object',
    properties: { id: { type: 'string' } },
    required: ['id']
  };

  fastify.get(`${base}/project/list`, { onRequest, schema: { summary: '人才盘点-项目列表（含进度）' } }, async request => {
    return services.talentReview.projectList({ tenantId: tenantIdOf(request) });
  });

  fastify.get(`${base}/project/detail`, { onRequest, schema: { summary: '人才盘点-项目详情', query: idQuery } }, async request => {
    return services.talentReview.projectDetail({ tenantId: tenantIdOf(request), id: request.query.id });
  });

  fastify.get(`${base}/interview-report`, { onRequest, schema: { summary: '人才盘点-个人报告（面试详情与远程组件地址），id 为 clientUserId', query: idQuery } }, async request => {
    return services.talentReview.interviewReport({ tenantId: tenantIdOf(request), id: request.query.id });
  });

  fastify.post(
    `${base}/project/create`,
    {
      onRequest,
      schema: {
        summary: '人才盘点-创建项目（建项目、关联题目并开启）',
        body: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            language: { type: 'string' },
            description: { type: 'string' },
            startTime: { type: 'string' },
            endTime: { type: 'string' },
            authentication: { type: 'string' },
            maxCount: { type: 'number' },
            digitalId: { type: 'string', description: '数字人 id' },
            questionModelId: { type: 'string' },
            setting: { type: 'object', additionalProperties: true },
            questions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  questionDigitalId: { type: 'string' },
                  dimensionTypes: { type: 'array', items: { type: 'string' } }
                }
              }
            }
          },
          required: ['name', 'questionModelId', 'digitalId']
        }
      }
    },
    async request => {
      return services.talentReview.projectCreate({ tenantId: tenantIdOf(request), data: request.body });
    }
  );

  fastify.post(
    `${base}/project/save`,
    {
      onRequest,
      schema: {
        summary: '人才盘点-编辑草稿项目（admin 创建的项目仅保存盘点信息与评估设置）',
        body: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            language: { type: 'string' },
            description: { type: 'string' },
            startTime: { type: 'string' },
            endTime: { type: 'string' },
            questionModelId: { type: 'string' },
            setting: { type: 'object', additionalProperties: true },
            questions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  questionDigitalId: { type: 'string' },
                  dimensionTypes: { type: 'array', items: { type: 'string' } }
                }
              }
            }
          },
          required: ['id']
        }
      }
    },
    async request => {
      return services.talentReview.projectSave({ tenantId: tenantIdOf(request), data: request.body });
    }
  );

  fastify.post(
    `${base}/project/status`,
    {
      onRequest,
      schema: {
        summary: '人才盘点-开启/结束项目',
        body: {
          type: 'object',
          properties: { id: { type: 'string' }, status: { type: 'string', enum: ['open', 'closed'] } },
          required: ['id', 'status']
        }
      }
    },
    async request => {
      return services.talentReview.projectStatus(Object.assign({ tenantId: tenantIdOf(request) }, request.body));
    }
  );

  fastify.get(`${base}/project/org`, { onRequest, schema: { summary: '人才盘点-项目组织与参与人', query: idQuery } }, async request => {
    return services.talentReview.projectOrg({ tenantId: tenantIdOf(request), id: request.query.id });
  });

  fastify.get(
    `${base}/project/report`,
    {
      onRequest,
      schema: {
        summary: '人才盘点-项目盘点报告数据',
        query: { type: 'object', properties: { id: { type: 'string' }, locale: { type: 'string' } }, required: ['id'] }
      }
    },
    async request => {
      return services.talentReview.projectReport(Object.assign({ tenantId: tenantIdOf(request) }, request.query));
    }
  );

  fastify.get(
    `${base}/project/report-view`,
    {
      onRequest,
      schema: {
        'x-mcp-scenarios': ['人才盘点'],
        summary: '人才盘点-项目报告页引导（项目详情 + AI 面试远程组件地址）',
        query: idQuery
      }
    },
    async request => {
      return services.talentReview.projectReportView({ tenantId: tenantIdOf(request), id: request.query.id });
    }
  );

  fastify.route({
    method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    url: `${base}/ai-interview/proxy/*`,
    onRequest,
    schema: {
      'x-mcp-scenarios': ['人才盘点'],
      summary: '人才盘点-AI 面试嵌入组件请求签名转发（仅限 open-api/client）'
    },
    handler: async (request, reply) => {
      const queryIndex = request.raw.url.indexOf('?');
      const { status, text } = await services.talentReview.proxyAiInterviewRequest({
        tenantId: tenantIdOf(request),
        path: request.params['*'],
        search: queryIndex > -1 ? request.raw.url.slice(queryIndex) : '',
        method: request.method,
        body: request.body
      });
      reply.code(status).type('application/json').send(text);
    }
  });

  fastify.get(
    `${base}/model/list`,
    {
      onRequest,
      schema: {
        summary: '人才盘点-AI 模型列表',
        query: {
          type: 'object',
          properties: {
            perPage: { type: 'number' },
            currentPage: { type: 'number' },
            filter: { type: 'object', additionalProperties: true }
          }
        }
      }
    },
    async request => {
      return services.talentReview.modelList(Object.assign({ tenantId: tenantIdOf(request) }, request.query));
    }
  );

  fastify.get(`${base}/model/detail`, { onRequest, schema: { summary: '人才盘点-AI 模型详情', query: idQuery } }, async request => {
    return services.talentReview.modelDetail({ tenantId: tenantIdOf(request), id: request.query.id });
  });

  fastify.get(
    `${base}/model/questions`,
    {
      onRequest,
      schema: {
        summary: '人才盘点-模型下可选题目（须先选数字人）',
        query: {
          type: 'object',
          properties: { questionModelId: { type: 'string' }, language: { type: 'string' }, digitalId: { type: 'string' } },
          required: ['questionModelId', 'digitalId']
        }
      }
    },
    async request => {
      return services.talentReview.modelQuestions(Object.assign({ tenantId: tenantIdOf(request) }, request.query));
    }
  );

  fastify.get(`${base}/digital/list`, { onRequest, schema: { 'x-mcp-scenarios': ['人才盘点'], summary: '人才盘点-可选数字人列表' } }, async request => {
    return services.talentReview.digitalList({ tenantId: tenantIdOf(request) });
  });

  fastify.get(`${base}/org-source`, { onRequest, schema: { summary: '人才盘点-本租户组织与员工（邀请选人）' } }, async request => {
    return services.talentReview.orgSource({ tenantId: tenantIdOf(request) });
  });

  fastify.post(
    `${base}/project/save-evaluators`,
    {
      onRequest,
      schema: {
        summary: '人才盘点-保存评价人配置（同步组织人员并保存，不发送邀请）',
        body: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            employeeIds: { type: 'array', items: { type: 'string' } },
            evaluators: { type: 'object', additionalProperties: true }
          },
          required: ['id', 'employeeIds']
        }
      }
    },
    async request => {
      return services.talentReview.saveEvaluators(Object.assign({ tenantId: tenantIdOf(request) }, request.body));
    }
  );

  fastify.post(
    `${base}/project/invite`,
    {
      onRequest,
      schema: {
        summary: '人才盘点-发送邀请（同步组织人员、邀请参与人与评估人）',
        body: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            employeeIds: { type: 'array', items: { type: 'string' } },
            evaluators: { type: 'object', additionalProperties: true },
            expires: { type: 'string' },
            needNotice: { type: 'boolean' },
            contact: { type: 'string', description: '联系人' },
            contactDetails: { type: 'string', description: '联系方式（电话/邮箱）' }
          },
          required: ['id', 'employeeIds']
        }
      }
    },
    async request => {
      return services.talentReview.invite(Object.assign({ tenantId: tenantIdOf(request) }, request.body));
    }
  );

  fastify.post(
    `${base}/project/resend-member`,
    {
      onRequest,
      schema: {
        summary: '人才盘点-重新邀请参与人（支持批量 memberIds）',
        body: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            memberId: { type: 'string' },
            memberIds: { type: 'array', items: { type: 'string' } },
            expires: { type: 'string' }
          },
          required: ['id'],
          anyOf: [{ required: ['memberId'] }, { required: ['memberIds'] }]
        }
      }
    },
    async request => {
      return services.talentReview.resendMember(Object.assign({ tenantId: tenantIdOf(request) }, request.body));
    }
  );

  fastify.post(
    `${base}/project/resend-evaluator`,
    {
      onRequest,
      schema: {
        summary: '人才盘点-重新发送评估人邀请',
        body: {
          type: 'object',
          properties: { memberId: { type: 'string' }, role: { type: 'string' } },
          required: ['memberId', 'role']
        }
      }
    },
    async request => {
      return services.talentReview.resendEvaluator(Object.assign({ tenantId: tenantIdOf(request) }, request.body));
    }
  );

  fastify.post(
    `${base}/project/remove-member`,
    {
      onRequest,
      schema: {
        'x-mcp-scenarios': ['人才盘点'],
        summary: '人才盘点-删除参与人（仅未开始项目；支持批量 memberIds）',
        body: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            memberId: { type: 'string' },
            memberIds: { type: 'array', items: { type: 'string' } }
          },
          required: ['id'],
          anyOf: [{ required: ['memberId'] }, { required: ['memberIds'] }]
        }
      }
    },
    async request => {
      return services.talentReview.removeMember(Object.assign({ tenantId: tenantIdOf(request) }, request.body));
    }
  );

  const performanceFileBody = {
    type: 'object',
    required: ['id', 'file'],
    properties: {
      id: { type: 'string', description: '项目 id' },
      file: {
        type: 'object',
        additionalProperties: true,
        description: 'Excel：{ contentBase64, filename? }'
      },
      scoreScale: { type: 'string', description: '5 或 100' }
    }
  };

  const performancePreviewBody = {
    type: 'object',
    required: ['file'],
    properties: {
      id: { type: 'string', description: '项目 id（可选；创建前仅本地解析预览）' },
      file: {
        type: 'object',
        additionalProperties: true,
        description: 'Excel：{ contentBase64, filename? }'
      },
      scoreScale: { type: 'string', description: '5 或 100' }
    }
  };

  fastify.post(
    `${base}/project/performance-upload-preview`,
    {
      onRequest,
      schema: {
        'x-mcp-scenarios': ['人才盘点'],
        summary: '人才盘点-预览绩效 Excel（不落库）',
        body: performancePreviewBody
      }
    },
    async request => {
      return services.talentReview.performanceUploadPreview(Object.assign({ tenantId: tenantIdOf(request) }, request.body));
    }
  );

  fastify.post(
    `${base}/project/performance-upload`,
    {
      onRequest,
      schema: {
        'x-mcp-scenarios': ['人才盘点'],
        summary: '人才盘点-导入绩效 Excel',
        body: performanceFileBody
      }
    },
    async request => {
      return services.talentReview.performanceUpload(Object.assign({ tenantId: tenantIdOf(request) }, request.body));
    }
  );

  fastify.get(
    `${base}/project/export-performance-template`,
    {
      onRequest,
      schema: {
        summary: '人才盘点-下载绩效上传模版（base64；无 id 时空白模版）',
        query: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            scoreScale: { type: 'string' },
            locale: { type: 'string' }
          }
        }
      }
    },
    async request => {
      return services.talentReview.exportPerformanceTemplate(Object.assign({ tenantId: tenantIdOf(request) }, request.query));
    }
  );

  fastify.get(
    `${base}/project/performance-list`,
    {
      onRequest,
      schema: {
        'x-mcp-scenarios': ['人才盘点'],
        summary: '人才盘点-项目已导入绩效列表',
        query: idQuery
      }
    },
    async request => {
      return services.talentReview.performanceList({ tenantId: tenantIdOf(request), id: request.query.id });
    }
  );

  fastify.post(
    `${base}/project/performance-save`,
    {
      onRequest,
      schema: {
        'x-mcp-scenarios': ['人才盘点'],
        summary: '人才盘点-单人修改绩效',
        body: {
          type: 'object',
          required: ['id', 'memberId', 'totalScore'],
          properties: {
            id: { type: 'string' },
            memberId: { type: 'string' },
            totalScore: { anyOf: [{ type: 'number' }, { type: 'string' }] },
            scoreScale: { type: 'string' }
          }
        }
      }
    },
    async request => {
      return services.talentReview.performanceSave(Object.assign({ tenantId: tenantIdOf(request) }, request.body));
    }
  );
});
