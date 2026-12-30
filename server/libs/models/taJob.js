module.exports = ({ DataTypes, options }) => {
  return {
    model: {
      name: {
        type: DataTypes.STRING,
        allowNull: false,
        comment: '职位名称'
      },
      department: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: '部门'
      },
      location: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: '工作地点'
      },
      employmentType: {
        type: DataTypes.STRING,
        defaultValue: 'fulltime',
        comment: '雇佣类型'
      },
      ownerName: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: '负责人'
      },
      ownerEmail: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: '负责人邮箱'
      },
      jd: {
        type: DataTypes.TEXT,
        comment: '职位描述原文'
      },
      profile: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: '职位画像（JD 解析结果）'
      },
      status: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: 'draft',
        comment: 'draft|active|closed'
      },
      deadline: {
        type: DataTypes.DATE,
        comment: '截止日期'
      },
      pipelineConfig: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: '流程开关'
      },
      screeningRules: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: '简历筛选规则'
      },
      aiInterview: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: 'AI 面试配置（不含问卷硬能力）'
      },
      humanInterview: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: '人工面试邮件模板'
      },
      offerHired: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: 'Offer/Hired 开关'
      },
      projectId: {
        type: DataTypes.STRING,
        comment: '绑定的 AI 面试项目 ID'
      },
      shareCode: {
        type: DataTypes.STRING,
        comment: '系统分享短码'
      },
      openedAt: {
        type: DataTypes.DATE,
        comment: '开启时间'
      },
      closedAt: {
        type: DataTypes.DATE,
        comment: '关闭时间'
      }
    },
    associate: ({ taJob }) => {
      taJob.belongsTo(options.getTenantModels().tenant, {
        allowNull: false
      });
    },
    options: {
      comment: 'TA 招聘职位',
      indexes: [
        {
          fields: ['tenant_id', 'status'],
          where: { deleted_at: null }
        },
        {
          unique: true,
          name: 'ta_job_share_code',
          fields: ['share_code'],
          where: { deleted_at: null }
        }
      ]
    }
  };
};
