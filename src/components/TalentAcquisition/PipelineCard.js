import dayjs from 'dayjs';
import AiScoreBadge, { hasAiResult } from './AiScoreBadge';
import { stageText } from './constants';
import { flagsOf, initialsOf, interviewState } from './helpers';
import style from './style.module.scss';

const TONE_CLASS = {
  green: style.factGreen,
  orange: style.factOrange,
  red: style.factRed,
  blue: style.factBlue,
  gray: style.factGray
};

const OFFER_STATUS = {
  sending: { id: 'cardOfferSending', tone: 'blue' },
  failed: { id: 'cardOfferFailed', tone: 'red' },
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

const screeningReasonsText = (formatMessage, reasons = []) =>
  reasons
    .map(reason => screeningReasonText(formatMessage, reason))
    .filter(Boolean)
    .join(' · ');

/** 归档原因：筛选未通过展示未通过项，手动归档优先展示填写的理由，没填则展示从哪个阶段归档 */
export const archiveReasonOf = (formatMessage, item, fromStage) => {
  const reason = String(item.archivedReason || '').trim();
  if (reason === 'screening failed') {
    const detail = screeningReasonsText(formatMessage, item.screeningResult?.reasons);
    return detail ? formatMessage({ id: 'archiveScreeningFailed' }, { reason: detail }) : formatMessage({ id: 'pipelineNoteScreeningFailed' });
  }
  if (reason && !['manual', 'archived'].includes(reason)) {
    return reason;
  }
  return fromStage ? formatMessage({ id: 'archiveManualFrom' }, { stage: stageText(formatMessage, fromStage) }) : formatMessage({ id: 'pipelineNoteManualArchive' });
};

const scoreFact = (formatMessage, item) => (hasAiResult(item) ? { label: formatMessage({ id: 'cardAiScore' }), value: <AiScoreBadge item={item} formatMessage={formatMessage} /> } : null);

const appliedFacts = (item, formatMessage) => {
  if (item.screeningPending) {
    return [
      { label: formatMessage({ id: 'cardSource' }), value: item.taChannel?.name || '-' },
      { label: formatMessage({ id: 'cardAppliedAt' }), value: dateText(item.appliedAt || item.createdAt) },
      { label: formatMessage({ id: 'cardScreening' }), value: formatMessage({ id: 'cardScreeningRunning' }), tone: 'blue' }
    ];
  }
  const { passed, reasons = [] } = item.screeningResult || {};
  const screened = passed != null && !reasons.includes('screening_disabled');
  const reasonText = screened ? screeningReasonsText(formatMessage, reasons) : '';
  return [
    { label: formatMessage({ id: 'cardSource' }), value: item.taChannel?.name || '-' },
    { label: formatMessage({ id: 'cardAppliedAt' }), value: dateText(item.appliedAt || item.createdAt) },
    screened ? { label: formatMessage({ id: 'cardScreening' }), value: formatMessage({ id: passed ? 'cardScreeningPassed' : 'cardScreeningFailed' }), tone: passed ? 'green' : 'red' } : null,
    reasonText ? { label: formatMessage({ id: 'cardReason' }), value: reasonText } : null
  ];
};

const FACTS_OF = {
  applied: appliedFacts,
  screening: appliedFacts,
  ai_interview: (item, formatMessage) => {
    if (hasAiResult(item)) {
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
      item.card?.inviteExpiresAt && !['done', 'canceled'].includes(state) ? { label: formatMessage({ id: 'cardExpiresAt' }), value: dateText(item.card.inviteExpiresAt) } : null
    ];
  },
  interview: (item, formatMessage) => [
    {
      label: formatMessage({ id: 'cardInterviewTime' }),
      value: item.card?.scheduledAt || formatMessage({ id: 'cardNotScheduled' }),
      tone: item.card?.scheduledAt ? 'blue' : 'orange'
    },
    scoreFact(formatMessage, item)
  ],
  offer: (item, formatMessage) => {
    const status = OFFER_STATUS[item.offerStatus] || { id: 'cardOfferNotSent', tone: 'orange' };
    return [{ label: 'Offer', value: formatMessage({ id: status.id }), tone: status.tone }, item.offerError ? { label: formatMessage({ id: 'cardOfferError' }), value: item.offerError } : null, scoreFact(formatMessage, item)];
  },
  hired: (item, formatMessage) => [
    { label: formatMessage({ id: 'cardHiredAt' }), value: dateText(item.hiredAt) },
    item.hiredAt && item.appliedAt ? { label: formatMessage({ id: 'cardHireDuration' }), value: formatMessage({ id: 'cardDays' }, { count: calendarDays(item.appliedAt, item.hiredAt) }) } : null
  ]
};

/** 某个阶段的结果，候选人详情的当前阶段与流程节点共用 */
export const StageFacts = ({ item, stage, formatMessage }) => {
  const facts = (FACTS_OF[stage === 'screening' ? 'applied' : stage]?.(item, formatMessage) || []).filter(Boolean);
  return facts.length ? (
    <dl className={style.interviewFacts}>
      {facts.map(fact => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd className={TONE_CLASS[fact.tone] || ''}>{fact.value}</dd>
        </div>
      ))}
    </dl>
  ) : null;
};

const PipelineCard = ({ item, formatMessage, onOpen, onOpenReport, ButtonGroup, actions, arriving, ...props }) => {
  const candidate = item.taCandidate || {};
  const pending = !!item.screeningPending;
  const locked = item.stage === 'hired' || pending;
  const facts = (FACTS_OF[item.stage === 'screening' ? 'applied' : item.stage]?.(item, formatMessage) || []).filter(Boolean);
  const profile = [item.card?.years ? formatMessage({ id: 'cardYears' }, { count: item.card.years }) : '', item.card?.education].filter(Boolean).join(' · ') || candidate.email || candidate.phone;
  const stay = item.card?.stageAt && !['applied', 'hired'].includes(item.stage) ? calendarDays(item.card.stageAt, new Date()) : null;
  const report = item.stage === 'ai_interview' && interviewState(item) === 'done' ? [{ key: 'viewReport', children: formatMessage({ id: 'viewReport' }), onClick: onOpenReport }] : [];
  const main = pending ? [] : [...report, ...actions.main];
  const actionList = pending ? [] : [...main, ...actions.common].map(action => Object.assign({ type: 'link', size: 'small' }, action));
  const flags = pending ? [] : flagsOf(formatMessage, item);

  return (
    <div {...props} className={`${style.card} ${locked ? style.cardLocked : style.cardDraggable} ${pending ? style.cardScreening : ''} ${arriving ? style.cardArrive : ''}`} draggable={!locked} onClick={onOpen}>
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
      {flags.length ? (
        <div className={style.cardTags}>
          {flags.map(flag => (
            <span key={flag.key} className={`${style.badge} ${flag.tone === 'red' ? style.badgeRed : style.badgeOrange}`}>
              {flag.text}
            </span>
          ))}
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
      {stay != null || actionList.length ? (
        <div className={style.cardFoot}>
          {stay == null ? null : <span>{stay === 0 ? formatMessage({ id: 'cardStayToday' }) : formatMessage({ id: 'cardStay' }, { count: stay })}</span>}
          {actionList.length ? (
            <div
              className={style.cardActions}
              draggable
              onClick={event => event.stopPropagation()}
              onDragStart={event => {
                event.preventDefault();
                event.stopPropagation();
              }}
            >
              <ButtonGroup list={actionList} showLength={main.length ? 1 : 0} moreType="link" size={4} placement="bottomLeft" getPopupContainer={() => document.body} />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export default PipelineCard;
