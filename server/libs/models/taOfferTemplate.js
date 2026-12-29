module.exports = ({ DataTypes, options }) => {
  return {
    model: {
      name: {
        type: DataTypes.STRING,
        allowNull: false,
        comment: '模版名称'
      },
      fileId: {
        type: DataTypes.STRING,
        allowNull: false,
        comment: '.live 文件 ID，模版内容只存在文件里'
      },
      author: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: '添加人'
      }
    },
    associate: ({ taOfferTemplate }) => {
      taOfferTemplate.belongsTo(options.getTenantModels().tenant, {
        allowNull: false
      });
    },
    options: {
      comment: 'TA Offer 模版',
      indexes: [
        {
          fields: ['tenant_id'],
          where: { deleted_at: null }
        }
      ]
    }
  };
};
