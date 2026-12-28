import { stageText } from './constants';
import { initialsOf, interviewProgressOf, interviewState, relativeDays, scoreTone, stageTone } from './helpers';
import style from './style.module.scss';

const TONE_CLASS = {
  green: style.cellGreen,
  orange: style.cellOrange,
  red: style.cellRed,
  blue: style.cellBlue,
  gray: style.cellGray
};

const INTERVIEW_LABEL = {
  notInvited: 'cardAiNotInvited',
  pending: 'cardAiPending',
  expired: 'pipelineInviteExpired',
  progress: 'inProgress',
  done: 'pipelineInviteCompleted',
  canceled: 'pipelineInviteCanceled'
};

const OFFER_LABEL = { sent: 'cardOfferSent', accepted: 'cardOfferAccepted', declined: 'cardOfferDeclined' };

const ACTIVITY_LABEL = {
  applied: 'applied',
  'auto screening': 'activityScreening',
  'screening passed': 'pipelineNoteScreeningPassed',
  'screening failed': 'pipelineNoteScreeningFailed',
  invited: 'activityInvited',
  manual: 'archived',
  archived: 'archived',
  restored: 'pipelineNoteRestored',
  'offer sent': 'pipelineNoteOfferSent',
  hired: 'hired',
  'interview completed': 'activityInterviewDone',
  'interview feedback': 'activityFeedback'
};

const screeningOf = item => {
  const { passed, reasons = [] } = item.screeningResult || {};
  return passed == null || reasons.includes('screening_disabled') ? null : passed;
};

const interviewProgress = item => {
  const expiresAt = item.card?.inviteExpiresAt;
  return interviewProgressOf({ application: item, invites: expiresAt ? [{ expiresAt }] : [] });
};

const stageDetailOf = (formatMessage, item) => {
  const screening = screeningOf(item);
  const screeningText = screening == null ? '' : formatMessage({ id: screening ? 'listMatched' : 'listNotMatched' });
  switch (item.stage) {
    case 'screening':
      return screeningText || formatMessage({ id: 'cardScreeningNone' });
    case 'ai_interview':
      return formatMessage({ id: INTERVIEW_LABEL[interviewProgress(item)] });
    case 'interview':
      return formatMessage({ id: item.card?.scheduledAt ? 'activityScheduled' : 'cardNotScheduled' });
    case 'offer':
      return formatMessage({ id: OFFER_LABEL[item.offerStatus] || 'cardOfferNotSent' });
    case 'archived':
      return screeningText;
    default:
      return '';
  }
};

const flagsOf = (formatMessage, item) => {
  const flags = [];
  if (item.flag) {
    flags.push({ text: item.flag, tone: 'orange' });
  }
  if ((item.riskFlags || []).length) {
    flags.push({ text: formatMessage({ id: 'listRisk' }), tone: 'red' });
  }
  if (item.archivedReason === 'screening failed') {
    flags.push({ text: formatMessage({ id: 'listScreeningFailed' }), tone: 'red' });
  }
  return flags;
};

const activityOf = (formatMessage, item) => {
  const activity = item.lastActivity;
  const at = activity?.at || item.updatedAt;
  const days = relativeDays(at);
  const time = days ? formatMessage({ id: 'daysAgo' }, { count: days }) : at ? formatMessage({ id: 'activityToday' }) : '';
  if (!activity) {
    return { text: '', time };
  }
  const note = String(activity.note || '');
  const label = note.startsWith('scheduled ') ? 'activityScheduled' : ACTIVITY_LABEL[note];
  return { text: label ? formatMessage({ id: label }) : formatMessage({ id: 'activityMoved' }, { stage: stageText(formatMessage, activity.toStage) }), time };
};

const EMPTY = <span className={style.cellEmpty}>—</span>;

const candidateColumns = ({ formatMessage, onOpen, onRestore, showJob }) => [
  {
    name: 'name',
    title: formatMessage({ id: 'candidates' }),
    width: 220,
    getValueOf: item => {
      const candidate = item.taCandidate || {};
      const sub = showJob ? item.taJob?.name : candidate.email || candidate.phone;
      return (
        <div className={style.person}>
          <span className={style.avatar}>{initialsOf(candidate.name)}</span>
          <div className={style.cardIdentity}>
            <button type="button" className={style.cardName} title={candidate.name} onClick={() => onOpen(item)}>
              {candidate.name || '-'}
            </button>
            {sub ? (
              <div className={style.cardProfile} title={sub}>
                {sub}
              </div>
            ) : null}
          </div>
        </div>
      );
    }
  },
  {
    name: 'stage',
    title: formatMessage({ id: 'stage' }),
    width: 130,
    getValueOf: item => {
      const detail = stageDetailOf(formatMessage, item);
      return (
        <span className={`${style.stageCell} ${TONE_CLASS[stageTone(item.stage)]}`}>
          <strong>{stageText(formatMessage, item.stage)}</strong>
          {detail ? <span>{detail}</span> : null}
        </span>
      );
    }
  },
  {
    name: 'screening',
    title: formatMessage({ id: 'aiScreening' }),
    width: 130,
    getValueOf: item => {
      const passed = screeningOf(item);
      if (passed == null) {
        return EMPTY;
      }
      return <span className={`${style.screeningCell} ${passed ? style.cellGreen : style.cellRed}`}>{formatMessage({ id: passed ? 'listMatched' : 'listNotMatched' })}</span>;
    }
  },
  {
    name: 'aiScore',
    title: formatMessage({ id: 'aiInterviewCol' }),
    width: 130,
    getValueOf: item => {
      if (item.aiScore != null) {
        return (
          <span className={style.scoreCell}>
            {item.aiRank ? <span>#{item.aiRank}</span> : null}
            <span className={`${style.scoreBadge} ${TONE_CLASS[scoreTone(item.aiScore)]}`}>{item.aiScore}</span>
          </span>
        );
      }
      return interviewState(item) === 'done' ? <span className={style.cellNote}>{formatMessage({ id: 'aiProgressFetching' })}</span> : EMPTY;
    }
  },
  {
    name: 'flag',
    title: formatMessage({ id: 'flag' }),
    width: 130,
    getValueOf: item => {
      const flags = flagsOf(formatMessage, item);
      if (!flags.length) {
        return EMPTY;
      }
      return (
        <span className={style.flagCell}>
          {flags.map(flag => (
            <span key={flag.text} className={`${style.flagBadge} ${TONE_CLASS[flag.tone]}`}>
              {flag.text}
            </span>
          ))}
        </span>
      );
    }
  },
  {
    name: 'updatedAt',
    title: formatMessage({ id: 'lastActivity' }),
    width: 200,
    getValueOf: item => {
      const { text, time } = activityOf(formatMessage, item);
      return text || time ? (
        <div className={style.activityCell}>
          {text ? <div>{text}</div> : null}
          {time ? <div className={style.cellNote}>{time}</div> : null}
        </div>
      ) : (
        EMPTY
      );
    }
  },
  {
    name: 'options',
    title: '',
    renderType: 'options',
    fixed: 'right',
    getValueOf: item => [{ children: formatMessage({ id: 'viewDetail' }), onClick: () => onOpen(item) }, item.stage === 'archived' ? { children: formatMessage({ id: 'restore' }), onClick: () => onRestore(item) } : null].filter(Boolean)
  }
];

export default candidateColumns;
