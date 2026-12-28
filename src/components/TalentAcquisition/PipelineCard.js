import dayjs from 'dayjs';
import { initialsOf, interviewState, scoreTone } from './helpers';
import style from './style.module.scss';

const TONE_CLASS = {
  green: style.factGreen,
  orange: style.factOrange,
  red: style.factRed,
  blue: style.factBlue,
  gray: style.factGray
};

const OFFER_STATUS = {
  sent: { id: 'cardOfferSent', tone: 'blue' },
  accepted: { id: 'cardOfferAccepted', tone: 'green' },
  declined: { id: 'cardOfferDeclined', tone: 'red' }
};

const calendarDays = (from, to) => Math.max(0, dayjs(to).startOf('day').diff(dayjs(from).startOf('day'), 'day'));

const dateText = value => (value ? dayjs(value).format('YYYY-MM-DD') : '-');

const screeningReasonText = (formatMessage, reason) => {
  const text = String(reason);
  if (text.startsWith('years_below_')) {
    return formatMessage({ id: 'cardReasonYears' }, { years: text.slice('years_below_'.length) });
  }
  if (text.startsWith('missing_')) {
    return formatMessage({ id: 'cardReasonMissing' }, { keyword: text.slice('missing_'.length) });
  }
  if (text.startsWith('education_')) {
    return formatMessage({ id: 'cardReasonEducation' });
  }
  return '';
};

const scoreFact = (formatMessage, item) => ({
  label: formatMessage({ id: 'cardAiScore' }),
  value: item.aiRank ? formatMessage({ id: 'cardScoreRank' }, { score: item.aiScore, rank: item.aiRank }) : item.aiScore,
  tone: scoreTone(item.aiScore)
});

const FACTS_OF = {
  applied: (item, formatMessage) => [
    { label: formatMessage({ id: 'cardSource' }), value: item.taChannel?.name || '-' },
    { label: formatMessage({ id: 'cardAppliedAt' }), value: dateText(item.appliedAt || item.createdAt) }
  ],
  screening: (item, formatMessage) => {
    const { passed, reasons = [] } = item.screeningResult || {};
    if (passed == null || reasons.includes('screening_disabled')) {
      return [{ label: formatMessage({ id: 'cardScreening' }), value: formatMessage({ id: 'cardScreeningNone' }), tone: 'gray' }];
    }
    const reasonText = reasons
      .map(reason => screeningReasonText(formatMessage, reason))
      .filter(Boolean)
      .join(' · ');
    return [
      { label: formatMessage({ id: 'cardScreening' }), value: formatMessage({ id: passed ? 'cardScreeningPassed' : 'cardScreeningFailed' }), tone: passed ? 'green' : 'red' },
      reasonText ? { label: formatMessage({ id: 'cardReason' }), value: reasonText } : null
    ];
  },
  ai_interview: (item, formatMessage) => {
    if (item.aiScore != null) {
      return [scoreFact(formatMessage, item)];
    }
    const state = interviewState(item);
    const status = {
      done: { id: 'cardAiDone', tone: 'green' },
      progress: { id: 'cardAiProgress', tone: 'blue' },
      pending: { id: 'cardAiPending', tone: 'orange' },
      canceled: { id: 'pipelineInviteCanceled', tone: 'gray' }
    }[state] || { id: 'cardAiNotInvited', tone: 'gray' };
    return [
      { label: formatMessage({ id: 'cardAiStatus' }), value: formatMessage({ id: status.id }), tone: status.tone },
      item.card?.inviteExpiresAt && state !== 'done' ? { label: formatMessage({ id: 'cardExpiresAt' }), value: dateText(item.card.inviteExpiresAt) } : null
    ];
  },
  interview: (item, formatMessage) => [
    {
      label: formatMessage({ id: 'cardInterviewTime' }),
      value: item.card?.scheduledAt || formatMessage({ id: 'cardNotScheduled' }),
      tone: item.card?.scheduledAt ? 'blue' : 'orange'
    },
    item.aiScore != null ? scoreFact(formatMessage, item) : null
  ],
  offer: (item, formatMessage) => {
    const status = OFFER_STATUS[item.offerStatus] || { id: 'cardOfferNotSent', tone: 'orange' };
    return [{ label: 'Offer', value: formatMessage({ id: status.id }), tone: status.tone }, item.aiScore != null ? scoreFact(formatMessage, item) : null];
  },
  hired: (item, formatMessage) => [
    { label: formatMessage({ id: 'cardHiredAt' }), value: dateText(item.hiredAt) },
    item.hiredAt && item.appliedAt ? { label: formatMessage({ id: 'cardHireDuration' }), value: formatMessage({ id: 'cardDays' }, { count: calendarDays(item.appliedAt, item.hiredAt) }) } : null
  ]
};

const PipelineCard = ({ item, formatMessage, onOpen, onOpenReport, ...props }) => {
  const candidate = item.taCandidate || {};
  const locked = item.stage === 'hired';
  const facts = (FACTS_OF[item.stage]?.(item, formatMessage) || []).filter(Boolean);
  const profile = [item.card?.years ? formatMessage({ id: 'cardYears' }, { count: item.card.years }) : '', item.card?.education].filter(Boolean).join(' · ') || candidate.email || candidate.phone;
  const stay = item.card?.stageAt && !['applied', 'hired'].includes(item.stage) ? calendarDays(item.card.stageAt, new Date()) : null;
  const action = item.stage === 'interview' ? { id: 'schedule', onClick: onOpen } : item.stage === 'ai_interview' && interviewState(item) === 'done' ? { id: 'viewReport', onClick: onOpenReport } : null;
  const hasRisk = (item.riskFlags || []).length > 0;

  return (
    <div {...props} className={`${style.card} ${locked ? style.cardLocked : style.cardDraggable}`} draggable={!locked} onClick={onOpen}>
      <div className={style.cardTop}>
        <span className={style.avatar}>{initialsOf(candidate.name)}</span>
        <div className={style.cardIdentity}>
          <button
            type="button"
            className={style.cardName}
            title={candidate.name}
            onClick={event => {
              event.stopPropagation();
              onOpen();
            }}
          >
            {candidate.name || '-'}
          </button>
          {profile ? (
            <div className={style.cardProfile} title={profile}>
              {profile}
            </div>
          ) : null}
        </div>
      </div>
      {item.flag || hasRisk ? (
        <div className={style.cardTags}>
          {item.flag ? <span className={`${style.badge} ${style.badgeOrange}`}>{item.flag}</span> : null}
          {hasRisk ? <span className={`${style.badge} ${style.badgeRed}`}>{formatMessage({ id: 'risk' })}</span> : null}
        </div>
      ) : null}
      <dl className={style.cardFacts}>
        {facts.map(fact => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd className={TONE_CLASS[fact.tone] || ''}>{fact.value}</dd>
          </div>
        ))}
      </dl>
      {stay != null || action ? (
        <div className={style.cardFoot}>
          <span>{stay == null ? '' : stay === 0 ? formatMessage({ id: 'cardStayToday' }) : formatMessage({ id: 'cardStay' }, { count: stay })}</span>
          {action ? (
            <button
              type="button"
              className={style.cardAction}
              onClick={event => {
                event.stopPropagation();
                action.onClick();
              }}
            >
              {formatMessage({ id: action.id })}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export default PipelineCard;
