import { stageText } from './constants';
import { previousStageOf, relativeTimeText } from './helpers';
import { StageFacts, archiveReasonOf } from './PipelineCard';
import { InterviewRound } from './interviewArrange';
import style from './style.module.scss';

const PIPELINE_NOTE = {
  'auto screening': 'pipelineNoteAutoScreening',
  'screening passed': 'pipelineNoteScreeningPassed',
  'screening failed': 'pipelineNoteScreeningFailed',
  invited: 'pipelineNoteInvited',
  'invite canceled': 'pipelineNoteInviteCanceled',
  manual: 'pipelineNoteManualArchive',
  archived: 'pipelineNoteArchived',
  restored: 'pipelineNoteRestored',
  'offer sent': 'pipelineNoteOfferSent',
  hired: 'pipelineNoteHired',
  'interview completed': 'pipelineNoteInterviewCompleted',
  'interview feedback': 'activityFeedback'
};

const INVITE_STATUS = {
  invited: 'pipelineInviteInvited',
  resent: 'pipelineInviteResent',
  completed: 'pipelineInviteCompleted',
  canceled: 'pipelineInviteCanceled',
  expired: 'pipelineInviteExpired'
};

const pipelineNoteText = (formatMessage, note, toStage) => {
  const text = String(note || '').trim();
  if (!text || text === toStage) {
    return '';
  }
  if (PIPELINE_NOTE[text]) {
    return formatMessage({ id: PIPELINE_NOTE[text] });
  }
  if (text.startsWith('scheduled ')) {
    return formatMessage({ id: 'pipelineNoteScheduled' }, { time: text.slice('scheduled '.length).trim() });
  }
  return text;
};

/** 把阶段日志按「进入一次阶段」分组；logs 按时间升序，同阶段内的安排、反馈等归到同一组 */
export const stageVisitsOf = (logs = []) =>
  logs.reduce((visits, log) => {
    const last = visits[visits.length - 1];
    if (last?.stage === log.toStage) {
      last.logs.push(log);
      return visits;
    }
    return visits.concat({ key: String(log.id), stage: log.toStage, enteredAt: log.createdAt, logs: [log] });
  }, []);

/** 看板卡片的事实项依赖 card，详情接口没有，用邀请记录补上 */
const factItemOf = ({ application, invites = [] }) => Object.assign({}, application, { card: { inviteExpiresAt: invites[0]?.expiresAt } });

/** 当前阶段的信息；面试阶段只放最近一轮，之前的轮次在流程里 */
export const CurrentStageInfo = ({ application, logs, invites, interviews = [], formatMessage }) => {
  if (application.stage === 'interview') {
    return interviews.length ? <InterviewRound interview={interviews[0]} formatMessage={formatMessage} /> : <div className={style.progressHint}>{formatMessage({ id: 'interviewPanelEmpty' })}</div>;
  }
  if (application.stage === 'archived') {
    return <div className={style.progressHint}>{archiveReasonOf(formatMessage, application, previousStageOf(logs))}</div>;
  }
  return <StageFacts item={factItemOf({ application, invites })} stage={application.stage === 'screening' ? 'applied' : application.stage} formatMessage={formatMessage} />;
};

/** 流程节点：每次进入阶段一个节点，过去阶段的结果挂在该阶段最后一次进入的节点上 */
export const pipelineItemsOf = ({ application, logs, invites = [], interviews = [], formatMessage }) => {
  const visits = stageVisitsOf(logs);
  const lastIndexOf = stage => visits.findLastIndex(visit => visit.stage === stage);
  const inviteIndex = lastIndexOf('ai_interview');
  return visits.map((visit, index) => {
    const isCurrent = index === visits.length - 1;
    const isLatestVisit = lastIndexOf(visit.stage) === index;
    const events = visit.logs.map(log => ({
      key: `log-${log.id}`,
      at: log.createdAt,
      text: [pipelineNoteText(formatMessage, log.note, log.toStage), log.actor === 'system' ? formatMessage({ id: 'pipelineActorSystem' }) : '']
    }));
    if (index === inviteIndex) {
      const invitedLogged = visit.logs.some(log => log.note === 'invited');
      invites
        .filter(invite => !(invitedLogged && ['invited', 'canceled'].includes(invite.status)))
        .forEach(invite =>
          events.push({
            key: `invite-${invite.id}`,
            at: invite.lastSentAt || invite.createdAt,
            text: [formatMessage({ id: 'pipelineInvite' }), INVITE_STATUS[invite.status] ? formatMessage({ id: INVITE_STATUS[invite.status] }) : invite.status]
          })
        );
    }
    events.sort((left, right) => new Date(left.at) - new Date(right.at));
    // 最近一轮面试已在「当前阶段」展示，流程里不重复
    const rounds = visit.stage === 'interview' && isLatestVisit ? interviews.slice(isCurrent ? 1 : 0).reverse() : [];
    return {
      key: visit.key,
      title: stageText(formatMessage, visit.stage),
      status: isCurrent ? 'process' : 'finish',
      description: (
        <div className={style.stageRecord}>
          {events.map(event => (
            <div key={event.key}>{[...event.text, relativeTimeText(formatMessage, event.at)].filter(Boolean).join(' · ')}</div>
          ))}
          {!isCurrent && isLatestVisit && visit.stage !== 'interview' ? <StageFacts item={factItemOf({ application, invites })} stage={visit.stage} formatMessage={formatMessage} /> : null}
          {rounds.map(round => (
            <InterviewRound key={round.id} interview={round} formatMessage={formatMessage} />
          ))}
        </div>
      )
    };
  });
};
