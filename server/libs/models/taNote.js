module.exports = ({ DataTypes, definePrimaryType, options }) => {
  return {
    model: {
      applicationId: definePrimaryType('applicationId', {
        comment: '投递 ID',
        allowNull: false
      }),
      content: {
        type: DataTypes.TEXT,
        allowNull: false,
        comment: '备注'
      },
      author: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: '作者'
      }
    },
    associate: ({ taNote, taApplication }) => {
      taNote.belongsTo(options.getTenantModels().tenant, {
        allowNull: false
      });
      taNote.belongsTo(taApplication, { foreignKey: 'applicationId' });
    },
    options: {
      comment: 'TA 候选人备注',
      indexes: [
        {
          fields: ['application_id'],
          where: { deleted_at: null }
        }
      ]
    }
  };
};
