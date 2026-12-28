import { useMemo } from 'react';
import dayjs from 'dayjs';
import { App, Button, Flex, Tabs } from 'antd';
import { ClockCircleOutlined, EditOutlined, ExclamationCircleOutlined, LoadingOutlined, SendOutlined, StopOutlined, VideoCameraOutlined } from '@ant-design/icons';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { Page } from '@kne/system-layout';
import { useFetch } from '@kne/react-fetch';
import { applyAiInterviewRemote } from '../../preset';
import withLocale from './withLocale';
import { stageText } from './constants';
import StandardResume from './StandardResume';
import InterviewPanel, { openFeedbackModal, openFeedbackRequestModal, openScheduleModal } from './interviewArrange';
import { openRestoreModal } from './restorePipeline';
import { candidateActionsOf, initialsOf, interviewProgressOf, inviteActionsOf, previousStageOf, relativeTimeText, scoreTone, stageTone } from './helpers';
import style from './style.module.scss';

// 与 AI 面试系统打开报告时的数据组装保持一致
const buildReportData = interview => {
  const setting = interview.project?.setting || {};
  const options = interview.options || {};
  const skillMapping = new Map((setting.mappingGroups || []).map(item => [item.origin?.code, item.target]));
  return Object.assign({}, interview.report, {
    id: interview.id,
    not_display_list: (setting.hiddenGroups || [])
      .map(item => {
        const id = item && typeof item === 'object' ? item.code || item.id : item;
        return id ? { id, name: skillMapping.get(id) || item.name || id } : null;
      })
      .filter(Boolean),
    skillRange: setting.skillRange || {},
    oralRange: setting.oralRange || {},
    showCheatSuspect: !!setting.showCheatSuspect,
    behaviorMonitoring: interview.behaviorMonitoring || null,
    feedback: {
      hasCheat: !!interview.feedback?.hasCheat,
      hasException: !!interview.feedback?.hasException
    },
    clientUser: {
      name: interview.name,
      phone: interview.phone,
      email: interview.email,
      avatar: options.photoFileId,
      invitedTime: interview.invite?.createdAt,
      startTime: interview.startTime,
      completedTime: interview.endTime,
      questionList: interview.questionList,
      answers: interview.answers,
      rank: options.reportRank ? `${options.reportRank}/${options.reportRankUserTotal}` : void 0
    }
  });
};

const ReportView = createWithRemoteLoader({
  modules: ['ai-interview-flowup:ComponentPreset', 'ai-interview-flowup:InterviewReport', 'components-core:Global@useGlobalValue']
})(({ remoteModules, interview, apiHost }) => {
  const [ComponentPreset, InterviewReport, useGlobalValue] = remoteModules;
  const hostThemeToken = useGlobalValue('themeToken');
  const reportData = useMemo(() => buildReportData(interview), [interview]);
  const language = interview.project?.language;
  return (
    <ComponentPreset apiHost={apiHost} themeToken={hostThemeToken}>
      <InterviewReport data={reportData} language={language} locale={language} />
    </ComponentPreset>
  );
});

const BEHAVIOR_EVENT = {
  login: 'behaviorLogin',
  start: 'behaviorStart',
  end: 'behaviorEnd',
  complete: 'behaviorComplete',
  entry: 'behaviorEntry',
  leave: 'behaviorLeave',
  error: 'behaviorError',
  statistics: 'behaviorStatistics',
  recordResult: 'behaviorRecordResult',
  enterRoom: 'behaviorEnterRoom',
  deviceTesting: 'behaviorDeviceTesting',
  deviceTestingFirst: 'behaviorDeviceTestingFirst',
  environmentDetect: 'behaviorEnvironmentDetect',
  questionnaireEnter: 'behaviorQuestionnaireEnter',
  questionnaireSubmit: 'behaviorQuestionnaireSubmit'
};

const BEHAVIOR_TONE = { leave: 'behaviorWarn', error: 'behaviorDanger' };

const behaviorGroupsOf = events => {
  const groups = [];
  (events || [])
    .filter(item => BEHAVIOR_EVENT[item.type])
    .sort((left, right) => new Date(left.time) - new Date(right.time))
    .forEach(item => {
      const payload = item.payload || {};
      const time = item.time ? dayjs(item.time) : null;
      const date = time ? time.format('YYYY-MM-DD') : '';
      if (groups[groups.length - 1]?.date !== date) {
        groups.push({ date, items: [] });
      }
      groups[groups.length - 1].items.push({
        id: item.id,
        type: item.type,
        time: time ? time.format('HH:mm:ss') : '',
        detail: (item.type === 'error' && typeof payload.error === 'string' && payload.error) || payload.question?.title || payload.questionTitle || ''
      });
    });
  return groups;
};

const BehaviorTimeline = ({ events, formatMessage }) => {
  const groups = behaviorGroupsOf(events);
  if (!groups.length) {
    return <div className={style.empty}>{formatMessage({ id: 'empty' })}</div>;
  }
  return groups.map(group => (
    <section key={group.date} className={style.behaviorGroup}>
      <div className={style.behaviorDate}>{group.date}</div>
      <ol className={style.behaviorList}>
        {group.items.map(item => (
          <li key={item.id} className={[style.behaviorItem, style[BEHAVIOR_TONE[item.type]]].filter(Boolean).join(' ')}>
            <time className={style.behaviorTime}>{item.time}</time>
            <div className={style.behaviorBody}>
              <div className={style.behaviorTitle}>{formatMessage({ id: BEHAVIOR_EVENT[item.type] })}</div>
              {item.detail ? <div className={style.behaviorDetail}>{item.detail}</div> : null}
            </div>
          </li>
        ))}
      </ol>
    </section>
  ));
};

const PIPELINE_NOTE = {
  'auto screening': 'pipelineNoteAutoScreening',
  'screening passed': 'pipelineNoteScreeningPassed',
  'screening failed': 'pipelineNoteScreeningFailed',
  invited: 'pipelineNoteInvited',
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

const toneClass = tone =>
  ({
    green: style.badgeGreen,
    blue: style.badgeBlue,
    orange: style.badgeOrange,
    red: style.badgeRed,
    gray: style.badgeGray
  })[tone] || style.badge;

const INTERVIEW_PROGRESS = {
  notInvited: { label: 'cardAiNotInvited', hint: 'aiProgressNotInvited', tone: 'gray' },
  pending: { label: 'cardAiPending', hint: 'aiProgressPending', tone: 'orange' },
  expired: { label: 'pipelineInviteExpired', hint: 'aiProgressExpired', tone: 'gray' },
  progress: { label: 'cardAiProgress', hint: 'aiProgressRunning', tone: 'blue' },
  done: { label: 'aiProgressFetching', hint: 'aiProgressDone', tone: 'blue' },
  canceled: { label: 'pipelineInviteCanceled', hint: 'aiProgressCanceled', tone: 'gray' }
};

const INVITE_ACTION = {
  send: { label: 'inviteSend', api: 'applicationInvite', done: 'aiInviteSent' },
  resend: { label: 'aiInviteResend', api: 'inviteResend', done: 'aiInviteSent' },
  expires: { label: 'aiInviteExpires', api: 'inviteExpires', done: 'aiInviteExpiresSaved' }
};

const INVITE_DAYS = 14;

/** 邀请不能晚于职位截止日；职位没有截止日或已过期时不限制，交给服务端判断 */
const inviteDeadlineOf = job => (job?.deadline && !dayjs(job.deadline).isBefore(dayjs(), 'day') ? dayjs(job.deadline) : null);

const defaultExpiresOf = (invite, deadline) => {
  if (invite?.expiresAt && dayjs(invite.expiresAt).isAfter(dayjs())) {
    return dayjs(invite.expiresAt);
  }
  const next = dayjs().add(INVITE_DAYS, 'day');
  return deadline && deadline.isBefore(next) ? deadline : next;
};

const PROGRESS_ICON = {
  notInvited: <SendOutlined />,
  pending: <ClockCircleOutlined />,
  expired: <ExclamationCircleOutlined />,
  progress: <VideoCameraOutlined />,
  done: <LoadingOutlined />,
  canceled: <StopOutlined />
};

const InterviewProgress = ({ application, interview, invites, formatMessage, onAction }) => {
  const state = interviewProgressOf({ application, interview, invites });
  const { label, hint, tone } = INTERVIEW_PROGRESS[state];
  const invite = invites?.[0];
  const actions = inviteActionsOf({ state, application });
  const times = [
    ['aiProgressSentAt', invite?.lastSentAt],
    ['cardExpiresAt', ['pending', 'expired'].includes(state) ? invite?.expiresAt : null]
  ].filter(([, value]) => value);
  return (
    <div role="status">
      <div className={style.profileMain}>
        <span className={`${style.progressIcon} ${toneClass(tone)}`} aria-hidden="true">
          {PROGRESS_ICON[state]}
        </span>
        <div className={style.profileInfo}>
          <div className={style.progressTitle}>
            <h3 className={style.panelTitle}>{formatMessage({ id: 'cardAiStatus' })}</h3>
            <span className={`${style.badge} ${toneClass(tone)}`}>{formatMessage({ id: label })}</span>
          </div>
          <div className={style.progressHint}>{formatMessage({ id: hint })}</div>
        </div>
        {actions.length ? (
          <Flex gap={8} wrap="wrap" className={style.profileActions}>
            {actions.map(action => (
              <Button key={action} onClick={() => onAction(action, invite)}>
                {formatMessage({ id: INVITE_ACTION[action].label })}
              </Button>
            ))}
          </Flex>
        ) : null}
      </div>
      {times.length ? (
        <dl className={style.profileFacts}>
          {times.map(([id, value]) => (
            <div key={id}>
              <dt>{formatMessage({ id })}</dt>
              <dd>{dayjs(value).format('YYYY-MM-DD HH:mm')}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
};

const CandidateDetail = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:FormInfo@useFormModal', 'components-core:FormInfo', 'components-core:Modal@useConfirmModal', 'components-core:FilePreview', 'components-core:InfoPage@Flow']
})(
  withLocale(({ remoteModules, baseUrl, guard }) => {
    const [usePreset, useFormModal, FormInfo, useConfirmModal, FilePreview, Flow] = remoteModules;
    const { Input, TextArea, DatePicker } = FormInfo.fields;
    const { message } = App.useApp();
    const { ajax, apis } = usePreset();
    const { formatMessage } = useIntl();
    const { id } = useParams();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const formModal = useFormModal();
    const confirmModal = useConfirmModal();
    const { data, reload } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.applicationDetail, { params: { id } }));
    const { data: report, isLoading: reportLoading } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.applicationReport, { params: { id } }));
    const remoteReady = useMemo(() => !!report?.remote && applyAiInterviewRemote({ cdnUrl: report.remote.url, version: report.remote.version }), [report]);
    const application = data?.application;
    const parsed = data?.resume?.parsed || {};
    const tab = searchParams.get('tab') || 'report';
    const actions = candidateActionsOf(application?.stage, application?.taJob?.pipelineConfig);
    const flowItems = [
      ...(data?.logs || []).map(log => {
        const note = pipelineNoteText(formatMessage, log.note, log.toStage);
        const time = relativeTimeText(formatMessage, log.createdAt);
        return {
          key: `log-${log.id}`,
          at: log.createdAt,
          title: stageText(formatMessage, log.toStage),
          description: [note, log.actor === 'system' ? formatMessage({ id: 'pipelineActorSystem' }) : '', time].filter(Boolean).join(' · '),
          status: 'finish'
        };
      }),
      ...(data?.invites || []).map(invite => ({
        key: `invite-${invite.id}`,
        at: invite.createdAt,
        title: formatMessage({ id: 'pipelineInvite' }),
        description: INVITE_STATUS[invite.status] ? formatMessage({ id: INVITE_STATUS[invite.status] }) : invite.status || '',
        status: 'finish'
      }))
    ].sort((left, right) => new Date(left.at || 0) - new Date(right.at || 0));
    if (flowItems.length) {
      flowItems[flowItems.length - 1].status = 'process';
    }

    const post = async (api, payload) => {
      const { data: resData } = await ajax(Object.assign({}, api, { data: payload }));
      if (resData.code !== 0) {
        // ajax errorHandler 已提示，勿再 toast
        return null;
      }
      await reload();
      return resData.data;
    };

    const openInvite = (action, invite) => {
      const { label, api, done } = INVITE_ACTION[action];
      const deadline = inviteDeadlineOf(application.taJob);
      const modalApi = formModal({
        title: formatMessage({ id: label }),
        size: 'small',
        formProps: {
          data: { expires: defaultExpiresOf(invite, deadline).format('YYYY-MM-DD') },
          onSubmit: async values => {
            const result = await post(apis.talentSaas.tenant.ta[api], { id: String(action === 'send' ? id : invite.id), expires: dayjs(values.expires).endOf('day').toISOString() });
            if (!result) return false;
            message.success(formatMessage({ id: done }));
            modalApi.close();
          }
        },
        children: (
          <FormInfo
            column={1}
            list={[<DatePicker name="expires" label={formatMessage({ id: 'cardExpiresAt' })} rule="REQ" interceptor="date-string" disabledDate={date => date.isBefore(dayjs(), 'day') || (!!deadline && date.isAfter(deadline, 'day'))} />]}
          />
        )
      });
    };

    const taApis = apis.talentSaas.tenant.ta;
    const modalContext = { formModal, formatMessage, message };
    const openSchedule = () => openScheduleModal({ formModal, formatMessage, message, application, interviews: data?.interviews || [], onSubmit: values => post(taApis.interviewSchedule, Object.assign({ id: String(id) }, values)) });
    const resendInvitation = async interview => {
      const result = await post(taApis.interviewResend, { id: String(interview.id) });
      if (result) {
        message.success(formatMessage({ id: 'interviewMailResent' }));
      }
    };
    const openFeedback = interview => openFeedbackModal({ ...modalContext, interview, onSubmit: values => post(taApis.interviewFeedback, values) });
    const openFeedbackRequest = interview => openFeedbackRequestModal({ ...modalContext, interview, onSubmit: values => post(taApis.interviewFeedbackRequest, values) });

    const openFlag = () => {
      const api = formModal({
        title: formatMessage({ id: application.flag ? 'flagEdit' : 'flagAdd' }),
        size: 'small',
        formProps: {
          data: { flag: application.flag || '' },
          onSubmit: async values => {
            const result = await post(apis.talentSaas.tenant.ta.applicationFlag, { id, flag: values.flag });
            if (!result) return false;
            api.close();
          }
        },
        children: <FormInfo column={1} list={[<Input name="flag" label={formatMessage({ id: 'flag' })} placeholder={formatMessage({ id: 'flagPlaceholder' })} maxLength={20} showCount autoFocus />]} />
      });
    };

    const restore = () =>
      openRestoreModal({
        formModal,
        FormInfo,
        formatMessage,
        job: application.taJob,
        defaultStage: previousStageOf(data?.logs),
        onRestore: stage => post(apis.talentSaas.tenant.ta.applicationAdvance, { id, stage }).then(result => result != null)
      });

    if (!application) {
      const loading = <Page back title={formatMessage({ id: 'candidates' })} />;
      return typeof guard === 'function' ? guard(loading) : loading;
    }

    const page = (
      <Page
        back
        title={application.taCandidate?.name}
        extra={
          <Flex gap={8} wrap="wrap">
            {actions.restore ? (
              <Button type="primary" onClick={restore}>
                {formatMessage({ id: 'restore' })}
              </Button>
            ) : null}
            {actions.advance ? (
              <Button type="primary" onClick={() => post(apis.talentSaas.tenant.ta.applicationAdvance, { id })}>
                {formatMessage({ id: 'advance' })}
              </Button>
            ) : null}
            {actions.archive ? (
              <Button
                onClick={() =>
                  confirmModal({
                    title: formatMessage({ id: 'confirmArchive' }),
                    onConfirm: () => post(apis.talentSaas.tenant.ta.applicationArchive, { id, reason: 'manual' })
                  })
                }
              >
                {formatMessage({ id: 'archive' })}
              </Button>
            ) : null}
          </Flex>
        }
      >
        <div className={style.muted} style={{ marginBottom: 8 }}>
          {application.taJob?.name ? (
            <button type="button" className={style.chip} onClick={() => navigate(`${baseUrl}/jobs/${application.jobId || application.taJob?.id}`)}>
              {application.taJob.name}
            </button>
          ) : null}
          / {application.taCandidate?.name}
        </div>
        <div className={`${style.panel} ${style.profile}`}>
          <div className={style.profileMain}>
            <span className={style.profileAvatar}>{initialsOf(application.taCandidate?.name)}</span>
            <div className={style.profileInfo}>
              <div className={style.profileName}>
                <span>{application.taCandidate?.name}</span>
                <span className={`${style.badge} ${toneClass(stageTone(application.stage))}`}>{stageText(formatMessage, application.stage)}</span>
              </div>
              <div className={style.profileContact}>
                {[application.taCandidate?.email, application.taCandidate?.phone].filter(Boolean).map(value => (
                  <span key={value}>{value}</span>
                ))}
              </div>
            </div>
            {actions.schedule || actions.offer || actions.hire ? (
              <Flex gap={8} wrap="wrap" className={style.profileActions}>
                {actions.schedule ? <Button onClick={openSchedule}>{formatMessage({ id: 'interviewSchedule' })}</Button> : null}
                {actions.offer ? <Button onClick={() => post(apis.talentSaas.tenant.ta.offer, { id })}>{formatMessage({ id: 'sendOffer' })}</Button> : null}
                {actions.hire ? <Button onClick={() => post(apis.talentSaas.tenant.ta.hire, { id })}>{formatMessage({ id: 'markHired' })}</Button> : null}
              </Flex>
            ) : null}
          </div>
          <dl className={style.profileFacts}>
            {application.aiScore != null ? (
              <div>
                <dt>{formatMessage({ id: 'cardAiScore' })}</dt>
                <dd>
                  <span className={`${style.badge} ${toneClass(scoreTone(application.aiScore))}`}>{application.aiScore}</span>
                </dd>
              </div>
            ) : null}
            <div>
              <dt>{formatMessage({ id: 'channel' })}</dt>
              <dd>{application.taChannel?.name || '-'}</dd>
            </div>
            <div>
              <dt>{formatMessage({ id: 'contact' })}</dt>
              <dd>{application.taJob?.ownerName || '-'}</dd>
            </div>
            <div>
              <dt>{formatMessage({ id: 'flag' })}</dt>
              <dd>
                {application.flag || '-'}
                {actions.flag ? <Button type="text" size="small" icon={<EditOutlined />} aria-label={`${formatMessage({ id: 'edit' })} ${formatMessage({ id: 'flag' })}`} onClick={openFlag} /> : null}
              </dd>
            </div>
          </dl>
        </div>
        <Tabs
          activeKey={tab}
          onChange={key => setSearchParams({ tab: key })}
          items={[
            { key: 'report', label: formatMessage({ id: 'aiInterview' }) },
            { key: 'behavior', label: formatMessage({ id: 'behaviorLog' }) },
            { key: 'resume', label: formatMessage({ id: 'standardResume' }) },
            { key: 'file', label: formatMessage({ id: 'originalResume' }) }
          ]}
        />
        <div className={style.candidateDetailGrid}>
          <div className={style.panel}>
            {tab === 'report' && !reportLoading ? (
              report?.interview?.report && remoteReady ? (
                <ReportView interview={report.interview} apiHost={report.apiHost} />
              ) : (
                <InterviewProgress application={application} interview={report?.interview} invites={data?.invites} formatMessage={formatMessage} onAction={openInvite} />
              )
            ) : null}
            {tab === 'behavior' && !reportLoading ? <BehaviorTimeline events={report?.interview?.userEvents} formatMessage={formatMessage} /> : null}
            {tab === 'resume' ? (
              <StandardResume
                data={parsed}
                fallback={application.taCandidate}
                formatMessage={formatMessage}
                editable
                formModal={formModal}
                confirmModal={confirmModal}
                onSave={next => post(apis.talentSaas.tenant.ta.applicationResume, { id, resume: next }).then(result => result != null)}
              />
            ) : null}
            {tab === 'file' ? (
              data.resume?.fileId ? (
                <div className={style.resumeOriginal}>
                  <FilePreview id={String(data.resume.fileId)} filename={data.resume.filename || parsed.filename} />
                </div>
              ) : (
                <div className={style.empty}>{formatMessage({ id: 'empty' })}</div>
              )
            ) : null}
          </div>
          <div>
            <InterviewPanel interviews={data.interviews} canSchedule={actions.schedule} formatMessage={formatMessage} onSchedule={openSchedule} onFeedback={openFeedback} onRequest={openFeedbackRequest} onResend={resendInvitation} />
            <div className={style.panel} style={{ marginBottom: 12 }}>
              <h3 className={style.panelTitle}>{formatMessage({ id: 'note' })}</h3>
              <Button
                style={{ margin: '8px 0' }}
                onClick={() => {
                  const api = formModal({
                    title: formatMessage({ id: 'note' }),
                    size: 'small',
                    formProps: {
                      onSubmit: async values => {
                        const result = await post(apis.talentSaas.tenant.ta.note, { id, content: values.content });
                        if (!result) return false;
                        api.close();
                      }
                    },
                    children: <FormInfo column={1} list={[<TextArea name="content" label={formatMessage({ id: 'note' })} rule="REQ" block />]} />
                  });
                }}
              >
                {formatMessage({ id: 'note' })}
              </Button>
              {(data.notes || []).map(note => (
                <div key={note.id} className={style.muted} style={{ marginTop: 6 }}>
                  {note.content}
                </div>
              ))}
            </div>
            <div className={style.panel}>
              <h3 className={style.panelTitle}>{formatMessage({ id: 'pipeline' })}</h3>
              <Flow type="dot" current={Math.max(flowItems.length - 1, 0)} dataSource={flowItems} empty={<div className={style.empty}>{formatMessage({ id: 'empty' })}</div>} />
            </div>
          </div>
        </div>
      </Page>
    );
    return typeof guard === 'function' ? guard(page) : page;
  })
);

export default CandidateDetail;
