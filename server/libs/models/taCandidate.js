module.exports = ({ DataTypes, options }) => {
  return {
    model: {
      name: {
        type: DataTypes.STRING,
        allowNull: false,
        comment: '姓名'
      },
      email: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: '邮箱'
      },
      phone: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: '手机'
      },
      resumeFileId: {
        type: DataTypes.STRING,
        comment: '原始简历文件 ID'
      },
      resumeParsed: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: '简历解析结果'
      }
    },
    associate: ({ taCandidate }) => {
      taCandidate.belongsTo(options.getTenantModels().tenant, {
        allowNull: false
      });
    },
    options: {
      comment: 'TA 候选人',
      indexes: [
        {
          fields: ['tenant_id', 'email'],
          where: { deleted_at: null }
        }
      ]
    }
  };
};
