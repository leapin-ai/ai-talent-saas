module.exports = ({ DataTypes, definePrimaryType, options }) => {
  return {
    model: {
      jobId: definePrimaryType('jobId', {
        comment: '职位 ID',
        allowNull: false
      }),
      candidateId: definePrimaryType('candidateId', {
        comment: '候选人 ID',
        allowNull: false
      }),
      channelId: definePrimaryType('channelId', {
        comment: '渠道 ID',
        allowNull: true
      }),
      stage: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: 'applied',
        comment: 'applied|screening|ai_interview|interview|offer|hired|archived'
      },
      screeningResult: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: '筛选结果'
      },
      aiScore: {
        type: DataTypes.FLOAT,
        comment: 'AI 面试分数'
      },
      aiRank: {
        type: DataTypes.INTEGER,
        comment: 'AI 面试排名'
      },
      riskFlags: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
        comment: '风险标记'
      },
      interviewStatus: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: '远端面试状态'
      },
      interviewId: {
        type: DataTypes.STRING,
        comment: '远端面试 ID'
      },
      clientUserId: {
        type: DataTypes.STRING,
        comment: '远端候选人 ID'
      },
      flag: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: '旗帜'
      },
      offerStatus: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: 'none|sending|sent|failed|accepted|declined'
      },
      hiredAt: {
        type: DataTypes.DATE,
        comment: '入职时间'
      },
      archivedReason: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: '归档原因'
      },
      appliedAt: {
        type: DataTypes.DATE,
        comment: '投递时间'
      }
    },
    associate: ({ taApplication, taJob, taCandidate, taChannel }) => {
      taApplication.belongsTo(options.getTenantModels().tenant, {
        allowNull: false
      });
      taApplication.belongsTo(taJob, { foreignKey: 'jobId' });
      taApplication.belongsTo(taCandidate, { foreignKey: 'candidateId' });
      taApplication.belongsTo(taChannel, { foreignKey: 'channelId' });
    },
    options: {
      comment: 'TA 投递',
      indexes: [
        {
          fields: ['tenant_id', 'job_id', 'stage'],
          where: { deleted_at: null }
        },
        {
          unique: true,
          name: 'ta_app_job_candidate',
          fields: ['job_id', 'candidate_id'],
          where: { deleted_at: null }
        }
      ]
    }
  };
};
