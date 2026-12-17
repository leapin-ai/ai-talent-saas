import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useIntl } from '@kne/react-intl';
import classnames from 'classnames';
import HintMark from '../../../commons/HintMark';
import withLocale from '../withLocale';
import { CHANGE_META, LEVEL_META } from './SkillList/skillModel';
import style from './TaskValueEffortChart.module.scss';

const DOMAIN_MIN = 0;
const DOMAIN_MAX = 100;
const SPLIT = 50;
const SPREAD_PX = 9;
/** 与 .dot 的 width/2 + margin 对齐，散开偏移不得把点顶出绘图区 */
const DOT_HALF_PX = 5;
const TIP_GAP = 10;
const VIEWPORT_MARGIN = 8;

const QUADRANTS = [
  { id: 'deprioritize', pos: 'tl' },
  { id: 'big_bets', pos: 'tr' },
  { id: 'fill_ins', pos: 'bl' },
  { id: 'quick_wins', pos: 'br' }
];

const confidenceTone = confidence => {
  if (confidence === 'low') {
    return 'conf-low';
  }
  if (confidence === 'medium') {
    return 'conf-medium';
  }
  return 'conf-high';
};

const changeTone = change => {
  if (change === 'enhanced' || change === 'must_build' || change === 'ai_emerging' || change === 'new') {
    return 'enhance';
  }
  if (change === 'declining') {
    return 'decline';
  }
  return 'stable';
};

const quadrantOf = (value, effort) => {
  const highValue = value >= SPLIT;
  const highEffort = effort >= SPLIT;
  if (highValue && highEffort) {
    return 'big_bets';
  }
  if (highValue) {
    return 'quick_wins';
  }
  if (highEffort) {
    return 'deprioritize';
  }
  return 'fill_ins';
};

const toPct = level => ((level - DOMAIN_MIN) / (DOMAIN_MAX - DOMAIN_MIN)) * 100;

const placePoints = points => {
  const groups = new Map();
  points.forEach(point => {
    const key = `${point.value}:${point.effort}`;
    groups.set(key, [...(groups.get(key) || []), point]);
  });
  const placed = [];
  groups.forEach(group => {
    const n = group.length;
    group.forEach((point, index) => {
      const angle = index * 2.399963;
      const radius = n === 1 ? 0 : SPREAD_PX * Math.sqrt((index + 0.5) / n) * Math.min(1.6, 0.8 + n * 0.12);
      const leftPct = toPct(point.value);
      const topPct = 100 - toPct(point.effort);
      // 角点 / 边线：散开只能朝绘图区内侧，避免 calc(0% - Npx) / calc(100% + Npx) 画到轴外
      let dx = Math.cos(angle) * radius + (point.value === SPLIT ? SPREAD_PX : 0);
      let dy = Math.sin(angle) * radius - (point.effort === SPLIT ? SPREAD_PX : 0);
      if (leftPct <= 0) {
        dx = Math.max(DOT_HALF_PX, dx);
      } else if (leftPct >= 100) {
        dx = Math.min(-DOT_HALF_PX, dx);
      }
      if (topPct <= 0) {
        dy = Math.max(DOT_HALF_PX, dy);
      } else if (topPct >= 100) {
        dy = Math.min(-DOT_HALF_PX, dy);
      }
      placed.push({
        ...point,
        leftPct,
        topPct,
        dx,
        dy,
        quadrant: quadrantOf(point.value, point.effort)
      });
    });
  });
  return placed;
};

const ChartTip = ({ anchor, children }) => {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor) {
      return;
    }
    const tip = el.getBoundingClientRect();
    let left = anchor.left + anchor.width / 2 - tip.width / 2;
    let top = anchor.top - tip.height - TIP_GAP;
    left = Math.min(Math.max(VIEWPORT_MARGIN, left), window.innerWidth - tip.width - VIEWPORT_MARGIN);
    if (top < VIEWPORT_MARGIN) {
      top = anchor.bottom + TIP_GAP;
    }
    setPos({ left, top });
  }, [anchor, children]);

  if (!anchor || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div ref={ref} className={style.tip} role="tooltip" style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }}>
      {children}
    </div>,
    document.body
  );
};

const TaskValueEffortChart = ({ points, focusedId = null, onPointClick }) => {
  const { formatMessage } = useIntl();
  const [hoverId, setHoverId] = useState(null);
  const [anchor, setAnchor] = useState(null);
  const placed = useMemo(() => placePoints(points || []), [points]);

  useEffect(() => {
    if (!hoverId) {
      return;
    }
    const dismiss = () => {
      setHoverId(null);
      setAnchor(null);
    };
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    return () => {
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [hoverId]);

  const counts = useMemo(() => {
    const out = { big_bets: 0, quick_wins: 0, deprioritize: 0, fill_ins: 0 };
    placed.forEach(point => {
      out[point.quadrant] += 1;
    });
    return out;
  }, [placed]);

  if (!placed.length) {
    return <div className={classnames(style.chart, style.empty)}>{formatMessage({ id: 'position.taskValueEffortEmpty' })}</div>;
  }

  const activeId = hoverId || focusedId;
  const tipPoint = hoverId ? placed.find(point => point.id === hoverId) : null;

  const setHover = (id, el) => {
    setHoverId(id);
    setAnchor(id && el ? el.getBoundingClientRect() : null);
  };

  return (
    <div className={style.chart}>
      <div className={style.body}>
        <div className={style.yaxis} aria-hidden="true">
          <span>{formatMessage({ id: 'position.taskValueEffortHigh' })}</span>
          <span className={style['axis-title']}>{formatMessage({ id: 'position.taskValueEffortAxisEffort' })}</span>
          <span>{formatMessage({ id: 'position.taskValueEffortLow' })}</span>
        </div>
        <div className={style['plot-wrap']}>
          <div className={style.plot} role="group" aria-label={`${formatMessage({ id: 'position.taskValueEffortAxisValue' })} / ${formatMessage({ id: 'position.taskValueEffortAxisEffort' })}`} onMouseLeave={() => setHover(null)}>
            {QUADRANTS.map(q => (
              <div key={q.id} className={classnames(style.quad, style[q.pos], style[`q-${q.id}`])}>
                <span className={style['quad-label']}>
                  {formatMessage({ id: `position.taskValueEffortQ.${q.id}` })}
                  <HintMark title={formatMessage({ id: `position.taskValueEffortQTip.${q.id}` })} />
                  <b>{counts[q.id]}</b>
                </span>
              </div>
            ))}
            {placed.map(point => {
              const tone = confidenceTone(point.confidence);
              return (
                <button
                  key={point.id}
                  type="button"
                  className={classnames(style.dot, style[tone], activeId === point.id && style.active)}
                  style={{
                    left: `calc(${point.leftPct}% + ${point.dx}px)`,
                    top: `calc(${point.topPct}% + ${point.dy}px)`,
                    opacity: point.opacity
                  }}
                  aria-label={`${point.title}. ${formatMessage({ id: 'position.taskValueEffortTipMeta' }, { value: point.value, effort: point.effort })}`}
                  onMouseEnter={e => setHover(point.id, e.currentTarget)}
                  onFocus={e => setHover(point.id, e.currentTarget)}
                  onBlur={() => setHover(null)}
                  onClick={() => onPointClick && onPointClick(point.id)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onPointClick && onPointClick(point.id);
                    }
                  }}
                />
              );
            })}
            {tipPoint && anchor ? (
              <ChartTip anchor={anchor}>
                <strong>{tipPoint.title}</strong>
                <span className={style['tip-meta']}>{formatMessage({ id: 'position.taskValueEffortTipMeta' }, { value: tipPoint.value, effort: tipPoint.effort })}</span>
                <span className={style['tip-foot']}>
                  <span className={classnames(style.badge, style[changeTone(tipPoint.change)])}>{formatMessage({ id: (CHANGE_META[tipPoint.change] || CHANGE_META.stable).labelKey })}</span>
                  <span className={classnames(style.badge, style[confidenceTone(tipPoint.confidence)])}>
                    {formatMessage({ id: 'position.confidence' })} · {formatMessage({ id: (LEVEL_META[tipPoint.confidence] || LEVEL_META.medium).labelKey })}
                  </span>
                  <span className={style['tip-quad']}>{formatMessage({ id: `position.taskValueEffortQ.${tipPoint.quadrant}` })}</span>
                </span>
              </ChartTip>
            ) : null}
          </div>
          <div className={style.xaxis} aria-hidden="true">
            <span>{formatMessage({ id: 'position.taskValueEffortLow' })}</span>
            <span className={style['axis-title']}>{formatMessage({ id: 'position.taskValueEffortAxisValue' })}</span>
            <span>{formatMessage({ id: 'position.taskValueEffortHigh' })}</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default withLocale(TaskValueEffortChart);
