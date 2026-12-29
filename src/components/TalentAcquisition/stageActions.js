import { pipelineStages } from './constants';
import { interviewProgressOf } from './helpers';

/**
 * 每个阶段允许的操作，调整规则只改这里。
 * main 为推动当前阶段的步骤，按主次排序，第一个可用的作为主按钮；common 为通用操作。
 */
export const STAGE_ACTIONS = {
  applied: { main: ['advance', 'inviteSend', 'hire'], common: ['resume', 'note', 'archive'] },
  screening: { main: ['inviteSend', 'advance', 'hire'], common: ['resume', 'note', 'archive'] },
  ai_interview: { main: ['inviteSend', 'inviteResend', 'inviteExpires', 'advance', 'hire', 'inviteCancel'], common: ['resume', 'note', 'archive'] },
  interview: {
    main: ['schedule', 'feedback', 'feedbackRequest', 'reschedule', 'interviewResend', 'advance', 'hire', 'nextRound', 'feedbackEdit'],
    common: ['resume', 'note', 'archive']
  },
  offer: { main: ['offerSend', 'hire', 'offerResend'], common: ['resume', 'note', 'archive'] },
  hired: { main: [], common: ['note'] },
  archived: { main: ['restore'], common: ['note'] }
};

export const nextStageOf = (stage, pipeline) => {
  const order = pipelineStages(pipeline);
  const index = order.indexOf(stage === 'screening' ? 'applied' : stage);
  return index < 0 ? '' : order[index + 1] || '';
};

const canInvite = job => job?.status === 'active' && !!job?.projectId;

const offerOn = job => job?.offerHired?.offerEnabled !== false;

/** 操作在当前数据下是否可用；没有列出的操作只受阶段限制 */
const AVAILABLE = {
  advance: ({ next }) => !!next && next !== 'hired',
  hire: ({ next, job }) => next === 'hired' && job?.offerHired?.hiredEnabled !== false,
  inviteSend: ({ progress, job }) => ['notInvited', 'canceled'].includes(progress) && canInvite(job) && pipelineStages(job.pipelineConfig).includes('ai_interview'),
  inviteResend: ({ progress, job, invite }) => !!invite && ['pending', 'expired'].includes(progress) && canInvite(job),
  inviteExpires: ({ progress, job, invite }) => !!invite && progress === 'pending' && canInvite(job),
  inviteCancel: ({ progress, invite }) => !!invite && ['pending', 'progress'].includes(progress),
  schedule: ({ round }) => !round,
  reschedule: ({ round }) => !!round && !round.feedbackAt,
  feedback: ({ round }) => !!round && !round.feedbackAt,
  feedbackRequest: ({ round }) => !!round && !round.feedbackAt,
  interviewResend: ({ round }) => !!round && !round.feedbackAt && round.mailStatus === 'failed',
  nextRound: ({ round }) => !!round?.feedbackAt,
  feedbackEdit: ({ round }) => !!round?.feedbackAt,
  offerSend: ({ application, job }) => offerOn(job) && !application.offerStatus,
  offerResend: ({ application, job }) => offerOn(job) && !!application.offerStatus && application.offerStatus !== 'sending'
};

/** invites、interviews 均按时间倒序；interview 为远端 AI 面试详情，列表里没有 */
export const stageActionsOf = ({ application, interview, invites = [], interviews = [] }) => {
  const stage = application?.stage === 'screening' ? 'applied' : application?.stage;
  const { taJob: job } = application || {};
  const { main = [], common = [] } = STAGE_ACTIONS[stage] || {};
  const context = {
    application,
    job,
    invite: invites[0],
    round: interviews[0],
    next: nextStageOf(stage, job?.pipelineConfig),
    progress: interviewProgressOf({ application, interview, invites })
  };
  const available = key => !AVAILABLE[key] || AVAILABLE[key](context);
  return { main: main.filter(available), common: common.filter(available) };
};
