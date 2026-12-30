module.exports = ({ DataTypes, definePrimaryType, options }) => {
  return {
    model: {
      applicationId: definePrimaryType('applicationId', {
        comment: '投递 ID',
        allowNull: false
      }),
      fromStage: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: '原阶段'
      },
      toStage: {
        type: DataTypes.STRING,
        allowNull: false,
        comment: '目标阶段'
      },
      actor: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: '操作人'
      },
      note: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: '说明'
      }
    },
    associate: ({ taStageLog, taApplication }) => {
      taStageLog.belongsTo(options.getTenantModels().tenant, {
        allowNull: false
      });
      taStageLog.belongsTo(taApplication, { foreignKey: 'applicationId' });
    },
    options: {
      comment: 'TA 阶段流转日志',
      indexes: [
        {
          fields: ['application_id'],
          where: { deleted_at: null }
        }
      ]
    }
  };
};
