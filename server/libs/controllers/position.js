const fp = require('fastify-plugin');

/** 岗位列表表头排序：节省时间 / AI 影响 / 更新时间 */
const positionListSortSchema = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      name: { type: 'string', enum: ['changeMagnitude', 'timeReleased', 'updatedAt'] },
      sort: { type: 'string', enum: ['ASC', 'DESC'] }
    }
  }
};

/** 技能/任务证据条目（洞察列表 contentItems；写入 task.detail.contentItems） */
const positionEvidenceItemSchema = {
  type: 'object',
  properties: {
    title: { type: 'string', description: '证据标题，如「业务数字化规划（当前）」' },
    description: { type: 'string', description: '证据正文说明' },
    source: { type: 'string', description: '来源，如岗位描述 / 任职要求 / 发展目标' }
  }
};

const positionSkillItemSchema = {
  type: 'object',
  required: ['id', 'name', 'origin', 'importanceNow', 'importanceYear', 'change'],
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    origin: { type: 'string', enum: ['existing', 'new'] },
    importanceNow: { type: 'number', minimum: 1, maximum: 5 },
    importanceYear: { type: 'number', minimum: 1, maximum: 5 },
    value: {
      type: 'number',
      minimum: 0,
      maximum: 100,
      description: '任务价值（0–100），供「任务价值与投入」散点图 X 轴；缺省不画点'
    },
    investment: {
      type: 'number',
      minimum: 0,
      maximum: 100,
      description: '任务投入（0–100），供「任务价值与投入」散点图 Y 轴；缺省不画点'
    },
    change: {
      type: 'string',
      enum: ['must_build', 'ai_emerging', 'new', 'enhanced', 'stable', 'declining']
    },
    aiExposure: { type: 'string', enum: ['high', 'medium', 'low'] },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    activityGroup: {
      type: 'string',
      description: '活动分组，推导 tasks 时写入 activityGroup，如 A01 · 战略与规划'
    },
    jd: {
      type: 'array',
      default: [],
      items: positionEvidenceItemSchema,
      description: '旧版 JD 证据（会与 contentItems 合并展示）'
    },
    shockReport: {
      type: 'array',
      default: [],
      items: positionEvidenceItemSchema,
      description: '旧版冲击报告证据（会与 contentItems 合并展示）'
    },
    contentItems: {
      type: 'array',
      default: [],
      items: positionEvidenceItemSchema,
      description: '技能证据列表（洞察 Task 展开区）；注入时建议至少 2 条（当前/未来）'
    }
  }
};

const positionSkillSchema = {
  type: 'array',
  default: [],
  items: positionSkillItemSchema
};

/** 修改岗位：不能带 default，否则未传 skill/verdict 时 AJV 会注入 []/{} 把库里的分析数据盖掉 */
const positionSkillSchemaNoDefault = {
  type: 'array',
  items: positionSkillItemSchema
};

const positionVerdictSchema = {
  type: 'object',
  default: {},
  properties: {
    summary: { type: 'string' },
    today: { type: 'string' },
    future: { type: 'string' },
    futureLabel: { type: 'string' },
    aiEfficiencyGain: { type: ['number', 'string', 'null'] }
  }
};

const positionVerdictSchemaNoDefault = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    today: { type: 'string' },
    future: { type: 'string' },
    futureLabel: { type: 'string' },
    aiEfficiencyGain: { type: ['number', 'string', 'null'] }
  }
};

/** 注入 readiness：任务 detail（价值/投入散点 + 证据） */
const positionInjectTaskDetailSchema = {
  type: 'object',
  additionalProperties: true,
  properties: {
    value: {
      type: 'number',
      minimum: 0,
      maximum: 100,
      description: '任务价值 0–100（散点图 X）；与顶层 value 二选一，detail 优先'
    },
    investment: {
      type: 'number',
      minimum: 0,
      maximum: 100,
      description: '任务投入 0–100（散点图 Y）；与顶层 investment 二选一，detail 优先'
    },
    aiExposure: { type: 'string', enum: ['high', 'medium', 'low'] },
    contentItems: {
      type: 'array',
      items: positionEvidenceItemSchema,
      description: '任务证据（洞察列表展开）；也可用顶层 contentItems'
    },
    whyToday: { type: 'string', description: '为何今天重要（可与 contentItems[0] 对应）' },
    whyFuture: { type: 'string', description: '未来如何变化（可与 contentItems[1] 对应）' },
    citations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' }
        }
      },
      description: '引用来源标签列表'
    }
  }
};

/** 注入 readiness：岗位任务（与 replaceTasks 写入字段对齐） */
const positionInjectTaskItemSchema = {
  type: 'object',
  required: ['title'],
  properties: {
    activityGroup: { type: 'string', description: '活动分组，如 A01 · 战略与规划' },
    sortOrder: { type: 'number' },
    title: { type: 'string' },
    description: { type: 'string' },
    importanceNow: { type: 'number', minimum: 1, maximum: 5 },
    importanceFuture: { type: 'number', minimum: 1, maximum: 5 },
    value: {
      type: 'number',
      minimum: 0,
      maximum: 100,
      description: '任务价值 0–100；会写入 detail.value（若 detail 未带）'
    },
    investment: {
      type: 'number',
      minimum: 0,
      maximum: 100,
      description: '任务投入 0–100；会写入 detail.investment（若 detail 未带）'
    },
    changeTag: {
      type: 'string',
      enum: ['critical_to_build', 'ai_emerging', 'new', 'increasing', 'stable', 'decreasing']
    },
    change: {
      type: 'string',
      enum: ['must_build', 'ai_emerging', 'new', 'enhanced', 'stable', 'declining'],
      description: '技能侧 change；未传 changeTag 时可由服务端映射'
    },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    workforceAction: { type: 'string', enum: ['BUILD', 'MOVE', 'BUY', 'AUGMENT'] },
    aiExposure: { type: 'string', enum: ['high', 'medium', 'low'] },
    contentItems: {
      type: 'array',
      items: positionEvidenceItemSchema,
      description: '任务证据；会合并进 detail.contentItems'
    },
    detail: positionInjectTaskDetailSchema
  }
};

/** 注入 readiness：岗位展望 outlook */
const positionInjectOutlookSchema = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    drivesSuccessNow: { type: 'array', items: { type: 'string' } },
    howRoleChanging: { type: 'array', items: { type: 'string' } },
    aiImpact: { type: 'string' },
    aiEfficiencyGain: { type: ['number', 'string', 'null'] },
    impactScore: { type: ['number', 'null'] }
  }
};

/** 注入 readiness：人才策略卡 */
const positionInjectStrategyItemSchema = {
  type: 'object',
  required: ['action'],
  properties: {
    action: { type: 'string', enum: ['BUILD', 'MOVE', 'BUY', 'AUGMENT'] },
    title: { type: 'string' },
    detail: { type: 'string' },
    peopleCount: { type: ['number', 'null'] },
    score: { type: ['number', 'null'] },
    sortOrder: { type: 'number' }
  }
};

module.exports = fp(async (fastify, options) => {
  const { services } = fastify[options.name];
  const { authenticate: tenantAuthenticate } = fastify.tenant;
  const { authenticate } = fastify.account;

  fastify.get(
    `${options.prefix}/tenant/admin/position-list`,
    {
      onRequest: [authenticate.user, authenticate.admin],
      schema: {
        summary: '平台管理-租户岗位列表',
        query: {
          type: 'object',
          properties: {
            tenantId: {
              type: 'string'
            },
            filter: {
              type: 'object',
              default: {}
            },
            perPage: {
              type: 'number',
              default: 500
            },
            currentPage: {
              type: 'number',
              default: 1
            },
            sort: positionListSortSchema
          },
          required: ['tenantId']
        }
      }
    },
    async request => {
      const { tenantId, filter, perPage, currentPage, sort } = request.query;
      return services.position.list({ tenantId }, { filter, perPage, currentPage, sort });
    }
  );

  fastify.post(
    `${options.prefix}/tenant/admin/position-create`,
    {
      onRequest: [authenticate.user, authenticate.admin],
      schema: {
        summary: '平台管理-租户创建岗位',
        body: {
          type: 'object',
          properties: {
            tenantId: {
              type: 'string'
            },
            name: {
              type: 'string'
            },
            language: {
              type: 'string',
              enum: ['zh-CN', 'en-US'],
              default: 'zh-CN'
            },
            locationType: {
              type: 'string',
              enum: ['on-site', 'remote'],
              default: 'on-site'
            },
            tenantOrgId: {
              type: ['string', 'null']
            }
          },
          required: ['tenantId', 'name', 'tenantOrgId']
        }
      }
    },
    async request => {
      const { tenantId, ...body } = request.body;
      return services.position.create({ tenantId }, body);
    }
  );

  fastify.get(
    `${options.prefix}/tenant/position/list`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '职位列表',
        query: {
          type: 'object',
          properties: {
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
            },
            sort: positionListSortSchema
          }
        }
      }
    },
    async request => {
      return services.position.list(request.tenantUserInfo, request.query);
    }
  );

  fastify.get(
    `${options.prefix}/tenant/position/workforce-summary`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '人才队伍就绪度岗位汇总 KPI'
      }
    },
    async request => {
      return services.workforce.workforceSummary(request.tenantUserInfo);
    }
  );

  fastify.get(
    `${options.prefix}/tenant/position/workforce-ai-mix`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: 'Workforce Readiness 任务 AI 构成与产能释放统计',
        query: {
          type: 'object',
          properties: {
            tenantOrgIds: { type: 'string', description: '组织部门 id，逗号分隔，含下级部门' },
            assessmentStatus: { type: 'string', description: 'readiness 评估状态，逗号分隔，默认 completed（不看职位 status）' }
          }
        }
      }
    },
    async request => {
      return services.workforce.workforceAiMix(request.tenantUserInfo, request.query);
    }
  );

  fastify.get(
    `${options.prefix}/tenant/position/priority-actions`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '总览优先行动：按 workforce_strategy.score 降序取最高 N 条',
        query: {
          type: 'object',
          properties: {
            limit: { type: 'integer', description: '条数，默认 6' },
            assessmentStatus: { type: 'string', description: 'readiness 评估状态，逗号分隔，默认 completed（不看职位 status）' }
          }
        }
      }
    },
    async request => {
      return services.workforce.priorityActions(request.tenantUserInfo, request.query);
    }
  );

  fastify.get(
    `${options.prefix}/tenant/position/tasks`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '岗位任务列表',
        query: {
          type: 'object',
          properties: {
            positionId: { type: 'string' },
            changeTag: { type: 'string' },
            activityGroup: { type: 'string' },
            confidence: { type: 'string' }
          },
          required: ['positionId']
        }
      }
    },
    async request => services.workforce.listTasks(request.tenantUserInfo, request.query)
  );

  fastify.get(
    `${options.prefix}/tenant/position/task-readiness`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '员工任务就绪',
        query: {
          type: 'object',
          properties: {
            positionId: { type: 'string' },
            employeeId: { type: 'string' },
            status: { type: 'string' },
            activityGroup: { type: 'string' }
          },
          required: ['positionId', 'employeeId']
        }
      }
    },
    async request => services.workforce.getTaskReadiness(request.tenantUserInfo, request.query)
  );

  fastify.post(
    `${options.prefix}/tenant/position/task-readiness/replace`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '写入员工任务就绪',
        body: {
          type: 'object',
          properties: {
            positionId: { type: 'string' },
            employeeId: { type: 'string' },
            rows: { type: 'array' }
          },
          required: ['positionId', 'employeeId']
        }
      }
    },
    async request => services.workforce.replaceTaskReadiness(request.tenantUserInfo, request.body)
  );

  fastify.get(
    `${options.prefix}/tenant/position/detail`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '职位详情',
        query: {
          type: 'object',
          properties: {
            id: {
              type: 'string'
            }
          },
          required: ['id']
        }
      }
    },
    async request => {
      return services.position.detail(request.tenantUserInfo, request.query);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/position/create`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '添加职位',
        body: {
          type: 'object',
          properties: {
            name: {
              type: 'string'
            },
            description: {
              type: 'string',
              default: ''
            },
            requirement: {
              type: 'string',
              default: ''
            },
            developmentGoal: {
              type: 'string',
              default: ''
            },
            language: {
              type: 'string',
              enum: ['zh-CN', 'en-US']
            },
            locationType: {
              type: 'string',
              enum: ['on-site', 'remote']
            },
            location: {
              type: 'array',
              default: []
            },
            capacity: {
              type: 'string',
              default: ''
            },
            salary: {
              type: 'object',
              default: {}
            },
            skill: positionSkillSchema,
            verdict: positionVerdictSchema,
            tenantOrgId: {
              type: ['string', 'null']
            },
            status: {
              type: 'string',
              enum: ['draft', 'published', 'closed'],
              default: 'draft'
            }
          },
          // 与前端一致：仅名称 + 组织部门必填；language / locationType 选填（服务端有默认值）
          required: ['name', 'tenantOrgId']
        }
      }
    },
    async request => {
      return services.position.create(request.tenantUserInfo, request.body);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/position/save`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '修改职位信息',
        // 同 skill/verdict：这里任何字段都不能带 default，否则未传时 AJV 注入空值会把库里的内容盖掉
        body: {
          type: 'object',
          properties: {
            id: {
              type: 'string'
            },
            name: {
              type: 'string'
            },
            description: {
              type: 'string'
            },
            requirement: {
              type: 'string'
            },
            developmentGoal: {
              type: 'string'
            },
            language: {
              type: 'string',
              enum: ['zh-CN', 'en-US']
            },
            locationType: {
              type: 'string',
              enum: ['on-site', 'remote']
            },
            location: {
              type: 'array'
            },
            capacity: {
              type: 'string'
            },
            salary: {
              type: 'object'
            },
            skill: positionSkillSchemaNoDefault,
            verdict: positionVerdictSchemaNoDefault,
            tenantOrgId: {
              type: ['string', 'null']
            }
          },
          required: ['id']
        }
      }
    },
    async request => {
      await services.position.save(request.tenantUserInfo, request.body);
      return {};
    }
  );

  fastify.post(
    `${options.prefix}/tenant/position/set-status`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '修改职位状态。设为 published 时异步计算该岗位与其它已发布岗位的相似度',
        body: {
          type: 'object',
          properties: {
            id: {
              type: 'string'
            },
            status: {
              type: 'string',
              enum: ['draft', 'published', 'closed']
            }
          },
          required: ['id', 'status']
        }
      }
    },
    async request => {
      await services.position.setStatus(request.tenantUserInfo, request.body);
      return {};
    }
  );

  fastify.post(
    `${options.prefix}/tenant/position/remove`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '删除职位',
        body: {
          type: 'object',
          properties: {
            id: {
              type: 'string'
            }
          },
          required: ['id']
        }
      }
    },
    async request => {
      await services.position.remove(request.tenantUserInfo, request.body);
      return {};
    }
  );

  fastify.get(
    `${options.prefix}/tenant/position/skill-analysis-detail`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '岗位内员工技能分析详情',
        query: {
          type: 'object',
          properties: {
            positionId: { type: 'string' },
            employeeId: { type: 'string' }
          },
          required: ['positionId', 'employeeId']
        }
      }
    },
    async request => {
      return services.position.skillAnalysisDetail(request.tenantUserInfo, request.query);
    }
  );

  fastify.get(
    `${options.prefix}/tenant/position/similarity-edges`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '岗位相似度边列表（组织重设计）',
        query: {
          type: 'object',
          properties: {
            positionId: { type: 'string' }
          },
          required: ['positionId']
        }
      }
    },
    async request => {
      return services.position.similarityEdges(request.tenantUserInfo, request.query);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/position/skill-analysis-save`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '保存岗位内员工技能分析',
        body: {
          type: 'object',
          properties: {
            positionId: { type: 'string' },
            employeeId: { type: 'string' },
            readiness: { type: ['number', 'null'] },
            summary: { type: 'string', default: '' },
            metrics: {
              type: 'object',
              default: {},
              properties: {
                criticalGaps: { type: 'number' },
                atOrAbove: { type: 'number' },
                monthsToClose: { type: ['number', 'null'] }
              }
            },
            skills: {
              type: 'array',
              default: [],
              description: '个人技能行；evidence 为个人证据（字符串或多条 {source,title,summary}）',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  name: { type: 'string' },
                  current: { type: 'number', minimum: 0, maximum: 5 },
                  required: { type: 'number', minimum: 0, maximum: 5 },
                  status: {
                    type: 'string',
                    enum: ['critical', 'gap', 'onTarget', 'above', 'unknown'],
                    description: '缺口状态'
                  },
                  confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
                  evidence: {
                    description:
                      '个人证据。推荐 string；也支持对象数组（服务端会规范为 [{ source, title, summary }]）',
                    type: ['string', 'array', 'object'],
                    items: {
                      type: 'object',
                      properties: {
                        source: { type: 'string' },
                        title: { type: 'string' },
                        summary: { type: 'string' },
                        description: { type: 'string' }
                      }
                    }
                  }
                }
              }
            },
            priorityGaps: {
              type: 'array',
              default: [],
              description: '优先差距列表',
              items: {
                type: 'object',
                properties: {
                  rank: { type: 'number' },
                  title: { type: 'string' },
                  description: { type: 'string' },
                  current: { type: 'number' },
                  required: { type: 'number' }
                }
              }
            },
            keySkillGaps: {
              type: 'array',
              description:
                '关键技能变化：[{ rank, category: tool|action|knowledge, name, skillNow[], skillFuture, evolution[], score, primaryTask, alsoOnTasks[] }]',
              items: {
                type: 'object',
                properties: {
                  rank: { type: 'number' },
                  category: { type: 'string', enum: ['tool', 'action', 'knowledge'] },
                  name: { type: 'string', description: '与 skillFuture 同义' },
                  skillNow: { type: 'array', items: { type: 'string' }, description: '当前技能；新增技能传 []' },
                  skillFuture: { type: 'string' },
                  evolution: { type: 'array', items: { type: 'string' }, description: '如「A → B」或「（新增）→ B」' },
                  score: { type: 'number', description: '优先分，越高越关键' },
                  primaryTask: { type: 'string' },
                  alsoOnTasks: { type: 'array', items: { type: 'string' } }
                }
              }
            },
            developmentPlan: {
              type: ['object', 'null'],
              default: null,
              description: '发展计划，如 { horizons: [{ label, actions: string[] }] }'
            }
          },
          required: ['positionId', 'employeeId']
        }
      }
    },
    async request => {
      return services.position.skillAnalysisSave(request.tenantUserInfo, request.body);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/admin/position-inject-readiness`,
    {
      onRequest: [authenticate.user, authenticate.admin],
      schema: {
        summary:
          '平台管理-一次性注入岗位 readiness 写回数据。与 ReadinessRoleApply 同源：workforce.replaceTasks(skill/tasks/outlook/workforceStrategy) + 可选 position.skillAnalysisSave(persons) + markAnalysisCompleted。注入后 assessmentStatus=completed，若原为已发布则收回草稿，不计算岗位相似度；用户在列表点击发布后才计算。参数即写回字段，不做本地合成。',
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            tenantId: {
              type: 'string',
              description: '目标租户 ID（平台管理员必填）'
            },
            positionId: {
              type: 'string',
              description: '目标岗位 ID；写回后标记 assessmentStatus=completed'
            },
            skill: {
              ...positionSkillSchemaNoDefault,
              description: '同 replaceTasks.skill（就绪度 forecast→buildRoleSkills）'
            },
            tasks: {
              type: 'array',
              minItems: 1,
              items: positionInjectTaskItemSchema,
              description: '同 replaceTasks.tasks（就绪度 forecast→buildPositionTasks）；detail.value/investment 供散点图'
            },
            outlook: {
              ...positionInjectOutlookSchema,
              description: '同 replaceTasks.outlook（就绪度 role_report→buildPositionOutlook）；impactScore 供岗位影响总览'
            },
            workforceStrategy: {
              type: 'array',
              items: positionInjectStrategyItemSchema,
              description: '同 replaceTasks.workforceStrategy（buildRoleStrategies）'
            },
            verdict: {
              ...positionVerdictSchemaNoDefault,
              description: '可选，额外写入 position.verdict（replaceTasks 不写此字段）'
            },
            manager: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string' },
                email: { type: 'string' },
                employeeId: { type: 'string' }
              },
              description: '可选，写 position.options 经理信息（与 ReadinessRoleApply 一致）'
            },
            persons: {
              type: 'array',
              description: '可选，挂岗员工个人就绪度；逐条调用 position.skillAnalysisSave（replaceReadiness=true）',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['employeeId'],
                properties: {
                  employeeId: { type: 'string' },
                  readiness: { type: 'number' },
                  summary: { type: 'string' },
                  metrics: { type: 'object', additionalProperties: true },
                  skills: { type: 'array', items: { type: 'object', additionalProperties: true } },
                  priorityGaps: { type: 'array', items: { type: 'object', additionalProperties: true } },
                  keySkillGaps: { type: 'array', items: { type: 'object', additionalProperties: true } },
                  developmentPlan: { type: ['object', 'null'], additionalProperties: true }
                }
              }
            }
          },
          required: ['tenantId', 'positionId', 'skill', 'tasks']
        }
      }
    },
    async request => {
      const { tenantId, ...body } = request.body || {};
      return services.workforce.injectReadiness({ tenantId: String(tenantId) }, body);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/position/start-readiness`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '启动 / 重建岗位就绪度流程（选定经理与员工）',
        body: {
          type: 'object',
          properties: {
            positionId: { type: 'string' },
            roleName: { type: 'string' },
            jd: { type: 'string' },
            language: { type: 'string', enum: ['zh-CN', 'en-US'] },
            managerQuestionnaireLanguage: { type: 'string', enum: ['zh-CN', 'en-US'] },
            employeeQuestionnaireLanguage: { type: 'string', enum: ['zh-CN', 'en-US'] },
            reportLanguage: { type: 'string', enum: ['zh-CN', 'en-US'] },
            hasStaffQuestionnaire: { type: 'boolean' },
            managers: {
              type: 'array',
              items: { type: 'object', properties: { name: { type: 'string' }, tenantUserId: { type: 'string' }, email: { type: 'string' } } }
            },
            employees: {
              type: 'array',
              items: {
                type: 'object',
                properties: { name: { type: 'string' }, tenantUserId: { type: 'string' }, email: { type: 'string' }, employeeId: { type: 'string' } }
              }
            }
          },
          required: ['positionId']
        }
      }
    },
    async request => {
      const { tenantId, userId } = request.tenantUserInfo || {};
      return services.readiness.createRun({ tenantId, userId }, Object.assign({}, request.body, { positionId: String(request.body.positionId) }));
    }
  );

  fastify.post(
    `${options.prefix}/tenant/position/cancel-readiness`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '取消岗位就绪度分析（访谈进行中 → 待启动）',
        body: {
          type: 'object',
          properties: {
            positionId: { type: 'string' }
          },
          required: ['positionId']
        }
      }
    },
    async request => {
      const { tenantId } = request.tenantUserInfo || {};
      return services.readiness.cancelByPosition({ tenantId }, { positionId: String(request.body.positionId) });
    }
  );
});
