import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useIntl } from '@kne/react-intl';
import { Card, CARD_THEME } from '@kne/system-layout';
import { buildEmployeeSkillFlow } from './employeeSkillFlow';
import '../Position/Detail/roleSkillFlow.css';
import './employeeSkillFlow.css';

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
 * 个人报告「关键技能变化」流图（对齐草稿 EmployeeSkillFlowCard）。
 */
const EmployeeSkillFlowCard = ({ gaps, extra = null }) => {
  const { formatMessage } = useIntl();
  const t = (id, values) => formatMessage({ id: `talentProfile.skillFlow.${id}`, defaultMessage: id }, values);

  const packed = useMemo(
    () => buildEmployeeSkillFlow(gaps, { notInRoleName: formatMessage({ id: 'talentProfile.skillFlow.notInRole' }) }),
    [gaps, formatMessage]
  );
  const flow = packed?.flow;
  const gapByFutureName = packed?.gapByFutureName || new Map();

  const [selectedId, setSelectedId] = useState(() => flow?.future?.[0]?.id ?? null);
  const [focusSide, setFocusSide] = useState('future'); // 'future' | 'today'
  const [selectedTodayId, setSelectedTodayId] = useState(null);
  const bodyRef = useRef(null);
  const canvasRef = useRef(null);
  const canvasInnerRef = useRef(null);
  const gapRef = useRef(null);
  const todayRefs = useRef({});
  const futureRefs = useRef({});
  const [ribbons, setRibbons] = useState([]);
  const [gapOffsetTop, setGapOffsetTop] = useState(0);
  const [gapCaretTop, setGapCaretTop] = useState(22);
  // 窄屏下缺口卡换行到技能列表下方，此时不再跟随选中项位移
  const [gapStacked, setGapStacked] = useState(false);

  useEffect(() => {
    if (!flow?.future?.some(f => f.id === selectedId)) {
      setSelectedId(flow?.future?.[0]?.id ?? null);
      setFocusSide('future');
      setSelectedTodayId(null);
    }
  }, [flow?.future, selectedId]);

  const selected = useMemo(() => flow?.future?.find(f => f.id === selectedId) || null, [flow?.future, selectedId]);
  const selectedGap = selected ? gapByFutureName.get(selected.name) || selected.coachingNote || '' : '';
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

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const inner = canvasInnerRef.current;
    if (!canvas || !inner) {
      setRibbons([]);
      return undefined;
    }
    const measure = () => {
      const links = flow?.links || [];
      if (!links.length) {
        setRibbons([]);
      } else {
        const root = inner.getBoundingClientRect();
        const outIndex = new Map();
        const inIndex = new Map();
        const outCount = new Map();
        const inCount = new Map();
        for (const link of links) {
          outCount.set(link.fromId, (outCount.get(link.fromId) || 0) + 1);
          inCount.set(link.toId, (inCount.get(link.toId) || 0) + 1);
        }
        const next = [];
        for (const link of links) {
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
          const x0 = a.right - root.left - tuck;
          const x1 = b.left - root.left + tuck;
          const y0Mid = (fromSlot.top + fromSlot.bottom) / 2;
          const y1Mid = (toSlot.top + toSlot.bottom) / 2;
          next.push({
            key: `${link.fromId}->${link.toId}`,
            d: sankeyBand(x0, fromSlot.top, fromSlot.bottom, x1, toSlot.top, toSlot.bottom),
            kind: link.kind || 'evolves',
            labelX: (x0 + x1) / 2,
            labelY: (y0Mid + y1Mid) / 2,
            active:
              focusSide === 'today'
                ? Boolean(selectedTodayId && link.fromId === selectedTodayId)
                : Boolean(selected && link.toId === selected.id)
          });
        }
        next.sort((a, b) => Number(a.active) - Number(b.active));
        setRibbons(next);
      }

      const gapEl = gapRef.current;
      const stacked = Boolean(gapEl) && gapEl.offsetTop >= canvas.offsetTop + canvas.offsetHeight - 1;
      setGapStacked(stacked);

      if (!stacked && selected && bodyRef.current && futureRefs.current[selected.id]) {
        const bodyBox = bodyRef.current.getBoundingClientRect();
        const cardBox = futureRefs.current[selected.id].getBoundingClientRect();
        const preferred = Math.max(0, cardBox.top - bodyBox.top);
        const gapH = gapRef.current?.offsetHeight || 140;
        // 以左侧画布高度为轨道，末项上移夹紧，避免位移把整卡撑高
        const maxOffset = Math.max(0, canvas.offsetHeight - gapH);
        const top = Math.min(preferred, maxOffset);
        const caretBase = Math.min(Math.max(18, cardBox.height / 2), 48);
        const caret = Math.min(Math.max(14, caretBase + (preferred - top)), Math.max(14, gapH - 16));
        setGapOffsetTop(top);
        setGapCaretTop(caret);
      } else {
        setGapOffsetTop(0);
        setGapCaretTop(22);
      }
    };
    const syncCanvasScrollable = () => {
      // overflow:hidden 时 scrollHeight 仍反映内容高度；仅内容超出 max-height 才启用内滚
      const needsScroll = canvas.scrollHeight > canvas.clientHeight + 1;
      canvas.classList.toggle('is-scrollable', needsScroll);
    };
    measure();
    syncCanvasScrollable();
    canvas.addEventListener('scroll', measure, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
      measure();
      syncCanvasScrollable();
    }) : null;
    ro?.observe(canvas);
    ro?.observe(inner);
    if (gapRef.current) {
      ro?.observe(gapRef.current);
    }
    return () => {
      canvas.removeEventListener('scroll', measure);
      ro?.disconnect();
      canvas.classList.remove('is-scrollable');
    };
  }, [flow?.links, flow?.today, flow?.future, selected, focusSide, selectedTodayId]);

  if (!flow?.future?.length) {
    return null;
  }

  return (
    <Card
      className="ep-skill-flow-host ep-skill-flow-card"
      theme={CARD_THEME.section}
      hover={false}
      title={formatMessage({ id: 'talentProfile.keySkillChanges' })}
      extra={extra}
    >
      <div className="pd-skill-flow-body ep-skill-flow-body" ref={bodyRef}>
        <div className="pd-skill-flow-canvas ep-skill-flow-canvas" ref={canvasRef}>
          <div className="pd-skill-flow-canvas-inner" ref={canvasInnerRef}>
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
            <div className="pd-skill-flow-ribbon-labels" aria-hidden="true">
              {ribbons.map(r => (
                <span
                  key={`label-${r.key}`}
                  className={`pd-skill-flow-ribbon-kind is-${r.kind}${r.active ? ' is-active' : selected ? ' is-dim' : ''}`}
                  style={{ left: `${r.labelX}px`, top: `${r.labelY}px` }}
                >
                  {t(`kind.${r.kind}`)}
                </span>
              ))}
            </div>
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
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
        <aside
          ref={gapRef}
          className={`pd-skill-flow-detail ep-skill-flow-gap${gapStacked ? ' is-stacked' : ''}`}
          style={{ '--ep-gap-top': `${gapOffsetTop}px`, '--ep-gap-caret': `${gapCaretTop}px` }}
          aria-live="polite"
        >
          {selected ? (
            <div className="pd-skill-flow-detail-inner">
              <div className="pd-skill-flow-detail-main ep-skill-flow-gap-main">
                <div className="ep-skill-flow-gap-head">
                  <div>
                    <h3 className="ep-skill-flow-gap-title">{t('gapMeter')}</h3>
                    <p className="ep-skill-flow-gap-sub">{t('gapSubtitle')}</p>
                  </div>
                </div>
                <p className="ep-skill-flow-gap-text">{selectedGap || t('gapEmpty')}</p>
              </div>
            </div>
          ) : (
            <div className="pd-skill-flow-detail-empty">{t('pickFuture')}</div>
          )}
        </aside>
      </div>
    </Card>
  );
};

export default EmployeeSkillFlowCard;
