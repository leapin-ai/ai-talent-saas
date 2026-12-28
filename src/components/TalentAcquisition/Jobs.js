import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from 'antd';
import { useNavigate } from 'react-router-dom';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { Page } from '@kne/system-layout';
import { useFetch } from '@kne/react-fetch';
import withLocale from './withLocale';
import SettingGuide from './SettingGuide';
import JobCreateWizard from './JobCreateWizard';
import { JOB_STATUSES, jobStatusText, statusTone } from './constants';
import style from './style.module.scss';

const Jobs = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:TablePage', 'components-core:Filter']
})(
  withLocale(({ remoteModules, baseUrl, guard, openCreate }) => {
    const [usePreset, TablePage, Filter] = remoteModules;
    const { SuperSelectFilterItem } = Filter.fields;
    const { formatMessage } = useIntl();
    const navigate = useNavigate();
    const { apis } = usePreset();
    const tableRef = useRef(null);
    const [createOpen, setCreateOpen] = useState(!!openCreate);
    const { data: kpis, reload: reloadKpis } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.jobKpis));
    const { data: allJobs, reload: reloadJobs } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.jobList, { params: { currentPage: 1, perPage: 100 } }));
    const departments = useMemo(() => [...new Set((allJobs?.pageData || []).map(item => item.department).filter(Boolean))], [allJobs]);
    const locations = useMemo(() => [...new Set((allJobs?.pageData || []).map(item => item.location).filter(Boolean))], [allJobs]);

    useEffect(() => {
      if (openCreate) {
        setCreateOpen(true);
      }
    }, [openCreate]);

    const openJob = (item, tab) => navigate(`${baseUrl}/jobs/${item.id}${tab ? `?tab=${tab}` : ''}`);
    const statusClass = status => (status === 'active' ? style.badgeGreen : status === 'draft' ? style.badgeOrange : style.badgeGray);

    const renderMobile = ({ dataSource = [], empty }) => {
      if (!dataSource.length) {
        return empty;
      }
      return (
        <div className={style.jobMobileList}>
          {dataSource.map(item => {
            const applications = item.applications ?? item.candidateCount ?? 0;
            const reports = item.reports ?? item.newReportCount ?? 0;
            return (
              <article key={item.id} className={style.jobMobileCard} onClick={() => openJob(item)}>
                <div className={style.jobMobileHead}>
                  <div className={style.jobMobileTitle}>{item.name}</div>
                  {JOB_STATUSES.includes(item.status) ? <span className={`${style.badge} ${statusClass(item.status)}`}>{jobStatusText(formatMessage, item.status)}</span> : null}
                </div>
                <div className={style.jobMobileDept}>{item.department || '-'}</div>
                <div className={style.jobMobileMeta}>
                  <div>
                    <em>{applications}</em>
                    <span>{formatMessage({ id: 'applications' })}</span>
                  </div>
                  <div>
                    <em>{reports}</em>
                    <span>{formatMessage({ id: 'reports' })}</span>
                  </div>
                  <div>
                    <strong>{item.ownerName || '-'}</strong>
                    <span>{formatMessage({ id: 'hiringLead' })}</span>
                  </div>
                </div>
                <div className={style.jobMobileActions} onClick={event => event.stopPropagation()}>
                  <Button type="link" size="small" onClick={() => openJob(item)}>
                    {formatMessage({ id: item.status === 'active' ? 'openJob' : 'viewDetail' })}
                  </Button>
                  {item.status === 'draft' ? (
                    <Button type="link" size="small" onClick={() => openJob(item, 'setup')}>
                      {formatMessage({ id: 'continueSetup' })}
                    </Button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      );
    };

    const page = (
      <SettingGuide>
        <Page
          title={formatMessage({ id: 'jobs' })}
          extra={
            <Button type="primary" onClick={() => setCreateOpen(true)}>
              + {formatMessage({ id: 'newJob' })}
            </Button>
          }
        >
          <div className={style.page}>
            <div className={style.kpis}>
              <div className={style.kpi}>
                <div className={style.kpiValue}>{kpis?.openJobs ?? 0}</div>
                <div className={style.kpiLabel}>{formatMessage({ id: 'openJobs' })}</div>
              </div>
              <div className={style.kpi}>
                <div className={style.kpiValue}>{kpis?.newCandidates30d ?? 0}</div>
                <div className={style.kpiLabel}>{formatMessage({ id: 'newCandidates30d' })}</div>
                {kpis?.mostCandidatesJob ? <div className={style.kpiHint}>{formatMessage({ id: 'mostJob' }, { name: kpis.mostCandidatesJob.name, count: kpis.mostCandidatesJob.count })}</div> : null}
              </div>
              <div className={style.kpi}>
                <div className={style.kpiValue}>{kpis?.newAiReports ?? 0}</div>
                <div className={style.kpiLabel}>{formatMessage({ id: 'newAiReports' })}</div>
                {kpis?.mostReportsJob ? <div className={style.kpiHint}>{formatMessage({ id: 'mostJob' }, { name: kpis.mostReportsJob.name, count: kpis.mostReportsJob.count })}</div> : null}
              </div>
              <div className={style.kpi}>
                <div className={style.kpiValue}>
                  {kpis?.weekCompleted ?? 0}
                  <span className={style.muted}> {kpis?.weekCompletionRate ?? 0}%</span>
                </div>
                <div className={style.kpiLabel}>{formatMessage({ id: 'weekCompleted' })}</div>
              </div>
            </div>
            <TablePage
              ref={tableRef}
              {...apis.talentSaas.tenant.ta.jobList}
              name="ta-jobs"
              rowKey="id"
              renderMobile={renderMobile}
              pagination={{ paramsType: 'params' }}
              search={{ name: 'keyword', label: formatMessage({ id: 'searchJob' }), placeholder: formatMessage({ id: 'searchJob' }) }}
              filter={{
                list: [
                  {
                    type: SuperSelectFilterItem,
                    props: {
                      name: 'status',
                      label: formatMessage({ id: 'status' }),
                      single: true,
                      options: JOB_STATUSES.map(value => ({ value, label: formatMessage({ id: value }) }))
                    }
                  },
                  {
                    type: SuperSelectFilterItem,
                    props: {
                      name: 'location',
                      label: formatMessage({ id: 'location' }),
                      single: true,
                      options: locations.map(value => ({ value, label: value }))
                    }
                  },
                  {
                    type: SuperSelectFilterItem,
                    props: {
                      name: 'department',
                      label: formatMessage({ id: 'department' }),
                      single: true,
                      options: departments.map(value => ({ value, label: value }))
                    }
                  }
                ],
                mapFilterValue: value => ({
                  filter: Filter.getFilterValue(value)
                })
              }}
              columns={[
                {
                  name: 'name',
                  title: formatMessage({ id: 'jobs' }),
                  renderType: 'main',
                  onClick: ({ colItem }) => navigate(`${baseUrl}/jobs/${colItem.id}`)
                },
                { name: 'department', title: formatMessage({ id: 'department' }) },
                {
                  name: 'status',
                  title: formatMessage({ id: 'status' }),
                  renderType: 'tag',
                  getValueOf: item => ({
                    type: statusTone(item.status),
                    text: jobStatusText(formatMessage, item.status)
                  })
                },
                { name: 'applications', title: formatMessage({ id: 'applications' }), getValueOf: item => item.applications ?? item.candidateCount ?? 0 },
                { name: 'reports', title: formatMessage({ id: 'reports' }), getValueOf: item => item.reports ?? item.newReportCount ?? 0 },
                { name: 'ownerName', title: formatMessage({ id: 'hiringLead' }) },
                {
                  name: 'options',
                  title: '',
                  renderType: 'options',
                  fixed: 'right',
                  getValueOf: item =>
                    [
                      {
                        children: formatMessage({ id: item.status === 'active' ? 'openJob' : 'viewDetail' }),
                        onClick: () => navigate(`${baseUrl}/jobs/${item.id}`)
                      },
                      item.status === 'draft' ? { children: formatMessage({ id: 'continueSetup' }), onClick: () => navigate(`${baseUrl}/jobs/${item.id}?tab=setup`) } : null
                    ].filter(Boolean)
                }
              ]}
            />
            <JobCreateWizard
              open={createOpen}
              departments={departments}
              locations={locations}
              onClose={() => {
                setCreateOpen(false);
                if (openCreate) {
                  navigate(`${baseUrl}/jobs`, { replace: true });
                }
              }}
              onCreated={(job, meta) => {
                tableRef.current?.reload?.();
                reloadJobs();
                reloadKpis();
                if (meta?.activate) {
                  navigate(`${baseUrl}/jobs/${job.id}`);
                }
              }}
            />
          </div>
        </Page>
      </SettingGuide>
    );
    return typeof guard === 'function' ? guard(page) : page;
  })
);

export default Jobs;
