import { useEffect, useMemo, useRef } from 'react';
import dayjs from 'dayjs';
import { App, Button, Tabs } from 'antd';
import {
  CalendarOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  CloseOutlined,
  EditOutlined,
  HistoryOutlined,
  ExclamationCircleOutlined,
  InboxOutlined,
  LinkOutlined,
  LoadingOutlined,
  MailOutlined,
  PlusOutlined,
  SendOutlined,
  StopOutlined,
  VideoCameraOutlined
} from '@ant-design/icons';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { Page } from '@kne/system-layout';
import { useFetch } from '@kne/react-fetch';
import { applyAiInterviewRemote } from '../../preset';
import withLocale from './withLocale';
import { boardStageOf, stageText } from './constants';
import StandardResume from './StandardResume';
import AiScoreBadge, { hasAiResult } from './AiScoreBadge';
import createCandidateActions from './candidateActions';
import { STAGE_ACTIONS } from './stageActions';
import { CurrentStageInfo, pipelineItemsOf, stageVisitsOf } from './stageRecord';
import { flagsOf, initialsOf, interviewProgressOf, relativeDays, stageTone } from './helpers';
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
    return (
      <div className={style.tabPlaceholder} role="status">
        <span className={`${style.progressIcon} ${style.badgeGray}`} aria-hidden="true">
          <HistoryOutlined />
        </span>
        <h3 className={style.panelTitle}>{formatMessage({ id: 'behaviorLog' })}</h3>
        <div className={style.progressHint}>{formatMessage({ id: 'behaviorEmpty' })}</div>
      </div>
    );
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

const ACTION_ICON = {
  inviteSend: <SendOutlined />,
  inviteResend: <SendOutlined />,
  inviteExpires: <ClockCircleOutlined />,
  inviteCancel: <StopOutlined />,
  feedbackRequest: <LinkOutlined />,
  reschedule: <CalendarOutlined />,
  interviewResend: <MailOutlined />,
  nextRound: <CalendarOutlined />,
  feedbackEdit: <EditOutlined />,
  offerResend: <SendOutlined />
};

const PROGRESS_ICON = {
  notInvited: <SendOutlined />,
  pending: <ClockCircleOutlined />,
  expired: <ExclamationCircleOutlined />,
  progress: <VideoCameraOutlined />,
  done: <LoadingOutlined />,
  canceled: <StopOutlined />
};

const InterviewProgress = ({ application, interview, invites, formatMessage }) => {
  const state = interviewProgressOf({ application, interview, invites });
  const { label, hint, tone } = INTERVIEW_PROGRESS[state];
  const invite = invites?.[0];
  const times = [
    ['aiProgressSentAt', invite?.lastSentAt],
    ['cardExpiresAt', ['pending', 'expired'].includes(state) ? invite?.expiresAt : null]
  ].filter(([, value]) => value);
  return (
    <div className={style.tabPlaceholder} role="status">
      <span className={`${style.progressIcon} ${toneClass(tone)}`} aria-hidden="true">
        {PROGRESS_ICON[state]}
      </span>
      <div className={style.progressTitle}>
        <h3 className={style.panelTitle}>{formatMessage({ id: 'cardAiStatus' })}</h3>
        <span className={`${style.badge} ${toneClass(tone)}`}>{formatMessage({ id: label })}</span>
      </div>
      <div className={style.progressHint}>{formatMessage({ id: hint })}</div>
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
  modules: [
    'components-core:Global@usePreset',
    'components-core:FormInfo@useFormModal',
    'components-core:FormInfo',
    'components-core:Modal@useConfirmModal',
    'components-core:FilePreview',
    'components-core:InfoPage@Flow',
    'components-core:LoadingButton',
    'components-core:Common@SimpleBar'
  ]
})(
  withLocale(({ remoteModules, baseUrl, guard }) => {
    const [usePreset, useFormModal, FormInfo, useConfirmModal, FilePreview, Flow, LoadingButton, SimpleBar] = remoteModules;
    const { message } = App.useApp();
    const { ajax, apis } = usePreset();
    const { formatMessage } = useIntl();
    const { id } = useParams();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const formModal = useFormModal();
    const confirmModal = useConfirmModal();
    const { data, reload } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.applicationDetail, { params: { id } }));
    const { data: report, isLoading: reportLoading, reload: reloadReport } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.applicationReport, { params: { id } }));
    const remoteReady = useMemo(() => !!report?.remote && applyAiInterviewRemote({ cdnUrl: report.remote.url, version: report.remote.version }), [report]);
    // 报告实时获取，比定时同步的分数新：报告不可用时不展示已存的 0 分和排名
    const application = data?.application
      ? Object.assign({}, data.application, { offerError: data.offerError }, report?.interview?.report?.status === 'failed' ? { interviewStatus: 'report_failed', aiScore: null, aiRank: null } : null)
      : undefined;
    // Offer 在后台发送，发送期间定时刷新直到有结果
    const offerSending = application?.offerStatus === 'sending';
    const reloadRef = useRef(reload);
    reloadRef.current = reload;
    useEffect(() => {
      if (!offerSending) {
        return undefined;
      }
      const timer = setInterval(() => reloadRef.current(), 5000);
      return () => clearInterval(timer);
    }, [offerSending]);
    const parsed = data?.resume?.parsed || {};
    const tab = searchParams.get('tab') || 'report';
    const post = async (api, payload) => {
      const { data: resData } = await ajax(Object.assign({}, api, { data: payload }));
      if (resData.code !== 0) {
        // ajax errorHandler 已提示，勿再 toast
        return null;
      }
      await reload();
      return resData.data;
    };

    if (!application) {
      const loading = <Page back title={formatMessage({ id: 'candidates' })} />;
      return typeof guard === 'function' ? guard(loading) : loading;
    }

    const { main, common } = createCandidateActions({
      formModal,
      confirmModal,
      FormInfo,
      formatMessage,
      message,
      ajax,
      apis: apis.talentSaas.tenant.ta,
      uploadFile: apis.file.upload,
      onChanged: () => Promise.all([reload(), reloadReport()])
    })({ application, interview: report?.interview, invites: data.invites, interviews: data.interviews, logs: data.logs });
    const { TextArea } = FormInfo.fields;
    const editNote = note => {
      const modalApi = formModal({
        title: formatMessage({ id: 'noteEdit' }),
        size: 'small',
        formProps: {
          data: { content: note.content },
          onSubmit: async values => {
            const result = await post(apis.talentSaas.tenant.ta.noteUpdate, { id: String(note.id), content: values.content });
            if (!result) return false;
            modalApi.close();
          }
        },
        children: <FormInfo column={1} list={[<TextArea name="content" label={formatMessage({ id: 'note' })} rule="REQ" block />]} />
      });
    };
    const removeNote = note =>
      confirmModal({
        title: formatMessage({ id: 'confirmNoteRemove' }),
        danger: true,
        onConfirm: () => post(apis.talentSaas.tenant.ta.noteRemove, { id: String(note.id) })
      });
    // 打开报告时服务端会更新系统标记，取两次请求中较新的一份
    const flagSource = report?.application && new Date(report.application.updatedAt) > new Date(application.updatedAt) ? report.application : application;
    const flags = flagsOf(formatMessage, Object.assign({}, application, { riskFlags: flagSource.riskFlags }));
    const removeFlag = flag =>
      confirmModal({
        title: formatMessage({ id: 'confirmFlagRemove' }, { name: flag.text }),
        danger: true,
        onConfirm: () => post(apis.talentSaas.tenant.ta.applicationFlagRemove, { id: String(application.id), key: flag.key })
      });
    const flowItems = pipelineItemsOf({ application, logs: data.logs, invites: data.invites, interviews: data.interviews, formatMessage });
    const stayDays = relativeDays(stageVisitsOf(data.logs).pop()?.enteredAt);
    // 简历、备注在各自的区域内操作，顶部和当前阶段卡片只留流程操作与归档
    const { note: noteAction, archive: archiveAction } = Object.fromEntries(common.map(item => [item.key, item]));
    const [primary, ...others] = main;
    // 当前阶段卡片分三层：要做的事、其他操作、去留决定（归档 / 推进）；推进本身是主操作时只在底部突出
    const isForward = item => ['advance', 'hire'].includes(item.key);
    const forwardAction = main.find(isForward);
    const stepAction = primary && !isForward(primary) ? primary : null;
    const moreActions = others.filter(item => !isForward(item));
    const mainButtons = primary ? [Object.assign({}, primary, { type: 'primary' }), ...others] : [];

    const page = (
      <Page back title={application.taCandidate?.name} buttonProps={{ showLength: 2, list: archiveAction ? [...mainButtons, archiveAction] : mainButtons }}>
        <nav className={style.breadcrumb}>
          {application.taJob?.name ? (
            <>
              <button type="button" className={style.breadcrumbLink} onClick={() => navigate(`${baseUrl}/jobs/${application.jobId || application.taJob?.id}`)}>
                {application.taJob.name}
              </button>
              <span className={style.breadcrumbSep} aria-hidden="true">
                /
              </span>
            </>
          ) : null}
          <span className={style.breadcrumbCurrent} aria-current="page">
            {application.taCandidate?.name}
          </span>
        </nav>
        <div className={`${style.panel} ${style.profile}`}>
          <div className={style.profileMain}>
            <span className={style.profileAvatar}>{initialsOf(application.taCandidate?.name)}</span>
            <div className={style.profileInfo}>
              <div className={style.profileName}>
                <span>{application.taCandidate?.name}</span>
                <span className={`${style.badge} ${toneClass(stageTone(boardStageOf(application.stage)))}`}>{stageText(formatMessage, application.stage)}</span>
              </div>
              <div className={style.profileContact}>
                {[application.taCandidate?.email, application.taCandidate?.phone].filter(Boolean).map(value => (
                  <span key={value}>{value}</span>
                ))}
              </div>
            </div>
          </div>
          <dl className={style.profileFacts}>
            {hasAiResult(application) ? (
              <div>
                <dt>{formatMessage({ id: 'cardAiScore' })}</dt>
                <dd>
                  <AiScoreBadge item={application} formatMessage={formatMessage} />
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
            {flags.length ? (
              <div>
                <dt>{formatMessage({ id: 'flag' })}</dt>
                <dd>
                  <span className={style.flagCell}>
                    {flags.map(flag => (
                      <span key={flag.key} className={`${style.badge} ${toneClass(flag.tone)}`}>
                        {flag.text}
                        <button type="button" className={style.flagRemove} title={formatMessage({ id: 'flagRemove' })} aria-label={`${formatMessage({ id: 'flagRemove' })} ${flag.text}`} onClick={() => removeFlag(flag)}>
                          <CloseOutlined />
                        </button>
                      </span>
                    ))}
                  </span>
                </dd>
              </div>
            ) : null}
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
                <InterviewProgress application={application} interview={report?.interview} invites={data?.invites} formatMessage={formatMessage} />
              )
            ) : null}
            {tab === 'behavior' && !reportLoading ? <BehaviorTimeline events={report?.interview?.userEvents} formatMessage={formatMessage} /> : null}
            {tab === 'resume' ? (
              <StandardResume
                data={parsed}
                fallback={application.taCandidate}
                formatMessage={formatMessage}
                editable={STAGE_ACTIONS[boardStageOf(application.stage)]?.common.includes('resume')}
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
            <section className={`${style.panel} ${style.currentStage}`}>
              <div className={style.currentStageHead}>
                <div className={style.cellNote}>{formatMessage({ id: 'currentStage' })}</div>
                <h3 className={style.currentStageName}>{stageText(formatMessage, application.stage)}</h3>
                {stayDays === '' ? null : <span className={style.cellNote}>{stayDays ? formatMessage({ id: 'cardStay' }, { count: stayDays }) : formatMessage({ id: 'cardStayToday' })}</span>}
              </div>
              <CurrentStageInfo application={application} logs={data.logs} invites={data.invites} interviews={data.interviews} formatMessage={formatMessage} />
              {stepAction ? (
                <LoadingButton block type="primary" onClick={stepAction.onClick}>
                  {stepAction.children}
                </LoadingButton>
              ) : null}
              {moreActions.length ? (
                <div className={style.currentStageMore}>
                  {moreActions.map(({ key, children, danger, onClick }) => (
                    <LoadingButton key={key} block type="text" danger={danger} icon={ACTION_ICON[key]} onClick={onClick}>
                      {children}
                    </LoadingButton>
                  ))}
                </div>
              ) : null}
              {archiveAction || forwardAction ? (
                <div className={style.currentStageFoot}>
                  {archiveAction ? (
                    <Button danger icon={<InboxOutlined />} onClick={archiveAction.onClick}>
                      {archiveAction.children}
                    </Button>
                  ) : null}
                  {forwardAction ? (
                    <LoadingButton type={stepAction ? 'default' : 'primary'} onClick={forwardAction.onClick}>
                      {forwardAction.children}
                    </LoadingButton>
                  ) : null}
                </div>
              ) : null}
            </section>
            <div className={style.panel} style={{ marginBottom: 12 }}>
              <div className={style.noteHead}>
                <h3 className={style.panelTitle}>{formatMessage({ id: 'note' })}</h3>
                {noteAction ? (
                  <Button type="text" size="small" icon={<PlusOutlined />} onClick={noteAction.onClick}>
                    {noteAction.children}
                  </Button>
                ) : null}
              </div>
              {data.notes?.length ? null : <div className={style.progressHint}>{formatMessage({ id: 'noteEmpty' })}</div>}
              {(data.notes || []).map(note => (
                <div key={note.id} className={style.noteItem}>
                  <div className={style.noteContent}>{note.content}</div>
                  <Button type="text" size="small" icon={<EditOutlined />} title={formatMessage({ id: 'noteEdit' })} aria-label={formatMessage({ id: 'noteEdit' })} onClick={() => editNote(note)} />
                  <Button type="text" size="small" danger icon={<DeleteOutlined />} title={formatMessage({ id: 'noteRemove' })} aria-label={formatMessage({ id: 'noteRemove' })} onClick={() => removeNote(note)} />
                </div>
              ))}
            </div>
            <div className={`${style.panel} ${style.pipelinePanel}`}>
              <h3 className={style.panelTitle}>{formatMessage({ id: 'pipeline' })}</h3>
              <SimpleBar className={style.pipelineScroll}>
                <div className={style.pipelineBody}>
                  <Flow type="dot" current={Math.max(flowItems.length - 1, 0)} dataSource={flowItems} empty={<div className={style.empty}>{formatMessage({ id: 'empty' })}</div>} />
                </div>
              </SimpleBar>
            </div>
          </div>
        </div>
      </Page>
    );
    return typeof guard === 'function' ? guard(page) : page;
  })
);

export default CandidateDetail;
