import { useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { Button, Flex, Rate } from 'antd';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import InterviewTime, { SCHEDULE_TIME_UNIT } from './InterviewTimeField';
import MailTemplateEditor from './MailTemplateEditor';
import InterviewFeedbackFields, { FEEDBACK_RESULT, interviewRangeText } from './InterviewFeedbackFields';
import { OwnerSelect } from './JobCreateWizard';
import withLocale from './withLocale';
import style from './style.module.scss';

const TIME_FORMAT = 'YYYY-MM-DD HH:mm';

const earliestStart = () => dayjs().add(1, 'minute').startOf('minute');

const isHttpUrl = value => /^https?:\/\/\S+$/i.test(String(value || '').trim());

const ScheduleFields = createWithRemoteLoader({
  modules: ['components-core:FormInfo']
})(
  withLocale(({ remoteModules, application, events, hasEmail }) => {
    const [FormInfo] = remoteModules;
    const { Input, RadioGroup } = FormInfo.fields;
    const { formData } = FormInfo.useFormContext();
    const { formatMessage } = useIntl();
    const job = application.taJob;
    const time = formData?.interviewTime;
    const scheduledAt = time ? interviewRangeText(time) : '';
    const preview = useMemo(() => (scheduledAt ? { scheduledAt } : undefined), [scheduledAt]);
    return (
      <Flex vertical gap={16}>
        <section className={style.scheduleCard}>
          <FormInfo
            column={2}
            list={[
              <InterviewTime key="interviewTime" name="interviewTime" label={formatMessage({ id: 'interviewTime' })} rule="REQ INTERVIEW_TIME" events={events} />,
              <RadioGroup
                key="type"
                name="type"
                label={formatMessage({ id: 'interviewType' })}
                rule="REQ"
                options={[
                  { value: 'onsite', label: formatMessage({ id: 'interviewOnsite' }) },
                  { value: 'remote', label: formatMessage({ id: 'interviewRemote' }) }
                ]}
              />,
              formData?.type === 'remote' ? (
                <Input key="link" name="link" label={formatMessage({ id: 'interviewLink' })} rule="REQ HTTP_URL LEN-0-1000" placeholder="https://" block />
              ) : (
                <Input key="address" name="address" label={formatMessage({ id: 'interviewAddress' })} rule="REQ LEN-0-1000" block />
              )
            ]}
          />
        </section>
        {hasEmail ? (
          <section className={style.scheduleCard}>
            <h3 className={style.scheduleTitle}>{formatMessage({ id: 'interviewTemplate' })}</h3>
            <MailTemplateEditor language={job?.aiInterview?.language} jobName={job?.name} hint={formatMessage({ id: 'interviewTemplateHint' })} preview={preview} />
          </section>
        ) : (
          <div className={style.cellNote}>{formatMessage({ id: 'interviewNoEmail' })}</div>
        )}
      </Flex>
    );
  })
);

const RequestFields = createWithRemoteLoader({
  modules: ['components-core:FormInfo']
})(
  withLocale(({ remoteModules }) => {
    const [FormInfo] = remoteModules;
    const { Input, RadioGroup } = FormInfo.fields;
    const { formData } = FormInfo.useFormContext();
    const { formatMessage } = useIntl();
    return (
      <Flex vertical gap={12}>
        <div className={style.wizardHint}>{formatMessage({ id: 'feedbackRequestHint' })}</div>
        <FormInfo
          column={1}
          list={[
            <RadioGroup
              name="target"
              label={formatMessage({ id: 'feedbackRecipient' })}
              rule="REQ"
              options={[
                { value: 'user', label: formatMessage({ id: 'feedbackRecipientUser' }) },
                { value: 'email', label: formatMessage({ id: 'email' }) }
              ]}
            />,
            formData.target === 'email' ? <Input key="email" name="email" label={formatMessage({ id: 'email' })} rule="REQ EMAIL" /> : <OwnerSelect key="user" name="user" label={formatMessage({ id: 'feedbackRecipientUser' })} rule="REQ" />
          ]}
        />
      </Flex>
    );
  })
);

export const openScheduleModal = ({ formModal, formatMessage, message, application, interviews = [], onSubmit }) => {
  const job = application.taJob;
  const candidate = application.taCandidate;
  const hasEmail = !!candidate?.email;
  const current = interviews[0] && !interviews[0].feedbackAt ? interviews[0] : null;
  const upcoming = current?.endAt && dayjs(current.startAt).isAfter(dayjs());
  const events = interviews
    .filter(item => item !== current)
    .map(item => ({
      id: item.id,
      title: candidate?.name || '',
      start: new Date(item.startAt),
      end: item.endAt ? new Date(item.endAt) : dayjs(item.startAt).add(SCHEDULE_TIME_UNIT, 'minute').toDate()
    }));
  const api = formModal({
    title: formatMessage({ id: current ? 'interviewReschedule' : 'interviewSchedule' }),
    size: 'default',
    saveText: hasEmail ? formatMessage({ id: 'interviewSaveAndSend' }) : undefined,
    formProps: {
      data: {
        interviewTime: upcoming ? { startAt: current.startAt, endAt: current.endAt } : undefined,
        type: current?.type || 'onsite',
        address: current?.type === 'onsite' ? current.location : job?.location || '',
        link: current?.type === 'remote' ? current.location : '',
        humanSubject: job?.humanInterview?.subject || '',
        humanHtml: job?.humanInterview?.html || ''
      },
      rules: {
        HTTP_URL: value => ({ result: isHttpUrl(value), errMsg: formatMessage({ id: 'interviewLinkInvalid' }) }),
        INTERVIEW_TIME: value => ({ result: dayjs(value?.endAt).isAfter(earliestStart()), errMsg: formatMessage({ id: 'interviewTimePast' }) })
      },
      onSubmit: async values => {
        const earliest = earliestStart();
        const startAt = dayjs(values.interviewTime.startAt);
        const result = await onSubmit({
          startAt: (startAt.isBefore(earliest) ? earliest : startAt).toISOString(),
          endAt: dayjs(values.interviewTime.endAt).toISOString(),
          type: values.type,
          address: values.address,
          link: values.link,
          subject: hasEmail ? values.humanSubject : undefined,
          html: hasEmail ? values.humanHtml : undefined
        });
        if (!result) return false;
        if (result.mailStatus === 'failed') {
          message.warning(formatMessage({ id: 'interviewSavedMailFailed' }));
        } else {
          message.success(formatMessage({ id: result.mailStatus === 'sent' ? 'interviewSavedSent' : 'interviewSaved' }));
        }
        api.close();
      }
    },
    children: <ScheduleFields application={application} events={events} hasEmail={hasEmail} />
  });
};

export const openFeedbackModal = ({ formModal, formatMessage, message, interview, onSubmit }) => {
  const api = formModal({
    title: formatMessage({ id: 'feedbackTitle' }),
    size: 'small',
    formProps: {
      data: interview.feedback || {},
      onSubmit: async values => {
        const result = await onSubmit({ id: String(interview.id), result: values.result, rating: values.rating || 0, content: values.content });
        if (!result) return false;
        message.success(formatMessage({ id: 'feedbackSaved' }));
        api.close();
      }
    },
    children: <InterviewFeedbackFields />
  });
};

export const openFeedbackRequestModal = ({ formModal, formatMessage, message, interview, onSubmit }) => {
  const api = formModal({
    title: formatMessage({ id: 'feedbackRequest' }),
    size: 'small',
    saveText: formatMessage({ id: 'feedbackRequestSend' }),
    formProps: {
      data: { target: 'user' },
      onSubmit: async values => {
        const recipient = values.target === 'email' ? { email: values.email } : { userId: String(values.user?.id || values.user?.value || values.user || '') };
        const result = await onSubmit(Object.assign({ id: String(interview.id) }, recipient));
        if (!result) return false;
        message.success(formatMessage({ id: 'feedbackRequestSent' }));
        api.close();
      }
    },
    children: <RequestFields />
  });
};

const MAIL_STATUS = { sent: 'interviewMailSent', failed: 'interviewMailFailed', none: 'interviewMailNone' };
const REMINDER_STATUS = { pending: 'reminderPending', sending: 'reminderPending', sent: 'reminderSent', failed: 'reminderFailed', skipped: 'reminderSkipped' };

const stateOf = interview => {
  if (interview.feedbackAt) {
    return { label: 'interviewStateDone', tone: 'badgeGreen' };
  }
  return dayjs(interview.startAt).isAfter(dayjs()) ? { label: 'interviewStateUpcoming', tone: 'badgeBlue' } : { label: 'interviewStateWaiting', tone: 'badgeOrange' };
};

const ResendButton = ({ formatMessage, onClick }) => {
  const [loading, setLoading] = useState(false);
  return (
    <Button
      type="link"
      size="small"
      className={style.interviewResend}
      loading={loading}
      onClick={async () => {
        setLoading(true);
        try {
          await onClick();
        } finally {
          setLoading(false);
        }
      }}
    >
      {formatMessage({ id: 'interviewMailResend' })}
    </Button>
  );
};

const InterviewRound = ({ interview, formatMessage, latest, canSchedule, onSchedule, onFeedback, onRequest, onResend }) => {
  const state = stateOf(interview);
  const feedback = interview.feedbackAt ? interview.feedback : null;
  const requests = interview.feedbackRequests || [];
  const facts = [
    ['interviewType', formatMessage({ id: interview.type === 'remote' ? 'interviewRemote' : 'interviewOnsite' })],
    interview.type === 'remote'
      ? [
          'interviewLink',
          isHttpUrl(interview.location) ? (
            <a href={interview.location} target="_blank" rel="noopener noreferrer">
              {interview.location}
            </a>
          ) : (
            interview.location
          )
        ]
      : ['interviewAddress', interview.location],
    ...(feedback
      ? []
      : [
          [
            'interviewMail',
            <>
              {formatMessage({ id: MAIL_STATUS[interview.mailStatus] || 'interviewMailNone' })}
              {interview.mailStatus === 'failed' && canSchedule ? <ResendButton formatMessage={formatMessage} onClick={() => onResend(interview)} /> : null}
            </>
          ],
          ['interviewReminder', formatMessage({ id: REMINDER_STATUS[interview.reminderStatus] || 'reminderSkipped' })]
        ])
  ];
  return (
    <section className={style.interviewRound}>
      <div className={style.interviewTime}>
        <time>{interviewRangeText(interview)}</time>
        <span className={`${style.badge} ${style[state.tone]}`}>{formatMessage({ id: state.label })}</span>
      </div>
      <dl className={style.interviewFacts}>
        {facts.map(([id, value]) => (
          <div key={id}>
            <dt>{formatMessage({ id })}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {feedback ? (
        <div className={style.interviewFeedback}>
          <div className={style.interviewTime}>
            <span className={`${style.badge} ${style[FEEDBACK_RESULT[feedback.result]?.tone] || ''}`}>{FEEDBACK_RESULT[feedback.result] ? formatMessage({ id: FEEDBACK_RESULT[feedback.result].label }) : feedback.result}</span>
            {feedback.rating ? <Rate disabled value={feedback.rating} className={style.interviewRate} /> : null}
          </div>
          <p>{feedback.content}</p>
          <div className={style.cellNote}>{[feedback.author, dayjs(interview.feedbackAt).format(TIME_FORMAT)].filter(Boolean).join(' · ')}</div>
        </div>
      ) : (
        requests.map(item => (
          <div key={`${item.email}-${item.sentAt}`} className={style.interviewRequest}>
            {formatMessage({ id: 'feedbackRequestedTo' }, { name: item.name ? `${item.name} (${item.email})` : item.email, time: dayjs(item.sentAt).format('MM-DD HH:mm') })}
          </div>
        ))
      )}
      <Flex gap={8} wrap="wrap">
        <Button size="small" type={feedback ? 'default' : 'primary'} onClick={() => onFeedback(interview)}>
          {formatMessage({ id: feedback ? 'feedbackEdit' : 'feedbackFill' })}
        </Button>
        {feedback ? null : (
          <Button size="small" onClick={() => onRequest(interview)}>
            {formatMessage({ id: 'feedbackRequest' })}
          </Button>
        )}
        {latest && canSchedule ? (
          <Button size="small" onClick={onSchedule}>
            {formatMessage({ id: feedback ? 'interviewNextRound' : 'interviewReschedule' })}
          </Button>
        ) : null}
      </Flex>
    </section>
  );
};

const InterviewPanel = ({ interviews = [], canSchedule, formatMessage, onSchedule, onFeedback, onRequest, onResend }) => {
  if (!interviews.length && !canSchedule) {
    return null;
  }
  return (
    <div className={style.panel} style={{ marginBottom: 12 }}>
      <h3 className={style.panelTitle}>{formatMessage({ id: 'interviewPanel' })}</h3>
      {interviews.length ? (
        interviews.map((interview, index) => (
          <InterviewRound key={interview.id} interview={interview} latest={index === 0} canSchedule={canSchedule} formatMessage={formatMessage} onSchedule={onSchedule} onFeedback={onFeedback} onRequest={onRequest} onResend={onResend} />
        ))
      ) : (
        <>
          <div className={style.progressHint}>{formatMessage({ id: 'interviewPanelEmpty' })}</div>
          <Button type="primary" style={{ marginTop: 8 }} onClick={onSchedule}>
            {formatMessage({ id: 'interviewSchedule' })}
          </Button>
        </>
      )}
    </div>
  );
};

export default InterviewPanel;
