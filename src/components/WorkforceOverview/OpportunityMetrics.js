import { useEffect, useState } from 'react';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import HintMark from '../../commons/HintMark';
import withLocale from './withLocale';
import style from './opportunityMetrics.module.scss';

const MetricLabel = ({ label, tip }) => (
  <span className={style['metric-label']}>
    {label}
    {tip ? <HintMark title={tip} /> : null}
  </span>
);

const OpportunityMetrics = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset']
})(
  withLocale(({ remoteModules, apis, aiMixData = null }) => {
    const [usePreset] = remoteModules;
    const { ajax } = usePreset();
    const { formatMessage } = useIntl();
    const [metrics, setMetrics] = useState(null);

    useEffect(() => {
      if (!apis?.workforceSummary && !apis?.workforcePeopleSummary && aiMixData == null && !apis?.workforceAiMix) {
        return;
      }
      let cancelled = false;
      Promise.all([
        apis?.workforceSummary ? ajax(Object.assign({}, apis.workforceSummary, { params: { readinessPublished: '1' } })) : Promise.resolve(null),
        apis?.workforcePeopleSummary ? ajax(Object.assign({}, apis.workforcePeopleSummary, { params: { readinessPublished: '1' } })) : Promise.resolve(null)
      ])
        .then(([summaryRes, peopleRes]) => {
          if (cancelled) {
            return;
          }
          const summary = summaryRes?.data?.code === 0 ? summaryRes.data.data || {} : {};
          const people = peopleRes?.data?.code === 0 ? peopleRes.data.data || {} : {};
          const mix = aiMixData && typeof aiMixData === 'object' ? aiMixData : {};
          const peopleAssessed = people.peopleAssessed || {};
          const progressAssessed = Array.isArray(people.progress) ? people.progress.find(row => row.key === 'assessed') : null;
          const assessed =
            peopleAssessed.assessed != null ? Number(peopleAssessed.assessed) || 0 : (Number(progressAssessed?.n) || 0) + (Number((Array.isArray(people.progress) ? people.progress.find(row => row.key === 'in_progress') : null)?.n) || 0);
          const total = peopleAssessed.total != null ? Number(peopleAssessed.total) || 0 : Number(people.total) || 0;
          setMetrics({
            roleCount: Number(summary.roleCount ?? summary.rolesInScope) || 0,
            mediumHighImpact: Number(summary.rolesRequiringChange) || 0,
            peopleAssessed: assessed,
            peopleTotal: total,
            capacityPercent: mix.capacity?.percent == null ? null : Number(mix.capacity.percent),
            capacityRoleCount: Number(mix.capacity?.roleCount) || 0
          });
        })
        .catch(() => {
          if (!cancelled) {
            setMetrics(null);
          }
        });
      return () => {
        cancelled = true;
      };
    }, [ajax, apis?.workforceSummary, apis?.workforcePeopleSummary, apis?.workforceAiMix, aiMixData]);

    if (!metrics) {
      return null;
    }

    const capacityValue = metrics.capacityPercent == null ? '—' : formatMessage({ id: 'workforceOverview.metric.capacityValue' }, { percent: metrics.capacityPercent });

    return (
      <section className={style.metrics} aria-label="metrics">
        <div className={style.metric}>
          <div className={style['metric-value']}>{metrics.roleCount}</div>
          <MetricLabel label={formatMessage({ id: 'workforceOverview.metric.roles' })} tip={formatMessage({ id: 'workforceOverview.metric.rolesTip' })} />
        </div>
        <div className={style.metric}>
          <div className={style['metric-value']}>{metrics.mediumHighImpact}</div>
          <MetricLabel label={formatMessage({ id: 'workforceOverview.metric.impact' })} tip={formatMessage({ id: 'workforceOverview.metric.impactTip' })} />
        </div>
        <div className={style.metric}>
          <div className={`${style['metric-value']} ${style['metric-value-ratio']}`}>{formatMessage({ id: 'workforceOverview.metric.assessedValue' }, { x: metrics.peopleAssessed, xx: metrics.peopleTotal })}</div>
          <MetricLabel label={formatMessage({ id: 'workforceOverview.metric.assessed' })} tip={formatMessage({ id: 'workforceOverview.metric.assessedTip' })} />
        </div>
        <div className={style.capacity}>
          <div className={style['capacity-label']}>{formatMessage({ id: 'workforceOverview.metric.capacity' })}</div>
          <div className={style['capacity-value']}>{capacityValue}</div>
        </div>
      </section>
    );
  })
);

export default OpportunityMetrics;
