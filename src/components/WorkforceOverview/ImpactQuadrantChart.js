import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import classnames from 'classnames';
import HintMark from '../../commons/HintMark';
import style from './style.module.scss';

const DEFAULT_SIZE = { w: 760, h: 380 };
const PAD = { l: 32, r: 16, t: 16, b: 28 };
const GOLDEN_CUT = (Math.sqrt(5) - 1) / 2;
const SCORE_X_MAX = 100;

const LABEL_GAP = 4;
const LABEL_MAX_W = 160;
const LABEL_LINE_H = 16;
const plotScoreOf = point => (point.plotScore == null ? point.score : point.plotScore);
const plotRatioOf = point => {
  if (point.plotRatio != null) {
    return point.plotRatio;
  }
  if (point.populationRatio != null) {
    return point.populationRatio;
  }
  return 0;
};

/** 圆心按分数/人数占比落点后，再把整圈（含选中环）收进坐标矩形 */
const clampCenter = (cx, cy, radius, plot) => {
  const minX = plot.left + radius;
  const maxX = Math.max(minX, plot.right - radius);
  const minY = plot.top + radius;
  const maxY = Math.max(minY, plot.bottom - radius);
  return {
    cx: Math.min(maxX, Math.max(minX, cx)),
    cy: Math.min(maxY, Math.max(minY, cy))
  };
};

const estimateTextWidth = title => {
  let width = 0;
  String(title || '')
    .split('')
    .forEach(ch => {
      width += /[\u4e00-\u9fff]/.test(ch) ? 12 : 6.4;
    });
  return width;
};

const estimateBox = (title, cx, cy, radius, align, placement, dy = 0) => {
  const textW = estimateTextWidth(title);
  const w = Math.min(LABEL_MAX_W, textW + 4);
  const h = Math.max(LABEL_LINE_H, Math.ceil(textW / LABEL_MAX_W) * LABEL_LINE_H);
  const sideOffset = align === 'center' ? 0 : radius + LABEL_GAP;
  let x = cx - w / 2;
  if (align === 'left') {
    x = cx - sideOffset - w;
  }
  if (align === 'right') {
    x = cx + sideOffset;
  }
  let y = cy + radius + LABEL_GAP;
  if (placement === 'above') {
    y = cy - radius - LABEL_GAP - h;
  }
  if (placement === 'middle') {
    y = cy - h / 2;
  }
  return { x, y: y + dy, w, h };
};

const placeLabels = (points, centerOf, size) => {
  const placed = [];
  const occupied = points.map(point => {
    const r = point.radius + 1;
    const { cx, cy } = centerOf(point);
    return {
      x: cx - r,
      y: cy - r,
      w: r * 2,
      h: r * 2
    };
  });

  const overlaps = a => occupied.some(b => a.x < b.x + b.w + 2 && a.x + a.w + 2 > b.x && a.y < b.y + b.h + 2 && a.y + a.h + 2 > b.y);

  const sorted = [...points].sort((a, b) => centerOf(a).cy - centerOf(b).cy || plotScoreOf(a) - plotScoreOf(b));
  const attempts = [
    { align: 'center', placement: 'below' },
    { align: 'center', placement: 'above' },
    { align: 'right', placement: 'middle' },
    { align: 'left', placement: 'middle' },
    { align: 'right', placement: 'below' },
    { align: 'left', placement: 'below' },
    { align: 'right', placement: 'above' },
    { align: 'left', placement: 'above' }
  ];
  const dyOffsets = [0, 14, -14, 28, -28, 42, -42];

  sorted.forEach(point => {
    const { cx, cy } = centerOf(point);
    let chosen = null;
    let align = 'center';

    for (let d = 0; d < dyOffsets.length && !chosen; d += 1) {
      for (let i = 0; i < attempts.length; i += 1) {
        const attempt = attempts[i];
        const box = estimateBox(point.title, cx, cy, point.radius, attempt.align, attempt.placement, dyOffsets[d]);
        if (box.x < 2 || box.x + box.w > size.w - 2) {
          continue;
        }
        if (box.y < 2 || box.y + box.h > size.h - PAD.b) {
          continue;
        }
        if (!overlaps(box)) {
          chosen = box;
          align = attempt.align;
          break;
        }
      }
    }

    // 放不下就不画标签，避免硬叠；气泡 title / 侧栏仍可看名称
    if (!chosen) {
      return;
    }

    occupied.push(chosen);
    placed.push({
      roleId: point.roleId,
      title: point.title,
      left: chosen.x,
      top: chosen.y,
      width: chosen.w,
      align
    });
  });

  return placed;
};

const ImpactQuadrantChart = ({ points, focusedRoleId, onPointClick, onBackgroundClick, formatMessage }) => {
  const containerRef = useRef(null);
  const [size, setSize] = useState(DEFAULT_SIZE);
  const hasFocus = Boolean(focusedRoleId);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return undefined;
    }
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width < 1 || height < 1) {
        return;
      }
      setSize(prev => (Math.round(prev.w) === Math.round(width) && Math.round(prev.h) === Math.round(height) ? prev : { w: width, h: height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const innerW = Math.max(0, size.w - PAD.l - PAD.r);
  const innerH = Math.max(0, size.h - PAD.t - PAD.b);
  const plotRight = PAD.l + innerW;
  const plotBottom = PAD.t + innerH;

  const scales = useMemo(() => {
    const xScale = score => PAD.l + (score / SCORE_X_MAX) * innerW;
    const yScale = ratio => PAD.t + innerH - ratio * innerH;
    const plot = { left: PAD.l, right: plotRight, top: PAD.t, bottom: plotBottom };
    const centerOf = point => {
      const inset = point.radius + 4;
      return clampCenter(xScale(plotScoreOf(point)), yScale(plotRatioOf(point)), inset, plot);
    };
    return { xScale, yScale, centerOf };
  }, [innerW, innerH, plotRight, plotBottom]);

  const labels = useMemo(() => placeLabels(points, scales.centerOf, size), [points, scales, size]);

  if (!points.length) {
    return <div ref={containerRef} className={style['impact-chart']} />;
  }

  const { xScale, yScale, centerOf } = scales;
  const xCut = xScale(SCORE_X_MAX * GOLDEN_CUT);
  const yCut = yScale(GOLDEN_CUT);
  const fillInset = 1;

  const quadrantRects = [
    {
      id: 'high',
      x: PAD.l + fillInset,
      y: PAD.t,
      w: xCut - PAD.l - fillInset,
      h: yCut - PAD.t - fillInset,
      labelX: PAD.l + 12,
      labelY: PAD.t + 18,
      anchor: 'start'
    },
    {
      id: 'critical',
      x: xCut + fillInset,
      y: PAD.t,
      w: plotRight - xCut - fillInset,
      h: yCut - PAD.t - fillInset,
      labelX: plotRight - 12,
      labelY: PAD.t + 18,
      anchor: 'end'
    },
    {
      id: 'watch',
      x: PAD.l + fillInset,
      y: yCut + fillInset,
      w: xCut - PAD.l - fillInset,
      h: plotBottom - yCut - fillInset,
      labelX: PAD.l + 12,
      labelY: plotBottom - 12,
      anchor: 'start'
    },
    {
      id: 'monitor',
      x: xCut + fillInset,
      y: yCut + fillInset,
      w: plotRight - xCut - fillInset,
      h: plotBottom - yCut - fillInset,
      labelX: plotRight - 12,
      labelY: plotBottom - 12,
      anchor: 'end'
    }
  ];

  return (
    <div ref={containerRef} className={classnames(style['impact-chart'], hasFocus && style['impact-chart-focused'])} onClick={() => onBackgroundClick && onBackgroundClick()}>
      <svg className={style['impact-svg']} viewBox={`0 0 ${size.w} ${size.h}`} role="group" aria-label={`${formatMessage({ id: 'workforceOverview.impact.axisX' })} / ${formatMessage({ id: 'workforceOverview.impact.axisY' })}`}>
        {quadrantRects.map(rect => (
          <rect key={rect.id} className={classnames(style['q-fill'], style[`q-fill-${rect.id}`])} x={rect.x} y={rect.y} width={Math.max(0, rect.w)} height={Math.max(0, rect.h)} />
        ))}
        {quadrantRects.map(rect => {
          const labelWidth = 156;
          return (
            <foreignObject
              key={`label-${rect.id}`}
              x={rect.anchor === 'end' ? rect.labelX - labelWidth : rect.labelX}
              y={rect.labelY - 14}
              width={labelWidth}
              height={22}
              onMouseDown={event => event.stopPropagation()}
              onClick={event => event.stopPropagation()}
            >
              <div xmlns="http://www.w3.org/1999/xhtml" className={classnames(style['q-label-html'], style[`q-label-${rect.id}`], rect.anchor === 'end' && style['is-end'])}>
                <span>{formatMessage({ id: `workforceOverview.impact.q.${rect.id}` })}</span>
                <HintMark title={formatMessage({ id: `workforceOverview.impact.qTip.${rect.id}` })} />
              </div>
            </foreignObject>
          );
        })}
        <line className={style.cross} x1={xCut} y1={PAD.t} x2={xCut} y2={plotBottom} />
        <line className={style.cross} x1={PAD.l} y1={yCut} x2={plotRight} y2={yCut} />
        <g aria-hidden="true">
          <line className={style.axis} x1={PAD.l} y1={plotBottom} x2={plotRight} y2={plotBottom} />
          <line className={style.axis} x1={PAD.l} y1={plotBottom} x2={PAD.l} y2={PAD.t} />
        </g>
        <text className={style['axis-label']} x={PAD.l} y={plotBottom + 19} textAnchor="start">
          {formatMessage({ id: 'workforceOverview.impact.axisXLow' })}
        </text>
        <text className={style['axis-label']} x={plotRight} y={plotBottom + 19} textAnchor="end">
          {formatMessage({ id: 'workforceOverview.impact.axisXHigh' })}
        </text>
        <text className={style['axis-label']} transform={`translate(${PAD.l - 14} ${PAD.t + innerH / 2}) rotate(-90)`} textAnchor="middle">
          {formatMessage({ id: 'workforceOverview.impact.axisY' })}
        </text>
        {points.map(point => {
          const { cx, cy } = centerOf(point);
          const isActive = focusedRoleId === point.roleId;
          return (
            <g key={point.roleId} className={classnames(style.point, isActive ? style['point-active'] : hasFocus ? style['point-dimmed'] : null)}>
              {isActive ? <circle className={style['bubble-ring']} cx={cx} cy={cy} r={point.radius + 4} aria-hidden="true" /> : null}
              <circle
                className={classnames(style.bubble, style[`bubble-${point.quadrant}`])}
                cx={cx}
                cy={cy}
                r={point.radius}
                role="button"
                tabIndex={0}
                aria-label={`${point.title}. ${formatMessage({ id: `workforceOverview.impact.q.${point.quadrant}` })}`}
                aria-pressed={isActive}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onPointClick && onPointClick(point.roleId);
                  }
                }}
                onClick={event => {
                  event.stopPropagation();
                  onPointClick && onPointClick(point.roleId);
                }}
              >
                <title>{`${point.title} · ${point.score}`}</title>
              </circle>
            </g>
          );
        })}
      </svg>
      <div className={style['name-labels']} aria-hidden="true">
        {labels.map(label => (
          <span
            key={label.roleId}
            className={classnames(style['name-label'], style[`name-label-${label.align}`], focusedRoleId === label.roleId ? style['name-label-active'] : hasFocus ? style['name-label-dimmed'] : null)}
            style={{ left: label.left, top: label.top, width: label.width }}
          >
            {label.title}
          </span>
        ))}
      </div>
    </div>
  );
};

export default ImpactQuadrantChart;
