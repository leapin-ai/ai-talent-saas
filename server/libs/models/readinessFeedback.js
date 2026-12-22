module.exports = ({ DataTypes, options }) => {
  return {
    model: {
      type: {
        type: DataTypes.STRING(32),
        allowNull: false,
        comment: 'action_plan|skills_changes|tasks_changes'
      },
      comment: {
        type: DataTypes.TEXT,
        allowNull: false,
        comment: '反馈内容'
      },
      positionId: {
        type: DataTypes.BIGINT,
        allowNull: true,
        comment: '反馈时员工所在岗位（roleId）'
      },
      reportedBy: {
        type: DataTypes.BIGINT,
        allowNull: true,
        comment: '提交人 tenant_user id'
      },
      status: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'open',
        comment: 'open|resolved|closed'
      },
      resolvedAt: {
        type: DataTypes.DATE,
        allowNull: true
      },
      resolvedBy: {
        type: DataTypes.BIGINT,
        allowNull: true,
        comment: '处理人 user id'
      },
      resolveNote: {
        type: DataTypes.TEXT,
        allowNull: true,
        comment: '处理备注'
      },
      options: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: '扩展信息'
      }
    },
    associate: ({ readinessFeedback, employee, position }) => {
      readinessFeedback.belongsTo(employee, { allowNull: false });
      readinessFeedback.belongsTo(position, { allowNull: true });
      readinessFeedback.belongsTo(options.getTenantModels().tenant, { allowNull: false });
    },
    options: {
      comment: '就绪度报告反馈（员工档案 Feedback）',
      indexes: [
        {
          name: 't_readiness_feedback_emp',
          fields: ['tenant_id', 'employee_id'],
          where: { deleted_at: null }
        },
        {
          name: 't_readiness_feedback_pos',
          fields: ['tenant_id', 'position_id'],
          where: { deleted_at: null }
        },
        {
          name: 't_readiness_feedback_status',
          fields: ['tenant_id', 'status'],
          where: { deleted_at: null }
        }
      ]
    }
  };
};
