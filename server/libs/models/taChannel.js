module.exports = ({ DataTypes, definePrimaryType, options }) => {
  return {
    model: {
      jobId: definePrimaryType('jobId', {
        comment: '职位 ID',
        allowNull: false
      }),
      type: {
        type: DataTypes.STRING,
        allowNull: false,
        comment: 'default|share|custom|seek'
      },
      name: {
        type: DataTypes.STRING,
        allowNull: false,
        comment: '渠道名称'
      },
      code: {
        type: DataTypes.STRING,
        allowNull: false,
        comment: '投递短码'
      },
      status: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: 'active',
        comment: 'active|unpublished|published|closed'
      },
      meta: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: '渠道扩展（Seek 回填等）'
      }
    },
    associate: ({ taChannel, taJob }) => {
      taChannel.belongsTo(options.getTenantModels().tenant, {
        allowNull: false
      });
      taChannel.belongsTo(taJob, { foreignKey: 'jobId' });
    },
    options: {
      comment: 'TA 招聘渠道',
      indexes: [
        {
          unique: true,
          name: 'ta_channel_code',
          fields: ['code'],
          where: { deleted_at: null }
        },
        {
          fields: ['job_id'],
          where: { deleted_at: null }
        }
      ]
    }
  };
};
