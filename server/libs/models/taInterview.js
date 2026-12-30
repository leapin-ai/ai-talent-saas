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
      startAt: {
        type: DataTypes.DATE,
        allowNull: false,
        comment: '面试开始时间'
      },
      endAt: {
        type: DataTypes.DATE,
        comment: '面试结束时间'
      },
      type: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: 'onsite',
        comment: 'remote|onsite'
      },
      location: {
        type: DataTypes.TEXT,
        allowNull: false,
        comment: '现场为面试地址，远程为面试链接'
      },
      scheduledBy: {
        type: DataTypes.STRING,
        defaultValue: '',
        comment: '安排人'
      },
      mailStatus: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: 'none',
        comment: 'none 无邮箱|sent|failed'
      },
      reminderStatus: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: 'pending',
        comment: 'pending|sending|sent|failed|skipped'
      },
      reminderAttempts: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        comment: '提醒发送次数'
      },
      feedbackRequests: {
        type: DataTypes.JSON,
        defaultValue: [],
        comment: '反馈填写链接发送记录 [{ email, name, sentAt, expiresAt }]'
      },
      feedback: {
        type: DataTypes.JSON,
        comment: '面试反馈 { result, rating, content, author, via }'
      },
      feedbackAt: {
        type: DataTypes.DATE,
        comment: '反馈提交时间'
      }
    },
    associate: ({ taInterview, taJob, taApplication }) => {
      taInterview.belongsTo(options.getTenantModels().tenant, {
        allowNull: false
      });
      taInterview.belongsTo(taJob, { foreignKey: 'jobId' });
      taInterview.belongsTo(taApplication, { foreignKey: 'applicationId' });
    },
    options: {
      comment: 'TA 人工面试安排',
      indexes: [
        {
          fields: ['application_id'],
          where: { deleted_at: null }
        },
        {
          fields: ['reminder_status', 'start_at'],
          where: { deleted_at: null }
        }
      ]
    }
  };
};
