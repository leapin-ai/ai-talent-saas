import { useEffect, useMemo, useRef, useState } from 'react';
import { App, Tabs } from 'antd';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { Page } from '@kne/system-layout';
import { useFetch } from '@kne/react-fetch';
import withLocale from './withLocale';
import JobInsights from './JobInsights';
import JobSetup from './JobSetup';
import PipelineCard, { archiveReasonOf } from './PipelineCard';
import { STAGE_LABEL, FILTER_STAGES, STAGES, canMoveStage, jobStatusText, pipelineStages } from './constants';
import { interviewDoneFilterOf } from './helpers';
import { LoadMore, useBoardPaging } from './boardPaging';
import BatchUpload from './BatchUpload';
import { openInviteModal } from './InviteCandidate';
import { openRestoreModal } from './restorePipeline';
import createCandidateActions from './candidateActions';
import candidateColumns from './candidateColumns';
import style from './style.module.scss';

const toneClass = tone =>
  ({
    green: style.badgeGreen,
    blue: style.badgeBlue,
    orange: style.badgeOrange,
    red: style.badgeRed,
    gray: style.badgeGray
  })[tone] || style.badge;

const JobDetail = createWithRemoteLoader({
  modules: [
    'components-core:Global@usePreset',
    'components-core:FormInfo',
    'components-core:FormInfo@useFormModal',
    'components-core:Modal@useConfirmModal',
    'components-core:TablePage',
    'components-core:Filter',
    'components-core:Common@SimpleBar',
    'components-core:ButtonGroup'
  ]
})(
  withLocale(({ remoteModules, baseUrl, guard }) => {
    const [usePreset, FormInfo, useFormModal, useConfirmModal, TablePage, Filter, SimpleBar, ButtonGroup] = remoteModules;
    const { SuperSelectFilterItem } = Filter.fields;
    const { ajax, apis } = usePreset();
    const { formatMessage } = useIntl();
    const { message } = App.useApp();
    const { id } = useParams();
    const [searchParams, setSearchParams] = useSearchParams();
    const navigate = useNavigate();
    const formModal = useFormModal();
    const confirmModal = useConfirmModal();
    const tab = searchParams.get('tab') || 'pipeline';
    const { data: job, reload } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.jobDetail, { params: { id } }));
    const { data: board, reload: reloadBoard } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.pipeline, { params: { id } }));
    const { data: insights, error: insightsError, reload: reloadInsights } = useFetch(tab === 'insights' ? Object.assign({}, apis.talentSaas.tenant.ta.jobInsights, { params: { id } }) : { auto: false });
    const candidateTableRef = useRef(null);
    const [filterValue, setFilterValue] = useState([]);
    const [listKey, setListKey] = useState(0);
    const doneFilter = interviewDoneFilterOf(formatMessage);
    const showCandidates = value => {
      setFilterValue(value);
      // TablePage 受控 filter.value 变更不会触发 reload，需重挂载
      setListKey(key => key + 1);
      setSearchParams({ tab: 'candidates' });
    };
    const showReadyReports = () => showCandidates(doneFilter.value);
    const showArchived = () => showCandidates([{ name: 'stage', label: formatMessage({ id: 'stage' }), value: { value: 'archived', label: formatMessage({ id: STAGE_LABEL.archived }) } }]);
    const [batchOpen, setBatchOpen] = useState(false);
    const [dragging, setDragging] = useState(null);
    const [dropStage, setDropStage] = useState('');
    const [screeningPlay, setScreeningPlay] = useState(null);
    const [arrivedId, setArrivedId] = useState('');
    const shareChannel = useMemo(() => (job?.channels || []).find(item => item.type === 'share') || (job?.channels || [])[0], [job]);
    const { columns: boardColumns, loadMore } = useBoardPaging({
      board,
      fetchPage: async ({ stage, currentPage }) => {
        const { data: resData } = await ajax(Object.assign({}, apis.talentSaas.tenant.ta.pipelineColumn, { params: { id, stage, currentPage } }));
        return resData.code === 0 ? resData.data : null;
      }
    });
    const archivedColumn = boardColumns.find(column => column.stage === 'archived');
    const playId = screeningPlay ? String(screeningPlay.id) : '';
    const boardPlayItem = playId ? boardColumns.flatMap(column => column.items || []).find(item => String(item.id) === playId) : null;
    const playCard = screeningPlay ? Object.assign({}, boardPlayItem || screeningPlay.card, { stage: 'applied', screeningPending: true }) : null;
    const withoutPlay = items => (playId ? (items || []).filter(item => String(item.id) !== playId) : items || []);
    const archivedItems = withoutPlay(archivedColumn?.items).slice(0, 20);
    const archivedTotal = Math.max(0, (archivedColumn?.total || 0) - (playId && (archivedColumn?.items || []).some(item => String(item.id) === playId) ? 1 : 0));
    const screeningOn = job?.pipelineConfig?.screening !== false && job?.screeningRules?.enabled !== false;
    const startScreeningPlay = (application, candidate, failed) => {
      if (!screeningOn || !application?.id) {
        return;
      }
      setArrivedId('');
      setScreeningPlay({
        id: application.id,
        failed: !!failed,
        card: {
          id: application.id,
          stage: 'applied',
          appliedAt: application.appliedAt,
          createdAt: application.createdAt,
          taCandidate: candidate || application.taCandidate || {},
          taChannel: application.taChannel,
          screeningResult: {}
        }
      });
    };
    useEffect(() => {
      if (!screeningPlay) {
        return undefined;
      }
      const timer = window.setTimeout(() => {
        if (screeningPlay.failed) {
          message.warning(formatMessage({ id: 'batchScreeningFailed' }));
        }
        setArrivedId(String(screeningPlay.id));
        setScreeningPlay(null);
      }, 1400);
      return () => window.clearTimeout(timer);
    }, [screeningPlay, formatMessage, message]);
    useEffect(() => {
      if (!arrivedId) {
        return undefined;
      }
      const timer = window.setTimeout(() => setArrivedId(''), 400);
      return () => window.clearTimeout(timer);
    }, [arrivedId]);
    const restoreCandidate = (applicationId, after) =>
      openRestoreModal({
        formModal,
        FormInfo,
        formatMessage,
        job,
        onRestore: async stage => {
          const result = await post(apis.talentSaas.tenant.ta.applicationAdvance, { id: applicationId, stage });
          if (!result) {
            return false;
          }
          if (stage === 'applied') {
            startScreeningPlay(result.application, result.application?.taCandidate, result.application?.archivedReason === 'screening failed' || result.application?.stage === 'archived');
          }
          reloadBoard();
          candidateTableRef.current?.reload();
          if (after) {
            after();
          }
          return true;
        }
      });
    const columns = useMemo(() => {
      const source = board ? boardColumns : STAGES.map(stage => ({ stage, items: [], total: 0 }));
      return pipelineStages(job?.pipelineConfig).map(stage => {
        const column = source.find(item => item.stage === stage) || { stage, items: [], total: 0 };
        if (!playCard) {
          return column;
        }
        const had = (column.items || []).some(item => String(item.id) === playId);
        const items = (column.items || []).filter(item => String(item.id) !== playId);
        const total = Math.max(0, (column.total || 0) - (had ? 1 : 0));
        if (stage !== 'applied') {
          return Object.assign({}, column, { items, total });
        }
        return Object.assign({}, column, { items: [playCard].concat(items), total: total + 1 });
      });
    }, [board, boardColumns, job, playCard, playId]);
    const readyReports = board?.readyReports || 0;
    const findBoardItem = applicationId => boardColumns.flatMap(column => column.items).find(item => String(item.id) === String(applicationId));
    const startDrag = (event, item) => {
      if (!canMoveStage(item.stage, 'archived', job?.pipelineConfig) && item.stage !== 'archived') {
        event.preventDefault();
        return;
      }
      event.dataTransfer.setData('text/plain', String(item.id));
      event.dataTransfer.effectAllowed = 'move';
      setDragging({ id: item.id, stage: item.stage });
    };
    const allowDrop = (event, stage) => {
      if (!dragging) {
        return;
      }
      event.preventDefault();
      const allowed = canMoveStage(dragging.stage, stage, job?.pipelineConfig);
      event.dataTransfer.dropEffect = allowed ? 'move' : 'none';
      setDropStage(stage);
    };
    const dropToStage = async (event, stage) => {
      event.preventDefault();
      const applicationId = event.dataTransfer.getData('text/plain') || dragging?.id;
      const item = findBoardItem(applicationId) || dragging;
      setDropStage('');
      setDragging(null);
      if (!applicationId || !item || !canMoveStage(item.stage, stage, job?.pipelineConfig)) {
        return;
      }
      if (stage === 'archived') {
        // 拖入归档与点击归档一样，可以填写归档理由
        actionsOf({ application: Object.assign({}, item, { taJob: job }) })
          .common.find(action => action.key === 'archive')
          ?.onClick();
        return;
      }
      const result = await post(apis.talentSaas.tenant.ta.applicationAdvance, { id: applicationId, stage });
      if (result) {
        if (item.stage === 'archived' && stage === 'applied') {
          startScreeningPlay(result.application, result.application?.taCandidate, result.application?.archivedReason === 'screening failed' || result.application?.stage === 'archived');
        }
        reloadBoard();
      }
    };

    const post = async (api, data) => {
      const { data: resData } = await ajax(Object.assign({}, api, { data }));
      if (resData.code !== 0) {
        // ajax errorHandler 已提示，勿再 toast
        return null;
      }
      return resData.data;
    };

    const submitInvite = async (api, data) => {
      const result = await post(api, data);
      if (result) {
        startScreeningPlay(result.application, result.candidate, result.screeningFailed);
        reload();
        reloadBoard();
        candidateTableRef.current?.reload();
        tab === 'insights' && reloadInsights();
        if (result.screeningFailed && !screeningOn) {
          message.warning(formatMessage({ id: 'batchScreeningFailed' }));
        }
      }
      return result;
    };

    const actionsOf = createCandidateActions({
      formModal,
      confirmModal,
      FormInfo,
      formatMessage,
      message,
      ajax,
      apis: apis.talentSaas.tenant.ta,
      uploadFile: apis.file.upload,
      onChanged: () => {
        reloadBoard();
        candidateTableRef.current?.reload();
      },
      onEditResume: item => navigate(`${baseUrl}/candidates/${item.id}?tab=resume`)
    });

    const openInvite = () =>
      openInviteModal({
        formModal,
        confirmModal,
        formatMessage,
        message,
        jobId: id,
        canInvite: job.status === 'active' && !!job.projectId && job.pipelineConfig?.aiInterview !== false,
        uploadFile: apis.file.upload,
        parseResume: fileId => post(apis.talentSaas.tenant.ta.parseResume, { id: fileId }),
        onInvite: data => submitInvite(apis.talentSaas.tenant.ta.invite, data)
      });

    if (!job?.id) {
      const loading = <Page back title={formatMessage({ id: 'jobs' })} />;
      return typeof guard === 'function' ? guard(loading) : loading;
    }

    const isActive = job.status === 'active';
    const hasShare = !!shareChannel?.applyUrl;
    // 主操作露在前面，编辑 / 开启 / 关闭进「更多」；移动端 Page 会把 showLength 收成 0
    const buttonProps = {
      showLength: (isActive ? 2 : 0) + (hasShare ? 1 : 0),
      list: [
        isActive
          ? {
              type: 'primary',
              children: formatMessage({ id: 'invite' }),
              onClick: openInvite
            }
          : null,
        isActive
          ? {
              children: formatMessage({ id: 'batchInvite' }),
              onClick: () => setBatchOpen(true)
            }
          : null,
        hasShare
          ? {
              children: formatMessage({ id: 'shareLink' }),
              onClick: () => {
                navigator.clipboard?.writeText(shareChannel.applyUrl);
                message.success(formatMessage({ id: 'copyLink' }));
              }
            }
          : null,
        {
          children: formatMessage({ id: 'edit' }),
          onClick: () => setSearchParams({ tab: 'setup' })
        },
        job.status === 'draft'
          ? {
              children: formatMessage({ id: 'activate' }),
              onClick: () =>
                confirmModal({
                  title: formatMessage({ id: 'confirmActivate' }),
                  onConfirm: async () => {
                    const result = await post(apis.talentSaas.tenant.ta.jobActivate, { id });
                    result && reload();
                  }
                })
            }
          : null,
        isActive
          ? {
              children: formatMessage({ id: 'closeJob' }),
              onClick: () =>
                confirmModal({
                  title: formatMessage({ id: 'confirmClose' }),
                  onConfirm: async () => {
                    const result = await post(apis.talentSaas.tenant.ta.jobClose, { id });
                    result && reload();
                  }
                })
            }
          : null
      ].filter(Boolean)
    };

    const page = (
      <Page back title={job.name} buttonProps={buttonProps}>
        <div className={style.muted} style={{ marginBottom: 8 }}>
          {formatMessage({ id: 'jobs' })} / {job.name}
          <span className={`${style.badge} ${toneClass(job.status === 'active' ? 'green' : job.status === 'draft' ? 'orange' : 'gray')}`} style={{ marginLeft: 8 }}>
            {jobStatusText(formatMessage, job.status)}
          </span>
        </div>
        {readyReports ? (
          <div className={style.banner}>
            <span>{formatMessage({ id: 'reportsReady' }, { count: readyReports })}</span>
            <button type="button" className={style.ghostBtn} onClick={showReadyReports}>
              {formatMessage({ id: 'lookReports' })}
            </button>
          </div>
        ) : null}
        <Tabs
          activeKey={tab}
          onChange={key => setSearchParams({ tab: key })}
          items={[
            { key: 'pipeline', label: formatMessage({ id: 'pipeline' }) },
            {
              key: 'candidates',
              label: `${formatMessage({ id: 'candidates' })} (${boardColumns.reduce((sum, column) => sum + column.total, 0)})`
            },
            { key: 'insights', label: formatMessage({ id: 'insights' }) },
            { key: 'setup', label: formatMessage({ id: 'setup' }) }
          ]}
        />

        {tab === 'pipeline' ? (
          <div>
            <div className={style.board} style={{ gridTemplateColumns: `repeat(${Math.max(columns.length, 1)}, minmax(260px, 1fr))` }}>
              {columns.map(column => (
                <div
                  key={column.stage}
                  className={`${style.column} ${dropStage === column.stage && canMoveStage(dragging?.stage, column.stage, job?.pipelineConfig) ? style.columnDrop : ''} ${dropStage === column.stage && dragging && !canMoveStage(dragging.stage, column.stage, job?.pipelineConfig) ? style.columnDropInvalid : ''} ${dragging && !canMoveStage(dragging.stage, column.stage, job?.pipelineConfig) ? style.columnDropBlocked : ''}`}
                  onDragOver={event => allowDrop(event, column.stage)}
                  onDragLeave={() => setDropStage(current => (current === column.stage ? '' : current))}
                  onDrop={event => dropToStage(event, column.stage)}
                >
                  <div className={style.columnHead}>
                    <span>{formatMessage({ id: STAGE_LABEL[column.stage] })}</span>
                    <span>{column.total}</span>
                  </div>
                  <SimpleBar className={style.columnScroll}>
                    <div className={style.columnBody}>
                      {(column.items || []).length ? (
                        (column.items || []).map(item => (
                          <PipelineCard
                            key={item.id}
                            item={item}
                            arriving={String(item.id) === arrivedId}
                            formatMessage={formatMessage}
                            onDragStart={event => startDrag(event, item)}
                            onDragEnd={() => {
                              setDragging(null);
                              setDropStage('');
                            }}
                            onOpen={() => navigate(`${baseUrl}/candidates/${item.id}`)}
                            onOpenReport={() => navigate(`${baseUrl}/candidates/${item.id}?tab=report`)}
                            ButtonGroup={ButtonGroup}
                            actions={item.screeningPending ? { main: [], common: [] } : actionsOf({ application: Object.assign({}, item, { taJob: board?.job || job }), invites: item.invites, interviews: item.interviews })}
                          />
                        ))
                      ) : (
                        <div className={style.empty}>{formatMessage({ id: 'empty' })}</div>
                      )}
                      <LoadMore column={column} formatMessage={formatMessage} onLoad={() => loadMore(column.stage)} />
                    </div>
                  </SimpleBar>
                </div>
              ))}
            </div>
            <div
              className={`${style.pipelineReject} ${dropStage === 'archived' && canMoveStage(dragging?.stage, 'archived', job?.pipelineConfig) ? style.pipelineRejectDrop : ''} ${dropStage === 'archived' && dragging && !canMoveStage(dragging.stage, 'archived', job?.pipelineConfig) ? style.pipelineRejectInvalid : ''} ${dragging && !canMoveStage(dragging.stage, 'archived', job?.pipelineConfig) ? style.pipelineRejectBlocked : ''}`}
              onDragOver={event => allowDrop(event, 'archived')}
              onDragLeave={() => setDropStage(current => (current === 'archived' ? '' : current))}
              onDrop={event => dropToStage(event, 'archived')}
            >
              <div className={style.pipelineRejectHead}>
                <span>{formatMessage({ id: 'archived' })}</span>
                <span className={style.pipelineRejectMeta}>
                  <span>{archivedTotal}</span>
                  {archivedTotal > 20 ? (
                    <button type="button" className={style.breadcrumbLink} onClick={showArchived}>
                      {formatMessage({ id: 'viewMore' })}
                    </button>
                  ) : null}
                </span>
              </div>
              {archivedItems.length ? (
                <div className={style.pipelineArchivedList}>
                  {archivedItems.map(item => (
                    <div
                      key={item.id}
                      className={`${style.pipelineArchivedItem} ${String(item.id) === arrivedId ? style.cardArrive : ''}`}
                      draggable
                      onDragStart={event => startDrag(event, Object.assign({}, item, { stage: 'archived' }))}
                      onDragEnd={() => {
                        setDragging(null);
                        setDropStage('');
                      }}
                    >
                      <div className={style.pipelineArchivedInfo}>
                        <button type="button" className={style.pipelineArchivedName} onClick={() => navigate(`${baseUrl}/candidates/${item.id}`)}>
                          {item.taCandidate?.name || '-'}
                        </button>
                        <div className={style.pipelineArchivedReason}>{archiveReasonOf(formatMessage, item, item.card?.fromStage)}</div>
                      </div>
                      <button type="button" className={style.ghostBtn} onClick={() => restoreCandidate(item.id)}>
                        {formatMessage({ id: 'restore' })}
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {tab === 'candidates' ? (
          <div className={style.candidateTable}>
            <TablePage
              key={listKey}
              ref={candidateTableRef}
              {...apis.talentSaas.tenant.ta.applicationList}
              params={{ jobId: id }}
              name="ta-job-candidates"
              rowKey="id"
              pagination={{ paramsType: 'params' }}
              search={{ name: 'keyword', label: formatMessage({ id: 'searchCandidate' }), placeholder: formatMessage({ id: 'searchCandidate' }) }}
              filter={{
                value: filterValue,
                onChange: setFilterValue,
                list: [
                  {
                    type: SuperSelectFilterItem,
                    props: {
                      name: 'stage',
                      label: formatMessage({ id: 'stage' }),
                      single: true,
                      options: FILTER_STAGES.map(value => ({ value, label: formatMessage({ id: STAGE_LABEL[value] }) }))
                    }
                  },
                  {
                    type: SuperSelectFilterItem,
                    props: { name: 'interview', label: doneFilter.label, single: true, options: [doneFilter.option] }
                  }
                ],
                mapFilterValue: value => ({
                  jobId: id,
                  filter: Filter.getFilterValue(value)
                })
              }}
              columns={candidateColumns({ formatMessage, onOpen: item => navigate(`${baseUrl}/candidates/${item.id}`), actionsOf })}
            />
          </div>
        ) : null}

        {tab === 'insights' ? <JobInsights insights={insights} error={insightsError} job={job} baseUrl={baseUrl} /> : null}

        {tab === 'setup' ? <JobSetup job={job} board={board} post={post} reload={reload} /> : null}
        {batchOpen ? (
          <BatchUpload
            jobId={id}
            uploadFile={apis.file.upload}
            parseResume={data => post(apis.talentSaas.tenant.ta.batchParse, data)}
            checkItems={data => post(apis.talentSaas.tenant.ta.batchCheck, data)}
            submitItems={data => post(apis.talentSaas.tenant.ta.batchInvite, data)}
            onChanged={() => {
              reloadBoard();
              candidateTableRef.current?.reload();
            }}
            onClose={() => setBatchOpen(false)}
          />
        ) : null}
      </Page>
    );
    return typeof guard === 'function' ? guard(page) : page;
  })
);

export default JobDetail;
