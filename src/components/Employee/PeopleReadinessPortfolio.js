import { useEffect, useState } from 'react';
import classnames from 'classnames';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import HintMark from '../../commons/HintMark';
import withLocale from './withLocale';
import style from './peopleReadiness.module.scss';

const ALIGNMENT_KEYS = ['strong', 'building', 'priority'];
const PROGRESS_KEYS = ['assessed', 'in_progress', 'not_started'];

const toRows = (list, keys) => {
  const map = new Map((Array.isArray(list) ? list : []).map(item => [item.key, item]));
  return keys.map(key => {
    const row = map.get(key) || {};
    return { key, n: Number(row.n) || 0, pct: Number(row.pct) || 0 };
  });
};

const Panel = ({ title, hint, meta, value, valueLabel, rows, getName, getTitle, empty }) => (
  <section className={style.card}>
    <div className={style.head}>
      <h2 className={style.title}>
        {title}
        {hint ? <HintMark title={hint} /> : null}
      </h2>
      <span className={style.meta}>{meta}</span>
    </div>
    {empty ? (
      <div className={style.empty}>{empty}</div>
    ) : (
      <>
        <div className={style.summary}>
          <div className={style.hero}>
            <strong>{value}</strong>
            <span>{valueLabel}</span>
          </div>
          <ul className={style.legend}>
            {rows.map(row => (
              <li key={row.key} className={row.n === 0 ? style.muted : undefined} title={getTitle ? getTitle(row.key) : undefined}>
                <i className={classnames(style.dot, style[`tone-${row.key}`])} aria-hidden="true" />
                <span className={style.name}>{getName(row.key)}</span>
                <strong className={style.count}>{row.n}</strong>
              </li>
            ))}
          </ul>
        </div>
        <div className={style.stack} aria-hidden="true">
          {rows.map(row => (row.pct > 0 ? <span key={row.key} className={classnames(style.seg, style[`tone-${row.key}`])} style={{ width: `${row.pct}%` }} /> : null))}
        </div>
      </>
    )}
  </section>
);

const PeopleReadinessPortfolio = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset']
})(
  withLocale(({ remoteModules, apis }) => {
    const [usePreset] = remoteModules;
    const { ajax } = usePreset();
    const { formatMessage } = useIntl();
    const [summary, setSummary] = useState(null);

    useEffect(() => {
      let cancelled = false;
      const load = async () => {
        if (!apis?.workforcePeopleSummary) {
          return;
        }
        try {
          const { data: resData } = await ajax(Object.assign({}, apis.workforcePeopleSummary));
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
    }, [ajax, apis?.workforcePeopleSummary]);

    if (!summary) {
      return null;
    }

    const scored = Number(summary.scored) || 0;
    const total = Number(summary.total) || 0;
    const avg = summary.avgAlignment;
    const alignmentRows = toRows(summary.alignment, ALIGNMENT_KEYS);
    const progressRows = toRows(summary.progress, PROGRESS_KEYS);
    const assessedPct = progressRows.find(row => row.key === 'assessed')?.pct || 0;

    return (
      <div className={style.grid}>
        <Panel
          title={formatMessage({ id: 'employee.peopleReadiness.alignmentTitle' })}
          hint={formatMessage({ id: 'employee.peopleReadiness.alignmentTip' })}
          meta={formatMessage({ id: 'employee.peopleReadiness.alignmentMeta' }, { n: scored })}
          value={avg == null ? '—' : `${avg}%`}
          valueLabel={formatMessage({ id: 'employee.peopleReadiness.avgAlignment' })}
          rows={alignmentRows}
          getName={key => formatMessage({ id: `employee.peopleReadiness.band.${key}` })}
          getTitle={key => formatMessage({ id: `employee.peopleReadiness.bandRange.${key}` })}
          empty={scored ? null : formatMessage({ id: 'employee.peopleReadiness.alignmentEmpty' })}
        />
        <Panel
          title={formatMessage({ id: 'employee.peopleReadiness.progressTitle' })}
          hint={formatMessage({ id: 'employee.peopleReadiness.progressTip' })}
          meta={formatMessage({ id: 'employee.peopleReadiness.progressMeta' }, { n: total })}
          value={`${assessedPct}%`}
          valueLabel={formatMessage({ id: 'employee.peopleReadiness.completionRate' })}
          rows={progressRows}
          getName={key => formatMessage({ id: `employee.peopleReadiness.progress.${key}` })}
          empty={total ? null : formatMessage({ id: 'employee.peopleReadiness.progressEmpty' })}
        />
      </div>
    );
  })
);

export default PeopleReadinessPortfolio;
