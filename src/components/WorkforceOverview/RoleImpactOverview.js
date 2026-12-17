import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useIntl } from '@kne/react-intl';
import classnames from 'classnames';
import { formatMixPercent, roundMixPercent } from '@components/Position/aiMixFormat';
import withLocale from './withLocale';
import { buildImpactPoints } from './impactModel';
import ImpactQuadrantChart from './ImpactQuadrantChart';
import style from './style.module.scss';

const levelBarCount = level => {
  if (level === 'high') {
    return 3;
  }
  if (level === 'medium') {
    return 2;
  }
  return 1;
};

const RoleImpactOverview = ({ roles, baseUrl = '' }) => {
  const { formatMessage } = useIntl();
  const navigate = useNavigate();
  const { points } = useMemo(() => buildImpactPoints(roles), [roles]);
  const [focusId, setFocusId] = useState(null);

  useEffect(() => {
    if (focusId && !points.some(point => point.roleId === focusId)) {
      setFocusId(null);
    }
  }, [focusId, points]);

  const detail = useMemo(() => points.find(point => point.roleId === focusId) || null, [focusId, points]);
  const impactLevel = detail?.changeMagnitude || 'low';
  const impactBars = levelBarCount(impactLevel);
  const mixSegments = [
    { key: 'auto', value: detail?.aiMix?.automated || 0 },
    { key: 'aug', value: detail?.aiMix?.augmented || 0 },
    { key: 'human', value: detail?.aiMix?.humanLed || 0 }
  ];

  const toggleRole = roleId => {
    setFocusId(current => (current === roleId ? null : roleId));
  };

  return (
    <section className={classnames(style.panel, style.glass)}>
      <div className={style['panel-head']}>
        <h2 className={style['panel-title']}>{formatMessage({ id: 'workforceOverview.impact.title' })}</h2>
        <p className={style['panel-sub']}>{formatMessage({ id: 'workforceOverview.impact.subtitle' })}</p>
      </div>
      {points.length === 0 ? (
        <div className={style.empty}>{formatMessage({ id: 'workforceOverview.impact.empty' })}</div>
      ) : (
        <div className={classnames(style['impact-stage'], detail && style['impact-stage-open'])}>
          <div className={style['chart-wrap']}>
            <ImpactQuadrantChart points={points} focusedRoleId={focusId} onPointClick={toggleRole} onBackgroundClick={() => setFocusId(null)} formatMessage={formatMessage} />
          </div>
          <aside className={classnames(style.detail, detail && style.active)} aria-hidden={!detail} aria-live="polite">
            {detail ? (
              <div className={style['detail-body']} key={detail.roleId}>
                <div className={style['detail-head']}>
                  <button type="button" className={style['detail-name']} onClick={() => navigate(`${baseUrl}/strategy/position/${detail.roleId}`)}>
                    {detail.title}
                  </button>
                  <div className={style['detail-meta']}>
                    <span className={style['detail-dept']}>{detail.department}</span>
                    <span className={classnames(style.pill, style[`pill-${detail.quadrant}`])}>{formatMessage({ id: `workforceOverview.impact.q.${detail.quadrant}` })}</span>
                  </div>
                </div>

                <div className={style['detail-hero']}>
                  <div className={style['detail-hero-value']}>{detail.readiness == null ? '—' : `${Math.round(detail.readiness)}%`}</div>
                  <div className={style['detail-hero-label']}>{formatMessage({ id: 'workforceOverview.impact.detail.alignment' })}</div>
                </div>

                <div className={classnames(style.tiles, style['tiles-3'])}>
                  <div className={classnames(style.tile, style['tile-level'])}>
                    <span className={style['tile-label']}>{formatMessage({ id: 'workforceOverview.impact.detail.score' })}</span>
                    <span className={classnames(style['level-value'], style[`level-${impactLevel}`])}>{formatMessage({ id: `workforceOverview.impact.level.${impactLevel}` })}</span>
                    <div className={style['level-bars']} aria-hidden="true" data-level={impactLevel}>
                      {[1, 2, 3].map(n => (
                        <i key={n} className={n <= impactBars ? style['level-on'] : undefined} />
                      ))}
                    </div>
                  </div>
                  <div className={style.tile}>
                    <span className={style['tile-label']}>{formatMessage({ id: 'workforceOverview.impact.detail.capacity' })}</span>
                    <span className={classnames(style['tile-value'], style['tile-value-accent'])}>{detail.capacityRelease == null ? '—' : `${Math.round(detail.capacityRelease)}%`}</span>
                  </div>
                  <div className={style.tile}>
                    <span className={style['tile-label']}>{formatMessage({ id: 'workforceOverview.impact.detail.headcount' })}</span>
                    <span className={style['tile-value']}>{detail.headcount}</span>
                  </div>
                </div>

                <div className={style['detail-mix']}>
                  <div className={style['detail-mix-title']}>{formatMessage({ id: 'workforceOverview.impact.detail.mix' })}</div>
                  <div className={style['detail-mix-meters']}>
                    {mixSegments.map(seg => (
                      <div key={seg.key} className={style['detail-mix-meter']}>
                        <div className={style['detail-mix-meter-top']}>
                          <span>
                            <i className={classnames(style['mix-dot'], style[`mix-dot-${seg.key}`])} />
                            {formatMessage({ id: `workforceOverview.impact.detail.${seg.key}` })}
                          </span>
                          <strong>{formatMixPercent(seg.value)}%</strong>
                        </div>
                        <span className={style['detail-mix-track']}>
                          <span className={classnames(style['detail-mix-fill'], style[`mix-fill-${seg.key}`])} style={{ width: `${roundMixPercent(seg.value)}%` }} />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <button type="button" className={style['detail-open']} onClick={() => navigate(`${baseUrl}/strategy/position/${detail.roleId}`)}>
                  {formatMessage({ id: 'workforceOverview.impact.detail.open' })}
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            ) : null}
          </aside>
        </div>
      )}
    </section>
  );
};

export default withLocale(RoleImpactOverview);
