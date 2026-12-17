const fp = require('fastify-plugin');

module.exports = fp(async (fastify, options) => {
  const { services } = fastify[options.name];
  const { authenticate: tenantAuthenticate } = fastify.tenant;
  const { authenticate } = fastify.account;

  fastify.get(
    `${options.prefix}/tenant/employee/list`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '员工列表',
        query: {
          type: 'object',
          properties: {
            filter: {
              type: 'object',
              default: {}
            },
            positionId: {
              type: 'string'
            },
            perPage: {
              type: 'number',
              default: 20
            },
            currentPage: {
              type: 'number',
              default: 1
            },
            sort: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string', enum: ['readiness', 'profileCompletion', 'readinessUpdatedAt'] },
                  sort: { type: 'string', enum: ['ASC', 'DESC'] }
                }
              }
            }
          }
        }
      }
    },
    async request => {
      return services.employee.list(request.tenantUserInfo, request.query);
    }
  );

  fastify.get(
    `${options.prefix}/tenant/employee/select-people`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        'x-mcp-scenarios': ['员工档案'],
        summary: '组织选雇员（与邀请同源，含未分配部门）',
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
            }
          }
        }
      }
    },
    async request => {
      return services.employee.selectPeople(request.tenantUserInfo, request.query);
    }
  );

  fastify.get(
    `${options.prefix}/tenant/employee/workforce-people-summary`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '人员就绪度：对齐构成与评估进度汇总',
        query: {
          type: 'object',
          properties: {
            readinessPublished: { type: 'string', description: '传 1 时只统计 readiness 最新流程已完成任务发布的岗位上的人员，不看职位 status' }
          }
        }
      }
    },
    async request => {
      return services.workforce.workforcePeopleSummary(request.tenantUserInfo, request.query);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/employee/search`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '员工搜索（支持关键词、语义、向量等多种检索方式）',
        body: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: '查询文本（必填）'
            },
            highlightFields: {
              type: 'array',
              items: {
                type: 'string'
              },
              description: '高亮字段'
            },
            matchType: {
              type: 'string',
              description: '匹配类型'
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
          required: ['query']
        }
      }
    },
    async request => {
      return services.employee.search(request.tenantUserInfo, request.body);
    }
  );

  fastify.get(
    `${options.prefix}/tenant/employee/evidence`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '员工证据列表',
        query: {
          type: 'object',
          properties: {
            employeeId: { type: 'string' },
            sourceType: { type: 'string' },
            taskId: { type: 'string', description: '按岗位任务过滤（所用证据）' }
          },
          required: ['employeeId']
        }
      }
    },
    async request => services.workforce.listEvidence(request.tenantUserInfo, request.query)
  );

  fastify.post(
    `${options.prefix}/tenant/employee/evidence/save`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '保存员工证据',
        body: {
          type: 'object',
          properties: {
            employeeId: { type: 'string' },
            id: { type: 'string' },
            sourceType: { type: 'string' },
            title: { type: 'string' },
            summary: { type: 'string' },
            fileId: { type: 'string' },
            uri: { type: 'string' },
            confidence: { type: 'string' },
            taskIds: { type: 'array', items: { type: 'string' } }
          },
          required: ['employeeId']
        }
      }
    },
    async request => services.workforce.saveEvidence(request.tenantUserInfo, request.body)
  );

  fastify.post(
    `${options.prefix}/tenant/employee/evidence/replace-task`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '替换某任务下的所用证据',
        body: {
          type: 'object',
          properties: {
            employeeId: { type: 'string' },
            taskId: { type: 'string' },
            items: { type: 'array' }
          },
          required: ['employeeId', 'taskId']
        }
      }
    },
    async request => services.workforce.replaceTaskEvidence(request.tenantUserInfo, request.body)
  );

  fastify.post(
    `${options.prefix}/tenant/employee/evidence/remove`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '删除员工证据',
        body: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            employeeId: { type: 'string' }
          },
          required: ['id']
        }
      }
    },
    async request => services.workforce.removeEvidence(request.tenantUserInfo, request.body)
  );

  fastify.post(
    `${options.prefix}/tenant/employee/readiness-issue`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        tags: ['readiness'],
        summary: '未来任务就绪纠错反馈（It does not look right）',
        body: {
          type: 'object',
          properties: {
            employeeId: { type: 'string' },
            positionId: { type: 'string' },
            taskId: { type: 'string' },
            taskTitle: { type: 'string' },
            activityGroup: { type: 'string' },
            current: { type: 'number' },
            required: { type: 'number' },
            readinessStatus: { type: 'string' },
            confidence: { type: 'string' },
            reason: { type: 'string' },
            comment: { type: 'string' }
          },
          required: ['employeeId', 'reason']
        }
      }
    },
    async request => services.workforce.reportReadinessIssue(request.tenantUserInfo, request.body)
  );

  /** 平台 Admin：按租户查看/处理纠错反馈 */
  fastify.get(
    `${options.prefix}/tenant/admin/readiness-issue/list`,
    {
      onRequest: [authenticate.user, authenticate.admin],
      schema: {
        tags: ['readiness'],
        summary: '平台管理-纠错反馈列表',
        query: {
          type: 'object',
          properties: {
            tenantId: { type: 'string' },
            currentPage: { type: 'number', default: 1 },
            perPage: { type: 'number', default: 20 },
            filter: { type: 'object', default: {} }
          },
          required: ['tenantId']
        }
      }
    },
    async request => {
      const { tenantId, currentPage, perPage, filter } = request.query;
      return services.workforce.listReadinessIssues({ tenantId }, { currentPage, perPage, filter });
    }
  );

  fastify.get(
    `${options.prefix}/tenant/admin/readiness-issue/detail`,
    {
      onRequest: [authenticate.user, authenticate.admin],
      schema: {
        tags: ['readiness'],
        summary: '平台管理-纠错反馈详情',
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
    async request => {
      const { tenantId, id } = request.query;
      return services.workforce.getReadinessIssueDetail({ tenantId }, { id });
    }
  );

  fastify.post(
    `${options.prefix}/tenant/admin/readiness-issue/resolve`,
    {
      onRequest: [authenticate.user, authenticate.admin],
      schema: {
        tags: ['readiness'],
        summary: '平台管理-处理纠错反馈',
        body: {
          type: 'object',
          properties: {
            tenantId: { type: 'string' },
            id: { type: 'string' },
            status: { type: 'string' },
            resolveNote: { type: 'string' }
          },
          required: ['tenantId', 'id']
        }
      }
    },
    async request => {
      const { tenantId, ...body } = request.body;
      return services.workforce.resolveReadinessIssue({ tenantId, id: request.userInfo?.id }, body);
    }
  );

  fastify.get(
    `${options.prefix}/tenant/employee/detail`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '员工详情',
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
      return services.employee.detail(request.tenantUserInfo, request.query);
    }
  );

  fastify.get(
    `${options.prefix}/tenant/employee/my-detail`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '当前登录用户关联的员工档案详情'
      }
    },
    async request => {
      return services.employee.myDetail(request.tenantUserInfo);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/employee/create`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '添加员工',
        body: {
          type: 'object',
          properties: {
            name: {
              type: 'string'
            },
            nameEn: {
              type: 'string',
              default: ''
            },
            gender: {
              type: 'string',
              enum: ['M', 'F', 'N']
            },
            marital: {
              type: 'string',
              enum: ['Y', 'N']
            },
            description: {
              type: 'string',
              default: ''
            },
            birthday: {
              type: 'string',
              format: 'date-time'
            },
            email: {
              type: 'string',
              default: ''
            },
            personalEmail: {
              type: 'string',
              default: ''
            },
            phone: {
              type: 'string',
              default: ''
            },
            emergencyContact: {
              type: 'string',
              default: ''
            },
            emergencyPhone: {
              type: 'string',
              default: ''
            },
            city: {
              type: 'string',
              default: ''
            },
            address: {
              type: 'string',
              default: ''
            },
            major: {
              type: 'string',
              default: ''
            },
            collegeType: {
              type: 'string'
            },
            college: {
              type: 'string',
              default: ''
            },
            degree: {
              type: 'integer'
            },
            recruit: {
              type: 'string',
              default: ''
            },
            status: {
              type: 'string',
              enum: ['ACTIVE', 'RESIGN', 'STOP_SALARY', 'RETIRE', 'INTERN', 'PRE_EMPLOYEE'],
              default: 'ACTIVE'
            },
            hireDate: {
              type: 'string',
              format: 'date-time'
            },
            idType: {
              type: 'string',
              enum: ['ID_CARD', 'PASSPORT', 'OTHER']
            },
            idNumber: {
              type: 'string',
              default: ''
            },
            nationality: {
              type: 'string',
              default: ''
            },
            ethnicity: {
              type: 'string',
              default: ''
            },
            politicalStatus: {
              type: 'string',
              default: ''
            },
            resumes: {
              type: 'array',
              default: []
            },
            tenantOrgIds: {
              anyOf: [
                {
                  type: 'array',
                  items: {
                    type: 'string'
                  }
                },
                {
                  type: 'string'
                },
                {
                  type: 'null'
                }
              ],
              default: []
            },
            options: {
              type: 'object',
              default: {}
            }
          },
          required: ['name']
        }
      }
    },
    async request => {
      return services.employee.create(request.tenantUserInfo, request.body);
    }
  );

  fastify.get(
    `${options.prefix}/tenant/employee/import-template`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        'x-mcp-scenarios': ['员工档案'],
        summary: '下载员工 Excel 导入模板',
        query: {
          type: 'object',
          properties: {
            locale: {
              type: 'string'
            }
          }
        }
      }
    },
    async request => {
      return services.employee.importTemplate(request.query || {});
    }
  );

  fastify.post(
    `${options.prefix}/tenant/employee/import-preview`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        'x-mcp-scenarios': ['员工档案'],
        summary: '解析员工 Excel 并预览',
        body: {
          type: 'object',
          properties: {
            file: {
              type: 'object',
              properties: {
                contentBase64: { type: 'string' },
                filename: { type: 'string' }
              },
              required: ['contentBase64']
            }
          },
          required: ['file']
        }
      }
    },
    async request => {
      return services.employee.importPreview(request.tenantUserInfo, request.body);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/employee/import-batch`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        'x-mcp-scenarios': ['员工档案'],
        summary: '批量导入员工',
        body: {
          type: 'object',
          properties: {
            rows: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  rowNumber: { type: 'integer' },
                  name: { type: 'string' },
                  nameEn: { type: 'string' },
                  email: { type: 'string' },
                  phone: { type: 'string' },
                  gender: { type: 'string' },
                  status: { type: 'string' },
                  department: { type: 'string' },
                  position: { type: 'string' },
                  hireDate: { type: ['string', 'null'] },
                  tenantOrgIds: {
                    type: 'array',
                    items: { type: 'string' }
                  },
                  positionId: { type: ['string', 'null'] },
                  warning: { type: ['string', 'null'] },
                  error: { type: ['string', 'null'] }
                }
              }
            }
          },
          required: ['rows']
        }
      }
    },
    async request => {
      return services.employee.importBatch(request.tenantUserInfo, request.body);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/employee/save`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '修改员工信息',
        body: {
          type: 'object',
          properties: {
            id: {
              type: 'string'
            },
            name: {
              type: 'string'
            },
            nameEn: {
              type: 'string'
            },
            gender: {
              type: 'string',
              enum: ['M', 'F', 'N']
            },
            marital: {
              type: 'string',
              enum: ['Y', 'N']
            },
            description: {
              type: 'string'
            },
            birthday: {
              type: 'string',
              format: 'date-time'
            },
            email: {
              type: 'string'
            },
            personalEmail: {
              type: 'string'
            },
            phone: {
              type: 'string'
            },
            emergencyContact: {
              type: 'string'
            },
            emergencyPhone: {
              type: 'string'
            },
            city: {
              type: 'string'
            },
            address: {
              type: 'string'
            },
            major: {
              type: 'string'
            },
            collegeType: {
              type: 'string'
            },
            college: {
              type: 'string'
            },
            degree: {
              type: 'integer'
            },
            recruit: {
              type: 'string'
            },
            hireDate: {
              type: 'string',
              format: 'date-time'
            },
            idType: {
              type: 'string',
              enum: ['ID_CARD', 'PASSPORT', 'OTHER']
            },
            idNumber: {
              type: 'string'
            },
            nationality: {
              type: 'string'
            },
            ethnicity: {
              type: 'string'
            },
            politicalStatus: {
              type: 'string'
            },
            resumes: {
              type: 'array'
            },
            tenantOrgIds: {
              anyOf: [
                {
                  type: 'array',
                  items: {
                    type: 'string'
                  }
                },
                {
                  type: 'string'
                },
                {
                  type: 'null'
                }
              ]
            },
            options: {
              type: 'object'
            }
          },
          required: ['id']
        }
      }
    },
    async request => {
      await services.employee.save(request.tenantUserInfo, request.body);
      return {};
    }
  );

  fastify.post(
    `${options.prefix}/tenant/employee/link-tenant-user`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '关联租户用户',
        body: {
          type: 'object',
          properties: {
            id: {
              type: 'string'
            },
            tenantUserId: {
              type: 'string'
            }
          },
          required: ['id', 'tenantUserId']
        }
      }
    },
    async request => {
      return services.employee.linkTenantUser(request.tenantUserInfo, request.body);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/employee/unlink-tenant-user`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '取消关联租户用户',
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
      return services.employee.unlinkTenantUser(request.tenantUserInfo, request.body);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/employee/auto-link-by-contact`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        'x-mcp-scenarios': ['员工档案'],
        summary: '按姓名+联系方式批量关联/可选建档员工',
        body: {
          type: 'object',
          properties: {
            createIfMissing: {
              type: 'boolean',
              default: false
            },
            tenantUserIds: {
              type: 'array',
              items: { type: 'string' }
            }
          }
        }
      }
    },
    async request => {
      const createIfMissing = !!request.body?.createIfMissing;
      const tenantUserIds = request.body?.tenantUserIds;
      return services.employee.autoLinkByContactAndName(request.tenantUserInfo, { createIfMissing, tenantUserIds });
    }
  );

  fastify.post(
    `${options.prefix}/tenant/employee/reconcile-from-users`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        'x-mcp-scenarios': ['员工档案'],
        summary: '立即按租户用户同步员工档案（与 onChange reconcile 同逻辑；可传 tenantUserIds 只同步选中）',
        body: {
          type: 'object',
          properties: {
            tenantUserIds: {
              type: 'array',
              items: { type: 'string' }
            }
          }
        }
      }
    },
    async request => {
      return services.employee.reconcileEmployeesForTenant(request.tenantUserInfo.tenantId, {
        tenantUserIds: request.body?.tenantUserIds
      });
    }
  );

  fastify.post(
    `${options.prefix}/tenant/employee/set-status`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '修改员工状态',
        body: {
          type: 'object',
          properties: {
            id: {
              type: 'string'
            },
            status: {
              type: 'string',
              enum: ['ACTIVE', 'RESIGN', 'STOP_SALARY', 'RETIRE', 'INTERN', 'PRE_EMPLOYEE']
            }
          },
          required: ['id', 'status']
        }
      }
    },
    async request => {
      await services.employee.setStatus(request.tenantUserInfo, request.body);
      return {};
    }
  );

  fastify.post(
    `${options.prefix}/tenant/employee/remove`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '删除员工',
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
      await services.employee.remove(request.tenantUserInfo, request.body);
      return {};
    }
  );

  fastify.post(
    `${options.prefix}/tenant/employee/save-profile`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '保存员工档案',
        body: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              description: '员工ID'
            },
            advantage: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  description: { type: 'string' }
                }
              },
              description: '优势列表'
            },
            promotionHistory: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  time: { type: 'string' },
                  occupation: { type: 'string' }
                }
              },
              description: '晋升历史'
            },
            skills: {
              type: 'object',
              description: '技能'
            },
            intentionPosition: {
              type: 'array',
              items: { type: 'string' },
              description: '意向岗位'
            },
            workPreference: {
              type: 'object',
              properties: {
                work_mode_preference: { type: 'string' },
                relocation_willingness: { type: 'string' },
                business_travel_willingness: { type: 'string' }
              },
              description: '工作偏好'
            },
            options: {
              type: 'object',
              properties: {
                certificates_licenses: {
                  type: 'array',
                  items: { type: 'string' }
                },
                hobbies: {
                  type: 'array',
                  items: { type: 'string' }
                }
              },
              description: '其他选项'
            }
          },
          required: ['id']
        }
      }
    },
    async request => {
      return services.employee.saveProfile(request.tenantUserInfo, request.body);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/employee/save-ai-suggest`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '保存员工 AI 建议（成长计划 / 岗位匹配）',
        body: {
          type: 'object',
          properties: {
            id: { type: 'string', description: '员工ID' },
            shortTerm: { type: 'object' },
            longTerm: { type: 'object' },
            matchPosition: { type: 'object' }
          },
          required: ['id']
        }
      }
    },
    async request => {
      return services.employee.saveAiSuggest(request.tenantUserInfo, request.body);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/employee/generate-talent-insight`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '根据 AI 面试/简历/填写信息生成就绪度、成长计划与岗位匹配',
        body: {
          type: 'object',
          properties: {
            id: { type: 'string', description: '员工ID' },
            positionId: { type: 'string' },
            language: { type: 'string' },
            persist: { type: 'boolean', default: true }
          },
          required: ['id']
        }
      }
    },
    async request => {
      return services.employee.generateTalentInsight(request.tenantUserInfo, request.body);
    }
  );

  // Performance APIs
  fastify.get(
    `${options.prefix}/tenant/performance/list`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '绩效评价列表',
        query: {
          type: 'object',
          properties: {
            employeeId: {
              type: 'string'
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
          required: ['employeeId']
        }
      }
    },
    async request => {
      return services.performance.list(request.tenantUserInfo, request.query);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/performance/create`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '添加绩效评价',
        body: {
          type: 'object',
          properties: {
            employeeId: {
              type: 'string'
            },
            date: {
              type: 'string',
              format: 'date-time'
            },
            score: {
              type: 'number'
            },
            evaluatorName: {
              type: 'string'
            },
            comment: {
              type: 'string',
              default: ''
            }
          },
          required: ['employeeId', 'date', 'score', 'evaluatorName']
        }
      }
    },
    async request => {
      return services.performance.create(request.tenantUserInfo, request.body);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/performance/save`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '修改绩效评价',
        body: {
          type: 'object',
          properties: {
            id: {
              type: 'string'
            },
            date: {
              type: 'string',
              format: 'date-time'
            },
            score: {
              type: 'number'
            },
            evaluatorName: {
              type: 'string'
            },
            comment: {
              type: 'string'
            }
          },
          required: ['id']
        }
      }
    },
    async request => {
      return services.performance.save(request.tenantUserInfo, request.body);
    }
  );

  fastify.post(
    `${options.prefix}/tenant/performance/remove`,
    {
      onRequest: [authenticate.user, tenantAuthenticate.tenantUser],
      schema: {
        summary: '删除绩效评价',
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
      await services.performance.remove(request.tenantUserInfo, request.body);
      return {};
    }
  );
});
