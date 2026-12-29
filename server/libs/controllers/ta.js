const fp = require('fastify-plugin');

module.exports = fp(async (fastify, options) => {
  const { services } = fastify[options.name];
  const { authenticate } = fastify.account;
  const { authenticate: tenantAuthenticate } = fastify.tenant;
  const onRequest = [authenticate.user, tenantAuthenticate.tenantUser];
  const base = `${options.prefix}/tenant/ta`;
  const tenantIdOf = request => request.tenantUserInfo.tenantId;
  const actorOf = request => request.tenantUserInfo?.name || request.userInfo?.name || '';
  const filterOf = query => {
    const raw = query?.filter;
    if (!raw) {
      return {};
    }
    if (typeof raw === 'string') {
      try {
        return JSON.parse(raw);
      } catch (e) {
        return {};
      }
    }
    return raw;
  };

  const idQuery = {
    type: 'object',
    properties: { id: { type: 'string' } },
    required: ['id']
  };

  fastify.get(`${base}/setting`, { onRequest, schema: { summary: 'TA-AI面试配置状态' } }, async request => {
    return services.ta.settingGuide({ tenantId: tenantIdOf(request) });
  });

  fastify.get(`${base}/job/kpis`, { onRequest, schema: { summary: 'TA-职位列表 KPI' } }, async request => {
    return services.ta.jobKpis({ tenantId: tenantIdOf(request) });
  });

  fastify.get(`${base}/job/list`, { onRequest, schema: { summary: 'TA-职位列表' } }, async request => {
    return services.ta.listJobs(Object.assign({ tenantId: tenantIdOf(request) }, request.query, { filter: filterOf(request.query) }));
  });

  fastify.get(`${base}/job/detail`, { onRequest, schema: { summary: 'TA-职位详情', query: idQuery } }, async request => {
    return services.ta.jobDetail({ tenantId: tenantIdOf(request), id: request.query.id });
  });

  fastify.post(`${base}/job/create`, { onRequest, schema: { summary: 'TA-创建职位草稿' } }, async request => {
    return services.ta.createJob({ tenantId: tenantIdOf(request), data: request.body || {} });
  });

  fastify.post(`${base}/job/save`, { onRequest, schema: { summary: 'TA-保存职位' } }, async request => {
    return services.ta.saveJob({ tenantId: tenantIdOf(request), data: request.body || {} });
  });

  fastify.post(`${base}/job/parse-jd`, { onRequest, schema: { summary: 'TA-解析 JD' } }, async request => {
    return services.ta.parseJd(request.body || {});
  });

  fastify.post(`${base}/job/activate`, { onRequest, schema: { summary: 'TA-开启职位并绑定 AI 面试项目', body: idQuery } }, async request => {
    return services.ta.activateJob({ tenantId: tenantIdOf(request), id: request.body.id });
  });

  fastify.post(`${base}/job/close`, { onRequest, schema: { summary: 'TA-关闭职位', body: idQuery } }, async request => {
    return services.ta.closeJob({ tenantId: tenantIdOf(request), id: request.body.id });
  });

  fastify.get(`${base}/job/pipeline`, { onRequest, schema: { summary: 'TA-职位 Pipeline', query: idQuery } }, async request => {
    return services.ta.pipelineBoard({ tenantId: tenantIdOf(request), jobId: request.query.id });
  });

  fastify.get(
    `${base}/job/pipeline/column`,
    {
      onRequest,
      schema: {
        summary: 'TA-职位 Pipeline 单列分页',
        query: { type: 'object', properties: { id: { type: 'string' }, stage: { type: 'string' }, currentPage: { type: 'number', default: 1 } }, required: ['id', 'stage'] }
      }
    },
    async request => {
      return services.ta.pipelineColumn({ tenantId: tenantIdOf(request), jobId: request.query.id, stage: request.query.stage, currentPage: request.query.currentPage });
    }
  );

  fastify.get(`${base}/job/insights`, { onRequest, schema: { summary: 'TA-职位 Insights', query: idQuery } }, async request => {
    return services.ta.jobInsights({ tenantId: tenantIdOf(request), jobId: request.query.id });
  });

  fastify.get(`${base}/job/questions`, { onRequest, schema: { summary: 'TA-职位 AI 面试题目', query: idQuery } }, async request => {
    return services.ta.listJobQuestions({ tenantId: tenantIdOf(request), id: request.query.id });
  });

  fastify.get(`${base}/insights`, { onRequest, schema: { summary: 'TA-模块 Insights' } }, async request => {
    return services.ta.moduleInsights({ tenantId: tenantIdOf(request) });
  });

  fastify.post(`${base}/parse-resume`, { onRequest, schema: { summary: 'TA-解析简历', body: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } } }, async request => {
    return services.ta.parseResume({ id: request.body.id });
  });

  fastify.post(`${base}/invite`, { onRequest, schema: { summary: 'TA-添加候选人' } }, async request => {
    return services.ta.inviteCandidate(Object.assign({ tenantId: tenantIdOf(request), actor: actorOf(request) }, request.body || {}));
  });

  const batchItem = {
    type: 'object',
    properties: {
      key: { type: 'string' },
      name: { type: 'string' },
      email: { type: 'string' },
      phone: { type: 'string' },
      resumeFileId: { type: 'string' },
      resume: { type: 'object', additionalProperties: true },
      applicationId: { type: 'string' }
    }
  };
  const batchBody = properties => ({
    type: 'object',
    properties: Object.assign({ jobId: { type: 'string' }, items: { type: 'array', maxItems: 200, items: batchItem } }, properties),
    required: ['jobId', 'items']
  });

  fastify.post(`${base}/invite/batch`, { onRequest, schema: { summary: 'TA-批量投递', body: batchBody({ sendInvite: { type: 'boolean', default: true }, expires: { type: 'string' } }) } }, async request => {
    return services.ta.batchInvite(Object.assign({}, request.body, { tenantId: tenantIdOf(request), actor: actorOf(request) }));
  });

  fastify.post(`${base}/invite/batch/check`, { onRequest, schema: { summary: 'TA-批量投递前查重', body: batchBody() } }, async request => {
    return services.ta.checkBatchInvite(Object.assign({}, request.body, { tenantId: tenantIdOf(request) }));
  });

  fastify.post(
    `${base}/invite/batch/parse`,
    { onRequest, schema: { summary: 'TA-批量投递解析单份简历', body: { type: 'object', properties: { id: { type: 'string' }, force: { type: 'boolean', default: false } }, required: ['id'] } } },
    async request => {
      return services.ta.parseBatchResume({ id: request.body.id, force: request.body.force });
    }
  );

  fastify.get(`${base}/invite/list`, { onRequest, schema: { summary: 'TA-邀请记录' } }, async request => {
    return services.ta.listInvites(Object.assign({ tenantId: tenantIdOf(request) }, request.query));
  });

  const inviteBody = { type: 'object', properties: { id: { type: 'string' }, expires: { type: 'string', format: 'date-time' } }, required: ['id', 'expires'] };

  fastify.post(`${base}/application/invite`, { onRequest, schema: { summary: 'TA-给流程中的候选人发邀请', body: inviteBody } }, async request => {
    return services.ta.inviteApplication({ tenantId: tenantIdOf(request), id: request.body.id, expires: request.body.expires, actor: actorOf(request) });
  });

  fastify.post(`${base}/invite/resend`, { onRequest, schema: { summary: 'TA-重发邀请', body: inviteBody } }, async request => {
    return services.ta.resendInvite({ tenantId: tenantIdOf(request), id: request.body.id, expires: request.body.expires });
  });

  fastify.post(`${base}/invite/expires`, { onRequest, schema: { summary: 'TA-修改邀请截止', body: inviteBody } }, async request => {
    return services.ta.modifyInviteExpires(Object.assign({ tenantId: tenantIdOf(request) }, request.body || {}));
  });

  fastify.post(`${base}/invite/cancel`, { onRequest, schema: { summary: 'TA-作废 AI 面试邀请', body: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } } }, async request => {
    return services.ta.cancelInvite({ tenantId: tenantIdOf(request), id: request.body.id, actor: actorOf(request) });
  });

  fastify.get(`${base}/application/list`, { onRequest, schema: { summary: 'TA-候选人投递列表' } }, async request => {
    return services.ta.listApplications(Object.assign({ tenantId: tenantIdOf(request) }, request.query, { filter: filterOf(request.query) }));
  });

  fastify.get(`${base}/application/detail`, { onRequest, schema: { summary: 'TA-候选人详情', query: idQuery } }, async request => {
    return services.ta.applicationDetail({ tenantId: tenantIdOf(request), id: request.query.id });
  });

  fastify.post(`${base}/application/resume`, { onRequest, schema: { summary: 'TA-保存标准简历' } }, async request => {
    return services.ta.saveApplicationResume(Object.assign({ tenantId: tenantIdOf(request) }, request.body || {}));
  });

  fastify.post(`${base}/application/advance`, { onRequest, schema: { summary: 'TA-推进阶段' } }, async request => {
    return services.ta.advanceApplication(Object.assign({ tenantId: tenantIdOf(request), actor: actorOf(request) }, request.body || {}));
  });

  fastify.post(`${base}/application/archive`, { onRequest, schema: { summary: 'TA-归档候选人' } }, async request => {
    return services.ta.archiveApplication(Object.assign({ tenantId: tenantIdOf(request), actor: actorOf(request) }, request.body || {}));
  });

  fastify.post(`${base}/application/flag/remove`, { onRequest, schema: { summary: 'TA-删除标记', body: { type: 'object', properties: { id: { type: 'string' }, key: { type: 'string' } }, required: ['id', 'key'] } } }, async request =>
    services.ta.removeFlag({ tenantId: tenantIdOf(request), id: request.body.id, key: request.body.key })
  );

  fastify.post(`${base}/application/note`, { onRequest, schema: { summary: 'TA-添加备注' } }, async request => {
    return services.ta.addNote(Object.assign({ tenantId: tenantIdOf(request), author: actorOf(request) }, request.body || {}));
  });

  fastify.post(
    `${base}/note/update`,
    { onRequest, schema: { summary: 'TA-修改备注', body: { type: 'object', properties: { id: { type: 'string' }, content: { type: 'string', minLength: 1 } }, required: ['id', 'content'] } } },
    async request => services.ta.updateNote({ tenantId: tenantIdOf(request), id: request.body.id, content: request.body.content })
  );

  fastify.post(`${base}/note/remove`, { onRequest, schema: { summary: 'TA-删除备注', body: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } } }, async request =>
    services.ta.removeNote({ tenantId: tenantIdOf(request), id: request.body.id })
  );

  fastify.get(`${base}/application/report`, { onRequest, schema: { summary: 'TA-AI 面试报告', query: idQuery } }, async request => {
    return services.ta.interviewReport({ tenantId: tenantIdOf(request), id: request.query.id });
  });

  fastify.post(
    `${base}/application/interview/schedule`,
    {
      onRequest,
      schema: {
        summary: 'TA-安排人工面试并邀请候选人',
        body: {
          type: 'object',
          properties: {
            id: { type: 'string', description: '投递 ID' },
            startAt: { type: 'string' },
            endAt: { type: 'string' },
            type: { type: 'string', enum: ['onsite', 'remote'] },
            address: { type: 'string', description: '现场面试地址' },
            link: { type: 'string', description: '远程面试链接' },
            subject: { type: 'string', description: '仅本次使用的邀请主题' },
            html: { type: 'string', description: '仅本次使用的邀请正文' }
          },
          required: ['id', 'startAt', 'endAt', 'type']
        }
      }
    },
    async request => services.taInterview.schedule(Object.assign({}, request.body, { tenantId: tenantIdOf(request), actor: actorOf(request) }))
  );

  fastify.post(
    `${base}/application/interview/resend`,
    {
      onRequest,
      schema: {
        summary: 'TA-重发人工面试邀请邮件',
        body: {
          type: 'object',
          properties: { id: { type: 'string', description: '面试安排 ID' } },
          required: ['id']
        }
      }
    },
    async request => services.taInterview.resendInvitation({ tenantId: tenantIdOf(request), id: request.body.id })
  );

  fastify.post(
    `${base}/application/interview/feedback`,
    {
      onRequest,
      schema: {
        summary: 'TA-填写人工面试反馈',
        body: {
          type: 'object',
          properties: { id: { type: 'string', description: '面试安排 ID' }, result: { type: 'string' }, rating: { type: 'number' }, content: { type: 'string' } },
          required: ['id', 'result', 'content']
        }
      }
    },
    async request => services.taInterview.saveFeedback(Object.assign({}, request.body, { tenantId: tenantIdOf(request), actor: actorOf(request) }))
  );

  fastify.post(
    `${base}/application/interview/feedback-request`,
    {
      onRequest,
      schema: {
        summary: 'TA-发送人工面试反馈填写链接',
        body: {
          type: 'object',
          properties: { id: { type: 'string', description: '面试安排 ID' }, email: { type: 'string' }, userId: { type: 'string', description: '租户用户 ID，与 email 二选一' } },
          required: ['id']
        }
      }
    },
    async request => services.taInterview.requestFeedback(Object.assign({}, request.body, { tenantId: tenantIdOf(request) }))
  );

  const stringBody = (summary, keys, properties) => ({ summary, body: { type: 'object', properties: Object.assign(Object.fromEntries(keys.map(key => [key, { type: 'string' }])), properties), required: keys } });
  const offerValues = { values: { type: 'object', additionalProperties: { type: 'string' }, description: 'Offer 填写项，日期为 YYYY-MM-DD' } };

  fastify.post(`${base}/application/offer`, { onRequest, schema: stringBody('TA-发送 Offer', ['id', 'templateId'], Object.assign({ email: { type: 'string', description: '收件邮箱，默认候选人邮箱' } }, offerValues)) }, async request => {
    return services.ta.sendOffer({ tenantId: tenantIdOf(request), id: request.body.id, templateId: request.body.templateId, values: request.body.values, email: request.body.email, actor: actorOf(request) });
  });

  fastify.get(`${base}/offer-template/list`, { onRequest, schema: { summary: 'TA-Offer 模版列表' } }, async request => services.taOffer.list({ tenantId: tenantIdOf(request) }));

  fastify.get(`${base}/offer-template/starter`, { onRequest, schema: { summary: 'TA-新建 Offer 模版的起始内容' } }, async request => services.taOffer.starter({ tenantId: tenantIdOf(request), language: request.query.language }));

  fastify.get(`${base}/offer-template/values`, { onRequest, schema: { summary: 'TA-Offer 填写项初始值', query: { type: 'object', properties: { applicationId: { type: 'string' } }, required: ['applicationId'] } } }, async request =>
    services.taOffer.initialValues({ tenantId: tenantIdOf(request), applicationId: request.query.applicationId })
  );

  fastify.post(`${base}/offer-template/preview`, { onRequest, schema: stringBody('TA-按候选人预览 Offer', ['id', 'applicationId'], offerValues) }, async request =>
    services.taOffer.preview(Object.assign({}, request.body, { tenantId: tenantIdOf(request) }))
  );

  fastify.post(`${base}/offer-template/create`, { onRequest, schema: stringBody('TA-添加 Offer 模版并保存为 .live', ['name', 'subject', 'html']) }, async request =>
    services.taOffer.create(Object.assign({}, request.body, { tenantId: tenantIdOf(request), author: actorOf(request) }))
  );

  fastify.post(`${base}/offer-template/upload`, { onRequest, schema: stringBody('TA-上传 .live 格式的 Offer 模版', ['fileId', 'filename']) }, async request =>
    services.taOffer.upload(Object.assign({}, request.body, { tenantId: tenantIdOf(request), author: actorOf(request) }))
  );

  fastify.post(`${base}/application/hire`, { onRequest, schema: { summary: 'TA-标记 Hired' } }, async request => {
    return services.ta.markHired({ tenantId: tenantIdOf(request), id: request.body.id, actor: actorOf(request) });
  });

  fastify.get(`${base}/channel/list`, { onRequest, schema: { summary: 'TA-渠道列表', query: { type: 'object', properties: { jobId: { type: 'string' } }, required: ['jobId'] } } }, async request => {
    return services.ta.listChannels({ tenantId: tenantIdOf(request), jobId: request.query.jobId });
  });

  fastify.post(`${base}/channel/save`, { onRequest, schema: { summary: 'TA-保存渠道' } }, async request => {
    const body = request.body || {};
    return services.ta.saveChannel({ tenantId: tenantIdOf(request), jobId: body.jobId, data: body.data || body });
  });

  fastify.post(`${base}/channel/seek`, { onRequest, schema: { summary: 'TA-Seek 发布状态' } }, async request => {
    return services.ta.publishSeek(Object.assign({ tenantId: tenantIdOf(request) }, request.body || {}));
  });

  fastify.get(`${base}/model/list`, { onRequest, schema: { summary: 'TA-只读模型列表' } }, async request => {
    return services.ta.listModels(Object.assign({ tenantId: tenantIdOf(request) }, request.query, { filter: filterOf(request.query) }));
  });

  fastify.get(
    `${base}/model/detail`,
    {
      onRequest,
      schema: {
        summary: 'TA-只读模型详情',
        query: {
          type: 'object',
          properties: { id: { type: 'string' }, digitalId: { type: 'string' } },
          required: ['id']
        }
      }
    },
    async request => {
      return services.ta.modelDetail({ tenantId: tenantIdOf(request), id: request.query.id, digitalId: request.query.digitalId });
    }
  );

  fastify.get(
    `${base}/model/questions`,
    {
      onRequest,
      schema: {
        summary: 'TA-模型题目分页',
        query: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            digitalId: { type: 'string' },
            keyword: { type: 'string' },
            currentPage: { type: 'number' },
            perPage: { type: 'number' }
          },
          required: ['id']
        }
      }
    },
    async request => {
      const filter = filterOf(request.query);
      return services.ta.modelQuestions(
        Object.assign({ tenantId: tenantIdOf(request) }, request.query, {
          keyword: request.query.keyword || filter.keyword
        })
      );
    }
  );

  fastify.get(
    `${base}/model/preview`,
    {
      onRequest,
      schema: {
        summary: 'TA-模型题目预览数据',
        query: {
          type: 'object',
          properties: { id: { type: 'string' }, digitalId: { type: 'string' } },
          required: ['id']
        }
      }
    },
    async request => {
      const tenantId = tenantIdOf(request);
      const [preview, context] = await Promise.all([services.ta.previewQuestions({ tenantId, id: request.query.id, digitalId: request.query.digitalId }), services.ta.previewContext({ tenantId })]);
      return Object.assign({}, preview, context);
    }
  );

  fastify.get(`${base}/mail-template`, { onRequest, schema: { summary: 'TA-人工面试邀请邮件模板' } }, async request => {
    return services.ta.humanInterviewTemplate({ tenantId: tenantIdOf(request), language: request.query.language });
  });

  fastify.get(
    `${base}/digital/list`,
    {
      onRequest,
      schema: {
        summary: 'TA-数字人列表',
        query: { type: 'object', properties: { withMedia: { type: 'boolean', description: '是否返回头像与预览视频地址' } } }
      }
    },
    async request => {
      const params = { tenantId: tenantIdOf(request) };
      return request.query.withMedia ? services.ta.listDigitalsWithMedia(params) : services.ta.listDigitals(params);
    }
  );

  fastify.post(`${base}/sync`, { onRequest, schema: { summary: 'TA-同步面试状态' } }, async request => {
    return services.ta.syncAllInterviews();
  });
});
