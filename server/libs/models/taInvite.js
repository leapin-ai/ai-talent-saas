module.exports = ({ DataTypes, definePrimaryType, options }) => {
  return {
    model: {
      jobId: definePrimaryType('jobId', {
        comment: '职位 ID',
        allowNull: false
      }),
      applicationId: definePrimaryType('applicationId', {
        comment: '投递 ID',
        allowNull: false
      }),
      inviteId: {
        type: DataTypes.STRING,
        comment: '远端邀请 ID'
      },
      clientUserId: {
        type: DataTypes.STRING,
        comment: '远端候选人 ID'
      },
      shorten: {
        type: DataTypes.STRING,
        comment: '免登录 shorten'
      },
      expiresAt: {
        type: DataTypes.DATE,
        comment: '邀请过期时间'
      },
      status: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: 'invited',
        comment: 'invited|resent|completed|canceled|expired'
      },
      lastSentAt: {
        type: DataTypes.DATE,
        comment: '最近发送时间'
      }
    },
    associate: ({ taInvite, taJob, taApplication }) => {
      taInvite.belongsTo(options.getTenantModels().tenant, {
        allowNull: false
      });
      taInvite.belongsTo(taJob, { foreignKey: 'jobId' });
      taInvite.belongsTo(taApplication, { foreignKey: 'applicationId' });
    },
    options: {
      comment: 'TA AI 面试邀请',
      indexes: [
        {
          fields: ['tenant_id', 'job_id'],
          where: { deleted_at: null }
        }
      ]
    }
  };
};
