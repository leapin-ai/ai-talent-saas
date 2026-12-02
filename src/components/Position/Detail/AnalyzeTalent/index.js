import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useNavigate } from 'react-router-dom';
import { registerTablePageMessages } from '@root/locale/registerRemoteMessages';
import withLocale from '../../withLocale';
import AssessmentTag from './AssessmentTag';
import ReadinessBar from './ReadinessBar';
import style from './style.module.scss';

const isManagerParticipated = status => status === 'done';

const EMPTY_METRICS = { total: 0, assessed: 0, outdated: 0, never: 0, inProgress: 0 };

const initialsOf = item => {
  const name = String(item?.name || item?.nameEn || '').trim();
  if (!name) {
    return '—';
  }
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
};

const CompletionRing = ({ value }) => {
  const pct = value == null || value === '' ? null : Math.max(0, Math.min(100, Math.round(Number(value))));
  if (pct == null || Number.isNaN(pct)) {
    return <span className={style['readiness-empty']}>—</span>;
  }
  const radius = 14;
  const circ = 2 * Math.PI * radius;
  const dash = (pct / 100) * circ;
  return (
    <span className={style.completion}>
      <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="4" />
        <circle cx="18" cy="18" r={radius} fill="none" stroke="var(--primary-color, #4183f0)" strokeWidth="4" strokeDasharray={`${dash} ${circ - dash}`} strokeLinecap="round" transform="rotate(-90 18 18)" />
      </svg>
      <span>{pct}%</span>
    </span>
  );
};

const PersonCell = ({ Avatar, item, onOpen }) => {
  const { formatMessage } = useIntl();
  const name = item.name || item.nameEn || '—';
  return (
    <div className={style.person}>
      {item.avatar ? <Avatar className={style['person-avatar']} id={item.avatar} size={32} gender={item.gender || 'M'} /> : <span className={style.initials}>{initialsOf(item)}</span>}
      <div className={style['person-text']}>
        <button type="button" className={style['person-name-link']} onClick={() => onOpen(item)}>
          {name}
        </button>
        {item.managerName ? <div className={style['person-manager']}>{formatMessage({ id: 'position.talentManager' }, { name: item.managerName })}</div> : null}
      </div>
    </div>
  );
};

const AnalyzeTalent = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:TablePage', 'components-core:TablePage@Table', 'components-core:Filter', 'components-core:Image.Avatar']
})(
  withLocale(({ remoteModules, baseUrl = '', positionId, employeeListApi }) => {
    const [usePreset, TablePage, Table, Filter, Avatar] = remoteModules;
    // 此处远程模块已加载完成，覆盖才不会被 table-page 自带语言包盖掉
    registerTablePageMessages();
    const { formatMessage } = useIntl();
    const { ajax, apis } = usePreset();
    const navigate = useNavigate();
    const tableRef = useRef(null);
    const [pageList, setPageList] = useState([]);
    const [metrics, setMetrics] = useState(EMPTY_METRICS);
    const [talentStatus, setTalentStatus] = useState(null);
    const [roleManager, setRoleManager] = useState(undefined);
    // mapFilterValue 在搜索时读取，需拿到最新值
    const talentStatusRef = useRef(null);
    const { selectedRows, getRowSelection } = Table.useSelectedRow({ rowKey: 'id' });

    useEffect(() => {
      const listApi = apis?.talentSaas?.tenant?.talentCollectInvite?.list;
      if (!listApi || !positionId) {
        setRoleManager(null);
        return;
      }
      let cancelled = false;
      ajax(
        Object.assign({}, listApi, {
          params: {
            positionId: String(positionId),
            currentPage: 1,
            perPage: 20,
            filter: { inviteType: 'manager' }
          }
        })
      )
        .then(({ data: resData }) => {
          if (cancelled) {
            return;
          }
          if (resData?.code !== 0) {
            setRoleManager(null);
            return;
          }
          const rows = (resData.data?.pageData || []).filter(item => item?.status !== 'canceled');
          const latest = rows[0];
          setRoleManager(latest ? { name: latest.name || latest.email || '—', status: latest.status } : null);
        })
        .catch(() => {
          if (!cancelled) {
            setRoleManager(null);
          }
        });
      return () => {
        cancelled = true;
      };
    }, [ajax, apis?.talentSaas?.tenant?.talentCollectInvite?.list, positionId]);

    const withTalentFilter = filterValue => {
      const next = Object.assign({}, filterValue, { withTalentAnalysis: true });
      delete next.talentStatus;
      if (talentStatusRef.current) {
        next.talentStatus = talentStatusRef.current;
      }
      return next;
    };

    const selectTalentStatus = status => {
      const next = status && status !== talentStatus ? status : null;
      if (next === talentStatus) {
        return;
      }
      talentStatusRef.current = next;
      setTalentStatus(next);
      const table = tableRef.current;
      if (!table) {
        return;
      }
      const prevParams = table.requestParams?.params || {};
      table.reload({
        params: Object.assign({}, prevParams, {
          currentPage: 1,
          filter: withTalentFilter(prevParams.filter)
        })
      });
    };

    const goEmployeeProfile = item => {
      if (!item?.id) {
        return;
      }
      navigate(`${baseUrl}/strategy/employee/${item.id}`);
    };

    const listApi = useMemo(() => {
      if (!employeeListApi || !positionId) {
        return null;
      }
      return Object.assign({}, employeeListApi, {
        params: Object.assign({}, employeeListApi.params || {}, {
          // positionId 放顶层，避免 TablePage filter 合并时被清掉
          positionId: String(positionId),
          filter: Object.assign({}, employeeListApi.params?.filter || {}, {
            withTalentAnalysis: true
          }),
          perPage: 20
        })
      });
    }, [employeeListApi, positionId]);

    const columns = [
      {
        name: 'person',
        title: formatMessage({ id: 'position.talentPerson' }),
        type: 'other',
        width: 180,
        getValueOf: item => <PersonCell Avatar={Avatar} item={item} onOpen={goEmployeeProfile} />
      },
      {
        name: 'readiness',
        title: formatMessage({ id: 'position.talentReadiness' }),
        type: 'other',
        getValueOf: item => <ReadinessBar value={item.readiness} />
      },
      {
        name: 'completion',
        title: formatMessage({ id: 'position.profileCompletion' }),
        type: 'other',
        width: 120,
        getValueOf: item => <CompletionRing value={item.profileCompletionPercent} />
      },
      {
        name: 'lastAssessment',
        title: formatMessage({ id: 'position.talentLastAssessment' }),
        type: 'other',
        width: 140,
        getValueOf: item => <AssessmentTag status={item.lastAssessment} />
      }
    ];

    if (!listApi) {
      return <div className={style.root}>{formatMessage({ id: 'position.tabAnalyzeTalentPlaceholder' })}</div>;
    }

    return (
      <div className={style.root}>
        <div className={style.metrics}>
          {[
            { status: null, value: metrics.total, label: 'position.talentMetricPeople' },
            { status: 'assessed', value: metrics.assessed, label: 'position.talentMetricAssessed' },
            { status: 'outdated', value: metrics.outdated, label: 'position.talentMetricOutdated' },
            { status: 'never', value: metrics.never + (metrics.inProgress || 0), label: 'position.talentMetricNever' }
          ].map(card => (
            <button
              key={card.label}
              type="button"
              className={`${style.metric} ${card.status && talentStatus === card.status ? style['metric-active'] : ''}`}
              aria-pressed={!!card.status && talentStatus === card.status}
              onClick={() => selectTalentStatus(card.status)}
            >
              <div className={`${style['metric-value']} ${card.status ? style[`metric-value-${card.status}`] : ''}`}>{card.value}</div>
              <div className={style['metric-label']}>{formatMessage({ id: card.label })}</div>
            </button>
          ))}
        </div>

        {roleManager !== undefined ? (
          <div className={style['manager-strip']} aria-label={formatMessage({ id: 'position.talentLineManager' })}>
            <span className={style['manager-label']}>{formatMessage({ id: 'position.talentLineManager' })}</span>
            {roleManager ? (
              <>
                <span className={style['manager-name']}>{roleManager.name}</span>
                <span className={`${style.assessment} ${isManagerParticipated(roleManager.status) ? style['assessment-assessed'] : style['assessment-never']}`}>
                  {formatMessage({
                    id: isManagerParticipated(roleManager.status) ? 'position.talentManagerDone' : 'position.talentManagerPending'
                  })}
                </span>
              </>
            ) : (
              <span className={style['manager-empty']}>{formatMessage({ id: 'position.talentManagerEmpty' })}</span>
            )}
          </div>
        ) : null}

        <TablePage
          {...listApi}
          key={positionId}
          ref={tableRef}
          name="position-analyze-talent"
          rowKey="id"
          sticky={false}
          columns={columns}
          pagination={{
            paramsType: 'params',
            pageSize: 20
          }}
          search={{
            name: 'keyword',
            label: formatMessage({ id: 'position.talentSearchLabel' }),
            placeholder: formatMessage({ id: 'position.talentSearchPlaceholder' })
          }}
          filter={{
            mapFilterValue: value => ({
              positionId: String(positionId),
              filter: withTalentFilter(Filter.getFilterValue(value))
            })
          }}
          rowSelection={getRowSelection(pageList)}
          selectedRows={selectedRows}
          dataFormat={data => {
            const list = data?.pageData || [];
            const nextMetrics = data?.talentMetrics || EMPTY_METRICS;
            queueMicrotask(() => {
              setPageList(list);
              setMetrics(nextMetrics);
            });
            return {
              list,
              total: data?.totalCount || 0
            };
          }}
        />
      </div>
    );
  })
);

export default AnalyzeTalent;
