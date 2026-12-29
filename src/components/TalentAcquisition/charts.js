import { Empty } from 'antd';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import style from './style.module.scss';

/** 对齐 @kne/react-box 的 defaultColors 默认配色 */
export const BOX_COLORS = {
  purple: '#9333ea',
  orange: '#fb923c',
  blue: '#0ea5e9',
  pink: '#fb7185',
  green: '#10b981',
  yellow: '#f59e0b',
  red: '#ef4444',
  gray: '#6b7280',
  black: '#000000'
};

export const BOX_PALETTE = [BOX_COLORS.blue, BOX_COLORS.purple, BOX_COLORS.green, BOX_COLORS.orange, BOX_COLORS.pink, BOX_COLORS.yellow, BOX_COLORS.gray];

const hexToRgba = (hex, alpha) => {
  const clean = String(hex || '').replace('#', '');
  const value = clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean;
  const num = Number.parseInt(value, 16);
  if (Number.isNaN(num)) {
    return `rgba(14,165,233,${alpha})`;
  }
  return `rgba(${(num >> 16) & 255},${(num >> 8) & 255},${num & 255},${alpha})`;
};

const TOOLTIP = {
  backgroundColor: 'rgba(255,255,255,0.96)',
  borderColor: '#e2e8f0',
  borderWidth: 1,
  padding: [8, 12],
  textStyle: { color: '#334155', fontSize: 12 }
};

// Echart 容器自带 min-height: 300px，需要覆盖
const chartStyle = height => ({ width: '100%', height, minHeight: 0 });

export const ChartEmpty = ({ height }) => {
  const { formatMessage } = useIntl();
  return (
    <div className={style.chartEmpty} style={{ height }}>
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={formatMessage({ id: 'empty' })} />
    </div>
  );
};

const gaussian = (x, mean, sigma) => Math.exp(-((x - mean) ** 2) / (2 * sigma ** 2));

/** 得分分布：横轴 0-100 分，曲线由每位候选人的真实得分平滑得到 */
export const ScoreDistribution = createWithRemoteLoader({
  modules: ['components-thirdparty:Echart']
})(({ remoteModules, stats, color = BOX_COLORS.blue, height = 160 }) => {
  const [Echart] = remoteModules;
  const { formatMessage } = useIntl();
  const { avg, min, max, values } = stats;
  const points = Array.from({ length: 101 }, (_, x) => [x, values.reduce((sum, value) => sum + gaussian(x, value, 6), 0)]);
  const peak = Math.max(...points.map(item => item[1])) || 1;
  const boundLabel = (name, value, align) => ({
    xAxis: value,
    lineStyle: { color: hexToRgba(color, 0.45), type: 'dashed', width: 1 },
    label: { formatter: `${name} ${value}`, position: 'end', align, color: BOX_COLORS.gray, fontSize: 11, distance: 4 }
  });
  const marks = [
    {
      xAxis: avg,
      lineStyle: { color, type: 'solid', width: 2 },
      label: {
        formatter: `${formatMessage({ id: 'averageShort' })} ${avg}`,
        position: 'insideEndTop',
        color: '#fff',
        backgroundColor: color,
        borderRadius: 4,
        padding: [2, 6],
        fontSize: 11,
        fontWeight: 600
      }
    }
  ];
  if (max > min) {
    marks.push(boundLabel(formatMessage({ id: 'lowestShort' }), min, 'right'), boundLabel(formatMessage({ id: 'highestShort' }), max, 'left'));
  }
  return (
    <Echart
      style={chartStyle(height)}
      option={{
        animationDuration: 300,
        grid: { left: 28, right: 28, top: 26, bottom: 24 },
        tooltip: Object.assign({}, TOOLTIP, {
          trigger: 'axis',
          axisPointer: { type: 'line', lineStyle: { color: hexToRgba(color, 0.5), type: 'dashed' } },
          formatter: params => {
            const from = Math.min(95, Math.floor((params[0]?.value?.[0] || 0) / 5) * 5);
            const to = from + 5;
            const count = values.filter(value => value >= from && (to === 100 ? value <= to : value < to)).length;
            return `<div style="font-weight:600;margin-bottom:2px">${from}–${to}</div><div>${formatMessage({ id: 'peopleCount' }, { count })}</div>`;
          }
        }),
        xAxis: {
          type: 'value',
          min: 0,
          max: 100,
          interval: 20,
          axisLine: { lineStyle: { color: '#e2e8f0' } },
          axisTick: { show: false },
          axisLabel: { color: BOX_COLORS.gray, fontSize: 11 },
          splitLine: { lineStyle: { color: '#f1f5f9', type: 'dashed' } }
        },
        yAxis: { type: 'value', show: false, min: 0, max: peak * 1.15 },
        series: [
          {
            type: 'line',
            smooth: true,
            showSymbol: false,
            data: points,
            lineStyle: { color, width: 2.5 },
            areaStyle: {
              color: {
                type: 'linear',
                x: 0,
                y: 0,
                x2: 0,
                y2: 1,
                colorStops: [
                  { offset: 0, color: hexToRgba(color, 0.26) },
                  { offset: 1, color: hexToRgba(color, 0.02) }
                ]
              }
            },
            markLine: { symbol: 'none', silent: true, animation: false, data: marks },
            markArea: max > min ? { silent: true, itemStyle: { color: hexToRgba(color, 0.07) }, data: [[{ xAxis: min }, { xAxis: max }]] } : undefined
          }
        ]
      }}
    />
  );
});

/** AI 面试使用情况：横向柱状对比各环节人数 */
export const UsageBarChart = createWithRemoteLoader({
  modules: ['components-thirdparty:Echart']
})(({ remoteModules, rows, height = 188 }) => {
  const [Echart] = remoteModules;
  const max = Math.max(0, ...rows.map(item => item.value));
  if (!max) {
    return <ChartEmpty height={height} />;
  }
  return (
    <Echart
      style={chartStyle(height)}
      option={{
        animationDuration: 300,
        grid: { left: 8, right: 8, top: 8, bottom: 8, containLabel: true },
        tooltip: Object.assign({}, TOOLTIP, {
          trigger: 'axis',
          axisPointer: { type: 'none' },
          formatter: params => {
            const item = rows[params[0]?.dataIndex];
            if (!item) {
              return '';
            }
            return `<div style="font-weight:600;margin-bottom:2px">${item.name}</div><div>${item.value}${item.extra ? `（${item.extra}）` : ''}</div>`;
          }
        }),
        xAxis: { type: 'value', max, show: false },
        yAxis: [
          {
            type: 'category',
            inverse: true,
            data: rows.map(item => item.name),
            axisLine: { show: false },
            axisTick: { show: false },
            axisLabel: { color: '#334155', fontSize: 12, fontWeight: 500 }
          },
          {
            type: 'category',
            inverse: true,
            data: rows.map(item => (item.extra ? `${item.value} · ${item.extra}` : String(item.value))),
            axisLine: { show: false },
            axisTick: { show: false },
            axisLabel: { color: BOX_COLORS.gray, fontSize: 12, fontWeight: 600 }
          }
        ],
        series: [
          {
            type: 'bar',
            barWidth: 12,
            showBackground: true,
            backgroundStyle: { color: '#f1f5f9', borderRadius: 6 },
            data: rows.map(item => ({
              value: item.value,
              itemStyle: { color: item.color, borderRadius: 6 }
            }))
          }
        ]
      }}
    />
  );
});

export const BigFiveRadar = createWithRemoteLoader({
  modules: ['components-thirdparty:Echart']
})(({ remoteModules, rows, height = 270 }) => {
  const [Echart] = remoteModules;
  const color = BOX_COLORS.purple;
  return (
    <Echart
      style={chartStyle(height)}
      option={{
        animationDuration: 300,
        tooltip: Object.assign({}, TOOLTIP, {
          trigger: 'item',
          formatter: () => rows.map(item => `<div style="display:flex;justify-content:space-between;gap:16px"><span>${item.label}</span><strong>${item.value}</strong></div>`).join('')
        }),
        radar: {
          indicator: rows.map(item => ({ name: `${item.label}\n{score|${item.value}}`, max: 100 })),
          center: ['50%', '54%'],
          radius: '62%',
          splitNumber: 4,
          axisNameGap: 10,
          axisName: {
            color: BOX_COLORS.gray,
            fontSize: 12,
            fontWeight: 500,
            lineHeight: 18,
            rich: { score: { color, fontSize: 15, fontWeight: 700, lineHeight: 20 } }
          },
          splitLine: { lineStyle: { color: '#e2e8f0' } },
          axisLine: { lineStyle: { color: '#e2e8f0' } },
          splitArea: { areaStyle: { color: ['#ffffff', '#f8fafc'] } }
        },
        series: [
          {
            type: 'radar',
            symbol: 'circle',
            symbolSize: 7,
            lineStyle: { width: 2, color },
            itemStyle: { color, borderColor: '#fff', borderWidth: 1.5 },
            areaStyle: { color: hexToRgba(color, 0.18) },
            data: [{ value: rows.map(item => item.value) }]
          }
        ]
      }}
    />
  );
});

/** 环形图：rows 为 [{ name, value, color }]，中间显示汇总，下方图例带人数和占比 */
export const DonutChart = createWithRemoteLoader({
  modules: ['components-thirdparty:Echart']
})(({ remoteModules, rows, centerValue, centerLabel, inline, height = 190 }) => {
  const [Echart] = remoteModules;
  const total = rows.reduce((sum, item) => sum + item.value, 0);
  // 全为 0 时 ECharts 会画一个灰色圆环，须先判空
  if (!total) {
    return <ChartEmpty height={height} />;
  }
  const activeRows = rows.filter(item => item.value > 0);
  const multi = activeRows.length > 1;
  return (
    <>
      <div className={style.donut}>
        <Echart
          style={chartStyle(height)}
          option={{
            animationDuration: 300,
            tooltip: Object.assign({}, TOOLTIP, { trigger: 'item', formatter: '{b}：{c}（{d}%）' }),
            series: [
              {
                type: 'pie',
                radius: ['62%', '86%'],
                padAngle: multi ? 2 : 0,
                itemStyle: multi ? { borderRadius: 6, borderColor: '#fff', borderWidth: 2 } : { borderRadius: 0, borderWidth: 0 },
                emphasis: { scale: true, scaleSize: 4 },
                label: { show: false },
                labelLine: { show: false },
                data: activeRows.map(item => ({ name: item.name, value: item.value, itemStyle: { color: item.color } }))
              }
            ]
          }}
        />
        <div className={style.donutCenter}>
          <strong>{centerValue}</strong>
          <span>{centerLabel}</span>
        </div>
      </div>
      <ul className={`${style.donutLegend} ${inline ? style.donutLegendInline : ''}`}>
        {rows.map(item => (
          <li key={item.key}>
            <i style={{ background: item.color }} />
            <span>{item.name}</span>
            <strong>{item.value}</strong>
            <em>{Math.round((item.value / total) * 100)}%</em>
          </li>
        ))}
      </ul>
    </>
  );
});

export const FunnelChart = createWithRemoteLoader({
  modules: ['components-thirdparty:Echart']
})(({ remoteModules, steps, height = 270 }) => {
  const [Echart] = remoteModules;
  const max = Math.max(0, ...steps.map(item => item.value));
  if (!max) {
    return <ChartEmpty height={height} />;
  }
  const first = steps[0]?.value || max;
  const rateOf = value => (first > 0 ? Math.min(100, Math.round((value / first) * 100)) : 0);
  return (
    <Echart
      style={chartStyle(height)}
      option={{
        animationDuration: 300,
        tooltip: Object.assign({}, TOOLTIP, {
          trigger: 'item',
          formatter: params => {
            const item = steps[params.dataIndex];
            const rate = rateOf(params.value);
            return `<div style="font-weight:600;margin-bottom:2px">${params.name}</div><div>${params.value}（${rate}%）</div>${item?.current != null ? `<div style="color:#6b7280;margin-top:2px">${item.current} / ${params.value}</div>` : ''}`;
          }
        }),
        series: [
          {
            type: 'funnel',
            left: '4%',
            top: 12,
            bottom: 12,
            width: '56%',
            min: 0,
            max,
            minSize: '14%',
            maxSize: '100%',
            sort: 'none',
            gap: 4,
            itemStyle: { borderWidth: 0, borderRadius: 4 },
            label: {
              show: true,
              position: 'right',
              formatter: params => `{name|${params.name}}  {val|${params.value}}  {rate|${rateOf(params.value)}%}`,
              rich: {
                name: { color: '#334155', fontSize: 12 },
                val: { color: '#0f172a', fontWeight: 700, fontSize: 12 },
                rate: { color: BOX_COLORS.gray, fontSize: 11 }
              }
            },
            labelLine: { show: true, length: 12, lineStyle: { color: '#cbd5e1', width: 1 } },
            data: steps.map((item, index) => ({
              name: item.label,
              value: item.value,
              itemStyle: { color: BOX_PALETTE[index % BOX_PALETTE.length] }
            }))
          }
        ]
      }}
    />
  );
});

/** 比率横向柱状图：用于初筛规则明细、防作弊各项检测通过率 */
export const HorizontalRateChart = createWithRemoteLoader({
  modules: ['components-thirdparty:Echart']
})(({ remoteModules, rows, height }) => {
  const [Echart] = remoteModules;
  const chartHeight = height || Math.max(120, rows.length * 40 + 16);
  if (!rows.length) {
    return <ChartEmpty height={chartHeight} />;
  }
  return (
    <Echart
      style={chartStyle(chartHeight)}
      option={{
        animationDuration: 300,
        grid: { left: 8, right: 8, top: 8, bottom: 8, containLabel: true },
        tooltip: Object.assign({}, TOOLTIP, {
          trigger: 'axis',
          axisPointer: { type: 'none' },
          formatter: params => {
            const item = rows[params[0]?.dataIndex];
            if (!item) {
              return '';
            }
            return `<div style="font-weight:600;margin-bottom:2px">${item.fullName || item.name}</div><div>${item.detail}</div>`;
          }
        }),
        xAxis: { type: 'value', min: 0, max: 100, show: false },
        yAxis: [
          {
            type: 'category',
            inverse: true,
            data: rows.map(item => item.name),
            axisLine: { show: false },
            axisTick: { show: false },
            axisLabel: { color: '#334155', fontSize: 12, width: 120, overflow: 'truncate' }
          },
          {
            type: 'category',
            inverse: true,
            data: rows.map(item => item.detail),
            axisLine: { show: false },
            axisTick: { show: false },
            axisLabel: { color: BOX_COLORS.gray, fontSize: 12, fontWeight: 500 }
          }
        ],
        series: [
          {
            type: 'bar',
            barWidth: 10,
            showBackground: true,
            backgroundStyle: { color: '#f1f5f9', borderRadius: 5 },
            data: rows.map(item => ({
              value: item.rate,
              itemStyle: { color: item.color || BOX_COLORS.blue, borderRadius: 5 }
            }))
          }
        ]
      }}
    />
  );
});
