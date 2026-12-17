module.exports = ({ DataTypes, options }) => {
  return {
    model: {
      title: {
        type: DataTypes.STRING,
        comment: '标题',
        allowNull: false
      },
      summary: {
        type: DataTypes.TEXT,
        comment: '简介',
        defaultValue: ''
      },
      tags: {
        type: DataTypes.JSONB,
        comment: '标签',
        allowNull: false,
        defaultValue: []
      },
      url: {
        type: DataTypes.TEXT,
        comment: '学习链接',
        allowNull: false
      }
    },
    associate: ({ trainingPlanRef }) => {
      trainingPlanRef.belongsTo(options.getTenantModels().tenant, {
        allowNull: false
      });
    },
    options: {
      comment: '培训计划参考',
      indexes: [
        {
          unique: true,
          fields: ['tenant_id', 'url'],
          where: {
            deleted_at: null
          }
        },
        {
          fields: ['tenant_id'],
          where: {
            deleted_at: null
          }
        }
      ]
    }
  };
};
