/**
 * @kne/fastify-task 的 task 完成/失败/取消回调表（与 libs/tasks/<type>/ 执行器分离）。
 * @param {object} fastify
 * @param {object} options
 * @param {string} options.name 业务 namespace，默认与宿主一致
 */
const { scheduleFromCron, pauseIfFailedTooMany } = require('../utils/periodic-task');
const { listOrgSyncTargets } = require('../utils/org-sync-schedule');

module.exports = (fastify, { name } = {}) => {
  const projectName = name || 'project';
  const projectServices = () => fastify[projectName].services;
  const periodic = (cron, query) => {
    const schedule = scheduleFromCron(cron);
    if (!schedule) {
      return {};
    }
    return {
      schedule,
      query,
      errorHandler: ({ task }) => pauseIfFailedTooMany(fastify, task)
    };
  };

  return {
    'parse-resume': target => {
      return projectServices().resume.parseTaskRecord(target);
    },
    // 组织同步：手动立即执行；开启周期后按租户 syncInterval 预建任务
    'sync-org': Object.assign(
      {
        handler: ({ result }) => {
          return fastify.tenant.services.org.syncOrg(result);
        },
        errorHandler: async ({ task }) => {
          try {
            await fastify.tenant.services.orgSync.markFailed({
              tenantId: task.targetId,
              syncSource: task.input && task.input.syncSource
            });
          } catch (e) {
            fastify.log.error(`sync-org markFailed tenant=${task.targetId}: ${e.message}`);
          }
          return pauseIfFailedTooMany(fastify, task);
        }
      },
      periodic(fastify.config.SYNC_ORG_SYNC_CRON, () => listOrgSyncTargets(fastify))
    ),
    'sync-org-send-message': ({ task, result }) => {
      return result;
    },
    // invite-video-asr 只做转写；结果按发起方（task.targetType）在这里分发处理
    'invite-video-asr': {
      handler: ({ task, result }) => {
        const services = projectServices();
        if (task.targetType === 'talentCollectInvite') {
          return services.talentCollectInvite.onVideoAsrSuccess({ task, result });
        }
        if (task.targetType === 'readiness-stage') {
          return services.readinessSend.onVideoAsrSuccess({ task, result });
        }
        return result;
      },
      errorHandler: ({ task, error }) => {
        const services = projectServices();
        if (task.targetType === 'talentCollectInvite') {
          return services.talentCollectInvite.onVideoAsrFailed({ task, error });
        }
        if (task.targetType === 'readiness-stage') {
          return services.readinessSend.onVideoAsrFailed({ task, error });
        }
      }
    },
    // Readiness：上游服务调用统一走该类型，input={path,params}；结果与错误由 readiness 服务落到阶段数据
    Readiness: {
      handler: ({ task, result }) => projectServices().readiness.onTaskSuccess({ task, result }),
      errorHandler: ({ task, error }) => projectServices().readiness.onTaskFailed({ task, error }),
      cancelHandler: ({ task }) => projectServices().readiness.onTaskCanceled({ task })
    },
    // ReadinessPublish：问卷确认后写入 AI 面试（建题、转数字人、建项目并开启），结果同样落到阶段数据
    ReadinessPublish: {
      handler: ({ task, result }) => projectServices().readiness.onTaskSuccess({ task, result }),
      errorHandler: ({ task, error }) => projectServices().readiness.onTaskFailed({ task, error }),
      cancelHandler: ({ task }) => projectServices().readiness.onTaskCanceled({ task })
    },
    // TaOfferSend：Offer 邮件发送结果写回候选人申请
    TaOfferSend: {
      handler: ({ task }) => projectServices().ta.onOfferSent({ task }),
      errorHandler: ({ task }) => projectServices().ta.onOfferFailed({ task }),
      cancelHandler: ({ task }) => projectServices().ta.onOfferFailed({ task })
    },
    // ReadinessRoleApply：报告完成后写回岗位任务 / outlook / 策略与个人就绪度
    ReadinessRoleApply: {
      handler: ({ task, result }) => projectServices().readiness.onTaskSuccess({ task, result }),
      errorHandler: ({ task, error }) => projectServices().readiness.onTaskFailed({ task, error }),
      cancelHandler: ({ task }) => projectServices().readiness.onTaskCanceled({ task })
    },
    // 就绪度答卷：按租户周期回收；连续失败达上限后暂停该租户计划
    'readiness-answer-sync': periodic(fastify.config.READINESS_ANSWER_SYNC_CRON, () => projectServices().readinessSend.listAnswerSyncTargets()),
    // TA：按职位同步 AI 面试进度
    'ta-interview-sync': periodic(fastify.config.TA_INTERVIEW_SYNC_CRON, () => projectServices().ta.listInterviewSyncTargets()),
    // TA：每分钟扫描人工面试提醒；单条失败由业务侧重试，整次任务失败达上限后暂停
    // PostgreSQL 下 t_task / t_task_schedule_plan 的 target_id 为 BIGINT，系统任务不能用类型名当 id
    'ta-interview-remind': periodic(fastify.config.TA_INTERVIEW_REMIND_CRON, async () => [
      {
        targetType: 'system',
        targetId: '1',
        name: 'TA 面试提醒',
        input: { name: 'TA 面试提醒' },
        maxRetries: 0
      }
    ]),
    // TA：按职位发送负责人日报
    'ta-owner-digest': periodic(fastify.config.TA_OWNER_DIGEST_CRON, () => projectServices().ta.listOwnerDigestTargets())
  };
};
