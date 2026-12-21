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
    title: { type: 'string', description: '证据标题' },
    description: { type: 'string', description: '证据正文' },
    source: { type: 'string', description: '证据来源' }
  }
};

const positionSkillItemSchema = {
  type: 'object',
  required: ['id', 'name', 'origin', 'importanceNow', 'importanceYear', 'change'],
  properties: {
    id: { type: 'string', description: '任务 id。forecast.task_id' },
    name: { type: 'string', description: '任务。forecast.task' },
    origin: { type: 'string', enum: ['existing', 'new'], description: '来源。existing 现有 / new 新增' },
    importanceNow: {
      type: 'number',
      minimum: 1,
      maximum: 5,
      description: '重要度：现在。forecast.importance_now，1–5（5 关键核心，4 重要常规，3 标准职责，2 辅助支撑，1 边缘可裁）'
    },
    importanceYear: {
      type: 'number',
      minimum: 1,
      maximum: 5,
      description: '重要度：未来。forecast.importance_year，1–5'
    },
    value: {
      type: 'number',
      minimum: 0,
      maximum: 100,
      description: '任务价值。forecast.value，0–100'
    },
    investment: {
      type: 'number',
      minimum: 0,
      maximum: 100,
      description: '任务投入。forecast.investment，0–100'
    },
    change: {
      type: 'string',
      enum: ['must_build', 'ai_emerging', 'new', 'enhanced', 'stable', 'declining'],
      description: '变化。must_build 必须建设的关键任务 / ai_emerging AI 新兴任务 / new 新增 / enhanced 增强 / stable 稳定 / declining 下降'
    },
    aiExposure: {
      type: 'string',
      enum: ['high', 'medium', 'low'],
      description: 'AI 构成。high 可自动化 / medium AI 增强 / low 人主导'
    },
    confidence: {
      type: 'string',
      enum: ['high', 'medium', 'low'],
      description: '置信度。high 高 / medium 中 / low 低'
    },
    activityGroup: {
      type: 'string',
      description: '活动'
    },
    jd: {
      type: 'array',
      default: [],
      items: positionEvidenceItemSchema,
      description: '任职要求证据'
    },
    shockReport: {
      type: 'array',
      default: [],
      items: positionEvidenceItemSchema,
      description: '冲击报告证据'
    },
    contentItems: {
      type: 'array',
      default: [],
      items: positionEvidenceItemSchema,
      description: '任务证据'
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
    summary: { type: 'string', description: '岗位展望。role_report.headline' },
    today: { type: 'string', description: '当前成功关键驱动。role_report.what_drives_success_now' },
    future: { type: 'string', description: '岗位如何变化。role_report.how_the_role_is_changing' },
    futureLabel: { type: 'string', description: '未来影响标签' },
    aiEfficiencyGain: { type: ['number', 'string', 'null'], description: '节省时间。role_report.ai_efficiency_gain' }
  }
};

const positionVerdictSchemaNoDefault = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: '岗位展望。role_report.headline' },
    today: { type: 'string', description: '当前成功关键驱动。role_report.what_drives_success_now' },
    future: { type: 'string', description: '岗位如何变化。role_report.how_the_role_is_changing' },
    futureLabel: { type: 'string', description: '未来影响标签' },
    aiEfficiencyGain: { type: ['number', 'string', 'null'], description: '节省时间。role_report.ai_efficiency_gain' }
  }
};

/** 注入 readiness：任务 detail（价值/投入散点 + 证据） */
const positionInjectTaskDetailSchema = {
  type: 'object',
  additionalProperties: true,
  description: '任务明细。价值、投入、AI 构成、证据',
  properties: {
    value: {
      type: 'number',
      minimum: 0,
      maximum: 100,
      description: '任务价值，0–100'
    },
    investment: {
      type: 'number',
      minimum: 0,
      maximum: 100,
      description: '任务投入，0–100'
    },
    aiExposure: {
      type: 'string',
      enum: ['high', 'medium', 'low'],
      description: 'AI 构成。high 可自动化 / medium AI 增强 / low 人主导'
    },
    contentItems: {
      type: 'array',
      items: positionEvidenceItemSchema,
      description: '任务证据'
    },
    whyToday: { type: 'string', description: '当前原因' },
    whyFuture: { type: 'string', description: '未来原因' },
    citations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string', description: '引用来源' }
        }
      },
      description: '引用来源'
    }
  }
};

/** 注入 readiness：岗位任务（与 replaceTasks 写入字段对齐） */
const positionInjectTaskItemSchema = {
  type: 'object',
  required: ['title'],
  properties: {
    activityGroup: { type: 'string', description: '活动' },
    sortOrder: { type: 'number', description: '排序' },
    title: { type: 'string', description: '任务。forecast.task' },
    description: { type: 'string', description: '任务说明' },
    importanceNow: {
      type: 'number',
      minimum: 1,
      maximum: 5,
      description: '重要度：现在。forecast.importance_now，1–5（5 关键核心，4 重要常规，3 标准职责，2 辅助支撑，1 边缘可裁）'
    },
    importanceFuture: {
      type: 'number',
      minimum: 1,
      maximum: 5,
      description: '重要度：未来。forecast.importance_year，1–5'
    },
    value: {
      type: 'number',
      minimum: 0,
      maximum: 100,
      description: '任务价值。forecast.value，0–100'
    },
    investment: {
      type: 'number',
      minimum: 0,
      maximum: 100,
      description: '任务投入。forecast.investment，0–100'
    },
    changeTag: {
      type: 'string',
      enum: ['critical_to_build', 'ai_emerging', 'new', 'increasing', 'stable', 'decreasing'],
      description: '变化。critical_to_build 必须建设的关键任务 / ai_emerging AI 新兴任务 / new 新增 / increasing 增强 / stable 稳定 / decreasing 下降'
    },
    change: {
      type: 'string',
      enum: ['must_build', 'ai_emerging', 'new', 'enhanced', 'stable', 'declining'],
      description: '变化。must_build 必须建设的关键任务 / ai_emerging AI 新兴任务 / new 新增 / enhanced 增强 / stable 稳定 / declining 下降'
    },
    confidence: {
      type: 'string',
      enum: ['high', 'medium', 'low'],
      description: '置信度。high 高 / medium 中 / low 低'
    },
    workforceAction: {
      type: 'string',
      enum: ['BUILD', 'MOVE', 'BUY', 'AUGMENT'],
      description: '人才动作。BUILD 内部培养 / MOVE 内部调动 / BUY 外部招聘 / AUGMENT 技术增强'
    },
    aiExposure: {
      type: 'string',
      enum: ['high', 'medium', 'low'],
      description: 'AI 构成。high 可自动化 / medium AI 增强 / low 人主导'
    },
    contentItems: {
      type: 'array',
      items: positionEvidenceItemSchema,
      description: '任务证据'
    },
    detail: positionInjectTaskDetailSchema
  }
};

/** 行动组合：写入 outlook.actionMix，岗位「分析人才」读这里 */
const positionInjectActionMixItemSchema = {
  type: 'object',
  required: ['type'],
  properties: {
    id: { type: 'string', description: '编号' },
    type: {
      type: 'string',
      enum: ['upskill', 'reskill', 'move'],
      description: '行动类型。upskill 技能提升 / reskill 技能转换 / move 人才流动'
    },
    primaryCount: {
      type: 'number',
      minimum: 0,
      description: '人数。action_mix.primary_count'
    },
    commonTraits: {
      type: ['string', 'array'],
      items: { type: 'string', description: '共同特征' },
      description: '共同特征。action_mix.common_traits'
    },
    score: { type: ['number', 'null'], description: '优先分。action_mix.score' }
  }
};

/** 技能变化流图的一条边：今日技能 → 未来技能 */
const positionInjectSkillChangeEdgeSchema = {
  type: 'object',
  properties: {
    shift: {
      type: 'string',
      description: '演变。skill_change.edges.shift：new 新增 / persist 延续 / change 变化 / merge 合并 / replace 替换'
    },
    coachingNote: {
      type: 'string',
      description: '辅导建议。skill_change.edges.coaching_note'
    },
    skillToday: {
      type: ['object', 'null'],
      description: '今日技能。skill_change.edges.skill_today',
      properties: {
        name: { type: 'string', description: '今日技能' },
        category: {
          type: 'string',
          description: '类别。technical 技术 / soft 软技能 / domain 领域 / leadership 领导力 / tooling 工具'
        }
      }
    },
    skillFuture: {
      type: 'object',
      description: '未来技能。skill_change.edges.skill_future',
      properties: {
        name: { type: 'string', description: '未来技能' },
        category: {
          type: 'string',
          description: '类别。technical 技术 / soft 软技能 / domain 领域 / leadership 领导力 / tooling 工具'
        }
      }
    }
  }
};

/** 技能变化流图：写入 outlook.skillChange */
const positionInjectSkillChangeItemSchema = {
  type: 'object',
  properties: {
    taskId: { type: 'string', description: '任务 id。skill_change.task_id' },
    task: { type: 'string', description: '任务。skill_change.task' },
    expectedAiLevel: { type: 'string', description: '期望 AI 等级。skill_change.expected_ai_level' },
    edges: {
      type: 'array',
      items: positionInjectSkillChangeEdgeSchema,
      description: '今日技能 → 未来技能。skill_change.edges'
    }
  }
};

/** 注入 readiness：岗位展望 outlook */
const positionInjectOutlookSchema = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: '岗位展望。role_report.headline' },
    drivesSuccessNow: {
      type: 'array',
      items: { type: 'string', description: '当前成功关键驱动' },
      description: '当前成功关键驱动。role_report.what_drives_success_now'
    },
    howRoleChanging: {
      type: 'array',
      items: { type: 'string', description: '岗位如何变化' },
      description: '岗位如何变化。role_report.how_the_role_is_changing'
    },
    aiImpact: {
      type: 'string',
      description: '未来影响标签'
    },
    aiEfficiencyGain: {
      type: ['number', 'string', 'null'],
      description: '节省时间。role_report.ai_efficiency_gain'
    },
    impactScore: { type: ['number', 'null'], description: '影响分。role_report.impact_score' },
    actionMix: {
      type: 'array',
      items: positionInjectActionMixItemSchema,
      description: '行动组合。role_report.action_mix'
    },
    skillChange: {
      type: 'array',
      items: positionInjectSkillChangeItemSchema,
      description: '技能变化。role_report.skill_change'
    }
  }
};

/** 注入 readiness：人才策略卡 */
const positionInjectStrategyItemSchema = {
  type: 'object',
  required: ['action'],
  properties: {
    action: {
      type: 'string',
      enum: ['BUILD', 'MOVE', 'BUY', 'AUGMENT'],
      description: '差距建议。BUILD 内部培养 / MOVE 内部调动 / BUY 外部招聘 / AUGMENT 技术增强。workforce_strategy.action'
    },
    title: { type: 'string', description: '标题。workforce_strategy.title' },
    detail: { type: 'string', description: '说明。workforce_strategy.detail' },
    peopleCount: { type: ['number', 'null'], description: '人数' },
    score: { type: ['number', 'null'], description: '优先分。workforce_strategy.score' },
    sortOrder: { type: 'number', description: '排序' }
  }
};

/** 个人技能证据。evidence 也可直接传字符串 */
const positionPersonEvidenceItemSchema = {
  type: 'object',
  properties: {
    source: { type: 'string', description: '证据来源' },
    title: { type: 'string', description: '证据标题' },
    summary: { type: 'string', description: '证据摘要' },
    description: { type: 'string', description: '证据正文' }
  }
};

const positionPersonMetricsSchema = {
  type: 'object',
  default: {},
  description: '关键差距、达标或以上、按当前节奏关闭差距',
  properties: {
    criticalGaps: { type: 'number', description: '关键差距。critical_gaps' },
    atOrAbove: { type: 'number', description: '达标或以上。at_or_above' },
    monthsToClose: { type: ['number', 'null'], description: '按当前节奏关闭差距（月）。months_to_close' }
  }
};

const positionPersonSkillSchema = {
  type: 'array',
  default: [],
  description: '个人技能',
  items: {
    type: 'object',
    properties: {
      id: { type: 'string', description: '技能 id' },
      name: { type: 'string', description: '技能' },
      current: { type: 'number', minimum: 0, maximum: 5, description: '当前水平，0–5' },
      required: { type: 'number', minimum: 0, maximum: 5, description: '要求水平，0–5' },
      status: {
        type: 'string',
        enum: ['critical', 'gap', 'onTarget', 'above', 'unknown'],
        description: '缺口状态。critical 严重 / gap 缺口 / onTarget 达标 / above 超出 / unknown 未知'
      },
      confidence: { type: 'string', enum: ['high', 'medium', 'low'], description: '置信度。high 高 / medium 中 / low 低' },
      evidence: {
        description: '证据',
        type: ['string', 'array', 'object'],
        items: positionPersonEvidenceItemSchema
      }
    }
  }
};

const positionPriorityGapSchema = {
  type: 'array',
  default: [],
  description: '最大技能缺口 / 重点方向。person_report.priority_gaps',
  items: {
    type: 'object',
    properties: {
      rank: { type: 'number', description: '排序。priority_gaps.rank' },
      title: { type: 'string', description: '标题。priority_gaps.title' },
      description: { type: 'string', description: '说明。priority_gaps.description' },
      current: { type: 'number', minimum: 0, maximum: 5, description: '当前水平，0–5' },
      required: { type: 'number', minimum: 0, maximum: 5, description: '要求水平，0–5' }
    }
  }
};

const positionKeySkillGapSchema = {
  type: 'array',
  description: '关键技能变化。person_report.key_skill_gaps',
  items: {
    type: 'object',
    properties: {
      rank: { type: 'number', description: '排序。key_skill_gaps.rank' },
      category: { type: 'string', enum: ['tool', 'action', 'knowledge'], description: '类别。knowledge 知识 / tool 工具 / action 动作' },
      name: { type: 'string', description: '技能。key_skill_gaps.name' },
      skillNow: { type: 'array', items: { type: 'string', description: '当前技能' }, description: '当前技能。key_skill_gaps.skill_now' },
      skillFuture: { type: 'string', description: '未来技能。key_skill_gaps.skill_future' },
      evolution: { type: 'array', items: { type: 'string', description: '演变' }, description: '演变。key_skill_gaps.evolution' },
      score: { type: 'number', description: '优先分。key_skill_gaps.score' },
      primaryTask: { type: 'string', description: '主要任务。key_skill_gaps.primary_task' },
      alsoOnTasks: { type: 'array', items: { type: 'string', description: '相关任务' }, description: '其他任务' },
      description: { type: 'string', description: '说明。key_skill_gaps.description' }
    }
  }
};

/** 档案页证据区清单。画面只渲染 label + done */
const positionProfileChecklistItemSchema = {
  type: 'object',
  properties: {
    key: { type: 'string', description: '清单键。basic 基础信息 / cv 简历 / submitted 填写信息 / ai_interview AI 面试 / readiness 就绪度' },
    label: { type: 'string', description: '档案完成度条目' },
    done: { type: 'boolean', description: '是否完成' }
  }
};

const positionDevelopmentPlanItemSchema = {
  type: 'object',
  properties: {
    tag: { type: 'string', description: '标签' },
    title: { type: 'string', description: '行动标题' },
    meta: { type: 'string', description: '说明' }
  }
};

const positionDevelopmentPlanSchema = {
  type: ['object', 'null'],
  default: null,
  description: '发展计划与行动计划。行动计划是 recommendedActions（person_report.recommended_actions），阶段是 horizons',
  properties: {
    subtitle: { type: 'string', description: '发展计划副标题' },
    horizons: {
      type: 'array',
      description: '发展计划阶段',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string', description: '阶段。short 短期 / mid 中期 / long 长期' },
          label: { type: 'string', description: '阶段名' },
          period: { type: 'string', description: '时间' },
          title: { type: 'string', description: '阶段标题' },
          tone: { type: 'string', description: '配色。primary / cyan / rose' },
          target: { type: 'string', description: '目标' },
          items: { type: 'array', items: positionDevelopmentPlanItemSchema, description: '阶段行动' }
        }
      }
    },
    recommendedActions: {
      type: 'array',
      description: '行动计划。person_report.recommended_actions',
      items: {
        type: 'object',
        properties: {
          rank: { type: 'number', description: '排序。recommended_actions.rank' },
          type: {
            type: 'string',
            description: '行动类型。upskill 技能提升 / reskill 技能转换 / move 人才流动 / coach'
          },
          title: { type: 'string', description: '标题。recommended_actions.title' },
          summary: { type: 'string', description: '正文。recommended_actions.summary' },
          cta: { type: 'string', description: '下一步文案。recommended_actions.cta；有 ctaUrl 时作为链接文字' },
          ctaUrl: {
            type: 'string',
            description: '下一步链接，与 cta 平级。recommended_actions.cta_url（也接受 cta_url 写法）；只保留 http:// 或 https:// 开头的地址，其它值丢弃；有值时行动计划中 cta 可点击并新开 tab 打开，无值时 cta 置灰'
          }
        }
      }
    }
  }
};

/** OpenAPI example：改掉 tenantId / positionId / employeeId 即可调用。persons 可整段删除 */
const positionInjectReadinessExample = {
  tenantId: 'tenant-id',
  positionId: 'position-id',
  skill: [
    {
      id: 'skill-digital-plan',
      name: '业务数字化规划',
      origin: 'existing',
      importanceNow: 4,
      importanceYear: 5,
      value: 80,
      investment: 35,
      change: 'must_build',
      aiExposure: 'high',
      confidence: 'high',
      activityGroup: 'A01 · 战略与规划',
      contentItems: [
        { title: '业务数字化规划（当前）', description: '现有职责是年度规划与项目优先级', source: '岗位描述' },
        { title: '业务数字化规划（未来）', description: '需要把 AI 场景选型和投入产出写进规划', source: '发展目标' }
      ]
    }
  ],
  tasks: [
    {
      activityGroup: 'A01 · 战略与规划',
      sortOrder: 0,
      title: '业务数字化规划',
      description: '制定业务数字化与 AI 投入规划',
      importanceNow: 4,
      importanceFuture: 5,
      value: 80,
      investment: 35,
      changeTag: 'critical_to_build',
      confidence: 'high',
      workforceAction: 'BUILD',
      aiExposure: 'high',
      contentItems: [
        { title: '业务数字化规划（当前）', description: '现有职责是年度规划与项目优先级', source: '岗位描述' },
        { title: '业务数字化规划（未来）', description: '需要把 AI 场景选型和投入产出写进规划', source: '发展目标' }
      ]
    }
  ],
  outlook: {
    summary: '该岗位将从执行规划转为 AI 场景选型与产能设计。',
    drivesSuccessNow: ['年度业务规划', '跨部门项目优先级'],
    howRoleChanging: ['用 AI 工具压缩方案周期', '对自动化结果负责'],
    aiEfficiencyGain: 25,
    impactScore: 78,
    actionMix: [
      { type: 'upskill', primaryCount: 2, commonTraits: '工具判断较强。能把现有规划方法迁到 AI 场景。' },
      { type: 'reskill', primaryCount: 1, commonTraits: '需要改做另一类工作。' },
      { type: 'move', primaryCount: 0, commonTraits: '' }
    ],
    skillChange: [
      {
        taskId: 'skill-digital-plan',
        task: '业务数字化规划',
        edges: [
          {
            shift: 'replace',
            coachingNote: '用真实任务练习场景取舍',
            skillToday: { name: '业务数字化规划', category: 'domain' },
            skillFuture: { name: 'AI 场景选型', category: 'domain' }
          }
        ]
      }
    ]
  },
  workforceStrategy: [{ action: 'BUILD', title: '培养现有负责人', detail: '补齐 AI 场景选型', peopleCount: 2, score: 90, sortOrder: 0 }],
  verdict: {
    summary: '岗位影响偏高，优先培养。',
    today: '负责年度规划与优先级',
    future: '负责 AI 场景选型与投入产出',
    futureLabel: '高影响',
    aiEfficiencyGain: 25
  },
  manager: { name: '王敏', email: 'wangmin@example.com', employeeId: 'emp-manager-1' },
  persons: [
    {
      employeeId: 'emp-1',
      readiness: 62,
      summary: '规划能力达标，AI 场景选型是主要缺口。',
      profileCompletionPercent: 95,
      profileCompletionChecklist: [
        { key: 'basic', label: '基础信息', done: true },
        { key: 'cv', label: '简历', done: true },
        { key: 'submitted', label: '填写信息', done: true },
        { key: 'ai_interview', label: 'AI 面试', done: true },
        { key: 'readiness', label: '就绪度', done: true }
      ],
      metrics: { criticalGaps: 1, atOrAbove: 3, monthsToClose: 6 },
      skills: [
        {
          id: 'skill-digital-plan',
          name: '业务数字化规划',
          current: 3,
          required: 5,
          status: 'gap',
          confidence: 'medium',
          evidence: [{ source: '简历', title: '主导过年度规划', summary: '近两年负责部门年度数字化规划' }]
        }
      ],
      priorityGaps: [{ rank: 1, title: 'AI 场景选型', description: '还不能独立判断该自动化哪类任务', current: 2, required: 4 }],
      keySkillGaps: [
        {
          rank: 1,
          category: 'knowledge',
          name: 'AI 场景选型',
          skillNow: ['业务数字化规划'],
          skillFuture: 'AI 场景选型',
          evolution: ['业务数字化规划 → AI 场景选型'],
          score: 90,
          primaryTask: '业务数字化规划',
          alsoOnTasks: []
        }
      ],
      developmentPlan: {
        subtitle: '半年内补齐选型能力',
        horizons: [
          {
            key: 'short',
            label: '短期',
            period: '0-3 个月',
            title: '建立选型标准',
            target: '能独立完成一次场景评估',
            items: [
              { tag: 'focus', title: '梳理可自动化任务', meta: '对照岗位任务打分' },
              { tag: 'practice', title: '完成一次场景试点复盘', meta: '记录节省时间与风险' }
            ]
          }
        ],
        recommendedActions: [
          { rank: 1, type: 'training', title: 'AI 场景选型工作坊', summary: '用真实任务练习取舍', cta: '本月参加', ctaUrl: 'https://example.com/courses/ai-scenario' },
          { rank: 2, type: 'coach', title: '配置 AI 辅导', summary: '每周一次场景复盘', cta: '待安排' }
        ]
      }
    }
  ]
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
        summary: '人才队伍就绪度岗位汇总 KPI',
        query: {
          type: 'object',
          properties: {
            readinessPublished: { type: 'string', description: '传 1 时与列表筛选「状态=已发布」相同' }
          }
        }
      }
    },
    async request => {
      return services.workforce.workforceSummary(request.tenantUserInfo, request.query);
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
            assessmentStatus: { type: 'string', description: 'readiness 评估状态，逗号分隔，默认 completed' },
            readinessPublished: { type: 'string', description: '传 1 时与列表筛选「状态=已发布」相同' }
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
        'x-mcp-scenarios': ['岗位管理'],
        summary: '总览人才行动组合：按岗位汇总人员建议行动的 UPSKILL / RESKILL / MOVE',
        query: {
          type: 'object',
          properties: {
            limit: { type: 'integer', description: '岗位数上限，默认 50' },
            assessmentStatus: { type: 'string', description: 'readiness 评估状态，逗号分隔，默认 completed' },
            readinessPublished: { type: 'string', description: '传 1 时与列表筛选「状态=已发布」相同' }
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
        'x-mcp-scenarios': ['岗位管理'],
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
            readiness: { type: ['number', 'null'], description: '就绪度。person_report.readiness_score' },
            summary: { type: 'string', default: '' },
            metrics: positionPersonMetricsSchema,
            skills: positionPersonSkillSchema,
            priorityGaps: positionPriorityGapSchema,
            keySkillGaps: positionKeySkillGapSchema,
            developmentPlan: positionDevelopmentPlanSchema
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
        'x-mcp-scenarios': ['平台超管'],
        summary: '注入岗位 readiness：任务、岗位展望、行动组合、技能变化、差距建议、个人就绪度与行动计划',
        body: {
          type: 'object',
          additionalProperties: false,
          description: '岗位与人员的 readiness 写回。字段对应 forecast、role_report、person_report',
          examples: [positionInjectReadinessExample],
          properties: {
            tenantId: {
              type: 'string',
              description: '租户'
            },
            positionId: {
              type: 'string',
              description: '岗位'
            },
            skill: {
              ...positionSkillSchemaNoDefault,
              minItems: 1,
              description: '任务。forecast.tasks'
            },
            tasks: {
              type: 'array',
              minItems: 1,
              items: positionInjectTaskItemSchema,
              description: '任务。forecast.tasks'
            },
            outlook: {
              ...positionInjectOutlookSchema,
              description: '岗位展望、节省时间、影响分、行动组合、技能变化。role_report'
            },
            workforceStrategy: {
              type: 'array',
              items: positionInjectStrategyItemSchema,
              description: '差距建议。role_report.workforce_strategy'
            },
            verdict: {
              ...positionVerdictSchemaNoDefault,
              description: '岗位展望。role_report.headline / what_drives_success_now / how_the_role_is_changing / ai_efficiency_gain'
            },
            manager: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string', description: '经理姓名。缺省且有 employeeId 时用员工档案姓名' },
                email: { type: 'string', description: '经理邮箱。缺省且有 employeeId 时用员工档案邮箱' },
                employeeId: { type: 'string', description: '经理员工' }
              },
              description: '参与评估的经理。姓名、邮箱、员工 id 有其一即写入岗位，经理条显示该人且为已参与'
            },
            persons: {
              type: 'array',
              description: '人员。person_report',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['employeeId'],
                properties: {
                  employeeId: { type: 'string', description: '员工' },
                  readiness: {
                    type: 'number',
                    minimum: 0,
                    maximum: 100,
                    description: '就绪度。person_report.readiness_score'
                  },
                  summary: { type: 'string', description: '摘要。person_report.where_they_stand' },
                  profileCompletionPercent: {
                    type: 'number',
                    minimum: 0,
                    maximum: 100,
                    description: '档案完成度。profile_completion_pct'
                  },
                  profileCompletionChecklist: {
                    type: 'array',
                    items: positionProfileChecklistItemSchema,
                    description: '档案完成度清单'
                  },
                  metrics: positionPersonMetricsSchema,
                  skills: positionPersonSkillSchema,
                  priorityGaps: positionPriorityGapSchema,
                  keySkillGaps: positionKeySkillGapSchema,
                  developmentPlan: positionDevelopmentPlanSchema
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
