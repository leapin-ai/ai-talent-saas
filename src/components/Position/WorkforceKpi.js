import { useEffect, useState } from 'react';
import classnames from 'classnames';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import withLocale from './withLocale';
import style from './workforceKpi.module.scss';

/** 设计稿 RoleReadiness rr-preview：高 / 中 / 低 / 未发布 */
const LEVELS = [
  { key: 'high', labelId: 'position.kpi.high', emptyId: 'position.kpi.sampleEmpty' },
  { key: 'medium', labelId: 'position.kpi.medium', emptyId: 'position.kpi.sampleEmpty' },
  { key: 'low', labelId: 'position.kpi.low', emptyId: 'position.kpi.sampleEmpty' },
  { key: 'unpublished', labelId: 'position.kpi.unpublished', emptyId: 'position.kpi.sampleEmpty' }
];

const WorkforceKpi = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset']
})(
  withLocale(({ remoteModules, apis, activeKey, onSelect }) => {
    const [usePreset] = remoteModules;
    const { ajax } = usePreset();
    const { formatMessage } = useIntl();
    const [summary, setSummary] = useState(null);

    useEffect(() => {
      let cancelled = false;
      const load = async () => {
        if (!apis?.workforceSummary) {
          return;
        }
        try {
          const { data: resData } = await ajax(Object.assign({}, apis.workforceSummary));
          if (!cancelled && resData?.code === 0) {
            setSummary(resData.data || {});
          }
        } catch (e) {
          // keep empty
        }
      };
      load();
      return () => {
        cancelled = true;
      };
    }, [ajax, apis?.workforceSummary]);

    if (!summary) {
      return null;
    }

    const samples = summary.samples || {};

    return (
      <div className={style.preview}>
        <div className={style.grid}>
          {LEVELS.map(({ key, labelId, emptyId }) => {
            const count = Number(summary[key]) || 0;
            const names = Array.isArray(samples[key]) ? samples[key].filter(Boolean) : [];
            const sample = names.length ? names.slice(0, 3).join(', ') : formatMessage({ id: emptyId });
            const active = activeKey === key;
            return (
              <button
                type="button"
                key={key}
                className={classnames(style.card, style[`is-${key}`], active && style.active)}
                aria-pressed={active}
                aria-label={`${formatMessage({ id: labelId })} ${count}`}
                onClick={() => onSelect && onSelect(key)}
              >
                <div className={style.cardTop}>
                  <span className={classnames(style.tag, style[`tag-${key}`])}>{formatMessage({ id: labelId })}</span>
                  <span className={style.count}>{count}</span>
                </div>
                <p className={style.names} title={names.join(', ') || undefined}>
                  {sample}
                </p>
              </button>
            );
          })}
        </div>
      </div>
    );
  })
);

export default WorkforceKpi;
