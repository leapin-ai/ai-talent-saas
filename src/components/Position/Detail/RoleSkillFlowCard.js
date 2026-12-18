import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useIntl } from '@kne/react-intl';
import { Card, CARD_THEME } from '@kne/system-layout';
import { NOT_IN_ROLE_ID } from './skillChangeFlow';
import './roleSkillFlow.css';

const READINESS_BANDS = ['not_yet', 'emerging', 'developing', 'ready'];
const CATEGORY_KEYS = new Set(['technical', 'soft', 'domain', 'leadership', 'tooling']);

const sankeyBand = (x0, y0Top, y0Bottom, x1, y1Top, y1Bottom) => {
  const gap = Math.max(48, x1 - x0);
  const dx = gap * 0.5;
  return [
    `M ${x0.toFixed(1)} ${y0Top.toFixed(1)}`,
    `C ${(x0 + dx).toFixed(1)} ${y0Top.toFixed(1)}, ${(x1 - dx).toFixed(1)} ${y1Top.toFixed(1)}, ${x1.toFixed(1)} ${y1Top.toFixed(1)}`,
    `L ${x1.toFixed(1)} ${y1Bottom.toFixed(1)}`,
    `C ${(x1 - dx).toFixed(1)} ${y1Bottom.toFixed(1)}, ${(x0 + dx).toFixed(1)} ${y0Bottom.toFixed(1)}, ${x0.toFixed(1)} ${y0Bottom.toFixed(1)}`,
    'Z'
  ].join(' ');
};

const cardSlot = (top, height, rootTop, index, count) => {
  const n = Math.max(1, count);
  const slot = Math.max(height / n, 4);
  const cornerPad = Math.min(n === 1 ? 8 : 2, Math.max(0, slot / 2 - 2));
  const y0 = top - rootTop + slot * index;
  const yTop = y0 + cornerPad;
  const yBottom = y0 + slot - cornerPad;
  if (yBottom <= yTop) {
    const mid = y0 + slot / 2;
    return { top: mid - 2, bottom: mid + 2 };
  }
  return { top: yTop, bottom: yBottom };
};

/**
 * Skills change 流图：今日技能 → 未来技能 + 右侧详情。
 * flow 来自 buildFlowFromSkillChange(outlook.skillChange / role_report.skill_change)。
 */
const RoleSkillFlowCard = ({ flow, onOpenTalent }) => {
  const { formatMessage } = useIntl();
  const t = (id, values) => formatMessage({ id: `position.skillFlow.${id}`, defaultMessage: id }, values);
  const [selectedId, setSelectedId] = useState(() => flow?.future?.[0]?.id ?? null);
  const [focusSide, setFocusSide] = useState('future'); // 'future' | 'today'
  const [selectedTodayId, setSelectedTodayId] = useState(null);
  const canvasRef = useRef(null);
  const todayRefs = useRef({});
  const futureRefs = useRef({});
  const [ribbons, setRibbons] = useState([]);

  useEffect(() => {
    if (!flow?.future?.some(f => f.id === selectedId)) {
      setSelectedId(flow?.future?.[0]?.id ?? null);
      setFocusSide('future');
      setSelectedTodayId(null);
    }
  }, [flow?.future, selectedId]);

  const selected = useMemo(() => flow?.future?.find(f => f.id === selectedId) || null, [flow?.future, selectedId]);
  const activeTodayIds = useMemo(() => new Set(selected?.growsFromIds || []), [selected]);
  const todayTargetIds = useMemo(() => {
    if (focusSide !== 'today' || !selectedTodayId) {
      return new Set();
    }
    return new Set((flow?.links || []).filter(l => l.fromId === selectedTodayId).map(l => l.toId));
  }, [flow?.links, focusSide, selectedTodayId]);

  const selectFuture = futureId => {
    setFocusSide('future');
    setSelectedTodayId(null);
    setSelectedId(futureId);
  };

  const selectToday = todayId => {
    const targets = (flow?.links || []).filter(l => l.fromId === todayId).map(l => l.toId);
    setFocusSide('today');
    setSelectedTodayId(todayId);
    if (!targets.length) {
      return;
    }
    setSelectedId(prev => (targets.includes(prev) ? prev : targets[0]));
  };

  const todayById = useMemo(() => new Map((flow?.today || []).map(item => [item.id, item])), [flow?.today]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !flow?.links?.length) {
      setRibbons([]);
      return undefined;
    }
    const measure = () => {
      const root = canvas.getBoundingClientRect();
      const outIndex = new Map();
      const inIndex = new Map();
      const outCount = new Map();
      const inCount = new Map();
      for (const link of flow.links) {
        outCount.set(link.fromId, (outCount.get(link.fromId) || 0) + 1);
        inCount.set(link.toId, (inCount.get(link.toId) || 0) + 1);
      }
      const next = [];
      for (const link of flow.links) {
        const fromEl = todayRefs.current[link.fromId];
        const toEl = futureRefs.current[link.toId];
        if (!fromEl || !toEl) {
          continue;
        }
        const a = fromEl.getBoundingClientRect();
        const b = toEl.getBoundingClientRect();
        const oi = outIndex.get(link.fromId) || 0;
        outIndex.set(link.fromId, oi + 1);
        const ii = inIndex.get(link.toId) || 0;
        inIndex.set(link.toId, ii + 1);
        const fromSlot = cardSlot(a.top, a.height, root.top, oi, outCount.get(link.fromId) || 1);
        const toSlot = cardSlot(b.top, b.height, root.top, ii, inCount.get(link.toId) || 1);
        const tuck = 12;
        next.push({
          key: `${link.fromId}->${link.toId}`,
          d: sankeyBand(a.right - root.left - tuck, fromSlot.top, fromSlot.bottom, b.left - root.left + tuck, toSlot.top, toSlot.bottom),
          active:
            focusSide === 'today'
              ? Boolean(selectedTodayId && link.fromId === selectedTodayId)
              : Boolean(selected && link.toId === selected.id)
        });
      }
      next.sort((a, b) => Number(a.active) - Number(b.active));
      setRibbons(next);
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(canvas);
    return () => ro?.disconnect();
  }, [flow?.links, flow?.today, flow?.future, selected, focusSide, selectedTodayId]);

  if (!flow?.future?.length) {
    return null;
  }

  const categoryKey = selected?.category && CATEGORY_KEYS.has(String(selected.category)) ? selected.category : null;
  const categoryLabel = categoryKey ? formatMessage({ id: `position.skillFlow.category.${categoryKey}` }) : '';

  return (
    <Card className="pd-skill-flow-card" theme={CARD_THEME.section} hover={false} title={t('title')} description={t('subtitle')}>
      <div className="pd-skill-flow-body">
        <div className="pd-skill-flow-canvas" ref={canvasRef}>
          <svg className="pd-skill-flow-ribbons is-idle" aria-hidden="true">
            {ribbons
              .filter(r => !r.active)
              .map(r => (
                <path key={r.key} d={r.d} className={`pd-skill-flow-ribbon${selected ? ' is-dim' : ''}`} />
              ))}
          </svg>
          <svg className="pd-skill-flow-ribbons is-active-layer" aria-hidden="true">
            {ribbons
              .filter(r => r.active)
              .map(r => (
                <path key={r.key} d={r.d} className="pd-skill-flow-ribbon is-active" />
              ))}
          </svg>
          <div className="pd-skill-flow-col is-today">
            <h3 className="pd-skill-flow-col-title">{t('todayCol', { count: flow.today.length })}</h3>
            <ul className="pd-skill-flow-today-list">
              {flow.today.map(item => {
                const active = focusSide === 'today' ? item.id === selectedTodayId : activeTodayIds.has(item.id);
                return (
                  <li key={item.id} className={active ? 'is-raised' : undefined}>
                    <button
                      type="button"
                      className={`pd-skill-flow-today-pill${active ? ' is-active' : ''}`}
                      aria-pressed={active}
                      ref={el => {
                        todayRefs.current[item.id] = el;
                      }}
                      onClick={() => selectToday(item.id)}
                    >
                      {item.name}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="pd-skill-flow-col is-future">
            <h3 className="pd-skill-flow-col-title">{t('futureCol', { count: flow.future.length })}</h3>
            <ul className="pd-skill-flow-future-list">
              {flow.future.map(skill => {
                const active = selected?.id === skill.id;
                const related = focusSide === 'today' && todayTargetIds.has(skill.id);
                return (
                  <li key={skill.id} className={active || related ? 'is-raised' : undefined}>
                    <button
                      type="button"
                      className={`pd-skill-flow-future-card${active ? ' is-active' : related ? ' is-related' : ''}`}
                      aria-pressed={active}
                      ref={el => {
                        futureRefs.current[skill.id] = el;
                      }}
                      onClick={() => selectFuture(skill.id)}
                    >
                      <span className="pd-skill-flow-future-name">{skill.name}</span>
                      <span className="pd-skill-flow-future-meta">
                        <span className={`pd-skill-flow-dot is-${skill.readiness}`} />
                        <span>{t(`readiness.${skill.readiness}`)}</span>
                        <span>·</span>
                        <span>{t(`kind.${skill.kind}`)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
        <aside className="pd-skill-flow-detail" aria-live="polite">
          {selected ? (
            <div className="pd-skill-flow-detail-inner">
              <div className="pd-skill-flow-detail-main">
                <p className="pd-skill-flow-detail-kicker">{t('futureSkill')}</p>
                <h3 className="pd-skill-flow-detail-title">{selected.name}</h3>
                <div className="pd-skill-flow-chips">
                  <span className={`pd-skill-flow-chip is-${selected.kind}`}>{t(`kind.${selected.kind}`)}</span>
                  {categoryLabel ? <span className="pd-skill-flow-chip">{categoryLabel}</span> : null}
                </div>
                {(() => {
                  const sourcedIds = (selected.growsFromIds || []).filter(id => id !== NOT_IN_ROLE_ID);
                  if (!sourcedIds.length) {
                    return null;
                  }
                  return (
                    <div className="pd-skill-flow-block">
                      <h4>{t('sourcedFrom')}</h4>
                      <ul className="pd-skill-flow-grows">
                        {sourcedIds.map(id => (
                          <li key={id}>{todayById.get(id)?.name || id}</li>
                        ))}
                      </ul>
                    </div>
                  );
                })()}
                <div className="pd-skill-flow-block">
                  <div className="pd-skill-flow-block-head">
                    <h4>{t('teamReadiness')}</h4>
                    <p className={`pd-skill-flow-readiness-label is-${selected.readiness}`}>{t(`readiness.${selected.readiness}`)}</p>
                  </div>
                  <div className="pd-skill-flow-readiness" aria-hidden="true">
                    {READINESS_BANDS.map(band => (
                      <span key={band} className={`pd-skill-flow-readiness-seg is-${band}${band === selected.readiness ? ' is-current' : ''}`} />
                    ))}
                  </div>
                </div>
                {selected.coachingNote ? (
                  <div className="pd-skill-flow-coaching">
                    <h4>{t('coaching')}</h4>
                    <p>{selected.coachingNote}</p>
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                className="pd-skill-flow-cta"
                disabled={typeof onOpenTalent !== 'function'}
                onClick={() => {
                  if (typeof onOpenTalent === 'function') {
                    onOpenTalent(selected);
                  }
                }}
              >
                <span>{t('openTalent')}</span>
                <span className="pd-skill-flow-cta-arrow" aria-hidden="true">
                  →
                </span>
              </button>
            </div>
          ) : (
            <div className="pd-skill-flow-detail-empty">{t('pickFuture')}</div>
          )}
        </aside>
      </div>
    </Card>
  );
};

export default RoleSkillFlowCard;
