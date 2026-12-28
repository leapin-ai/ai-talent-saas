import { Empty } from 'antd';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import style from './style.module.scss';

const BLUE = '#2563eb';
const FUNNEL_COLORS = ['#1d4ed8', '#2563eb', '#3b82f6', '#0f766e', '#60a5fa', '#14b8a6'];

const TOOLTIP = {
  backgroundColor: 'rgba(255,255,255,0.96)',
  borderColor: '#e2e8f0',
  borderWidth: 1,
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
})(({ remoteModules, stats, height = 96 }) => {
  const [Echart] = remoteModules;
  const { formatMessage } = useIntl();
  const { avg, min, max, values } = stats;
  const points = Array.from({ length: 101 }, (_, x) => [x, values.reduce((sum, value) => sum + gaussian(x, value, 6), 0)]);
  const peak = Math.max(...points.map(item => item[1]));
  const boundLabel = (name, value, position) => ({
    xAxis: value,
    lineStyle: { color: '#93c5fd', type: 'dashed', width: 1 },
    label: { formatter: `${name} ${value}`, position: 'end', align: position, color: '#64748b', fontSize: 11 }
  });
  const marks = [{ xAxis: avg, lineStyle: { color: BLUE, type: 'solid', width: 2 }, label: { formatter: `${formatMessage({ id: 'averageShort' })} ${avg}`, position: 'start', color: BLUE, fontSize: 12, fontWeight: 700 } }];
  if (max > min) {
    marks.push(boundLabel(formatMessage({ id: 'lowestShort' }), min, 'right'), boundLabel(formatMessage({ id: 'highestShort' }), max, 'left'));
  }
  return (
    <Echart
      style={chartStyle(height)}
      option={{
        animationDuration: 280,
        grid: { left: 36, right: 36, top: 20, bottom: 20 },
        tooltip: Object.assign({}, TOOLTIP, {
          trigger: 'axis',
          axisPointer: { type: 'line', lineStyle: { color: '#94a3b8' } },
          formatter: params => {
            const from = Math.min(95, Math.floor((params[0]?.value?.[0] || 0) / 5) * 5);
            const to = from + 5;
            const count = values.filter(value => value >= from && (to === 100 ? value <= to : value < to)).length;
            return `${from}–${to}<br/>${formatMessage({ id: 'peopleCount' }, { count })}`;
          }
        }),
        xAxis: { type: 'value', min: 0, max: 100, axisLabel: { show: false }, axisTick: { show: false }, splitLine: { show: false }, axisLine: { lineStyle: { color: '#dbeafe' } } },
        yAxis: { type: 'value', show: false, min: 0, max: peak * 1.05 },
        series: [
          {
            type: 'line',
            smooth: true,
            showSymbol: false,
            data: points,
            lineStyle: { color: BLUE, width: 2 },
            areaStyle: { color: 'rgba(37,99,235,0.12)' },
            markLine: { symbol: 'none', silent: true, animation: false, data: marks },
            markArea: max > min ? { silent: true, itemStyle: { color: 'rgba(37,99,235,0.08)' }, data: [[{ xAxis: min }, { xAxis: max }]] } : undefined
          }
        ]
      }}
    />
  );
});

export const BigFiveRadar = createWithRemoteLoader({
  modules: ['components-thirdparty:Echart']
})(({ remoteModules, rows, height = 260 }) => {
  const [Echart] = remoteModules;
  return (
    <Echart
      style={chartStyle(height)}
      option={{
        animationDuration: 280,
        radar: {
          indicator: rows.map(item => ({ name: `${item.label}\n{score|${item.value}}`, max: 100 })),
          center: ['50%', '54%'],
          radius: '62%',
          splitNumber: 4,
          axisNameGap: 10,
          axisName: {
            color: '#64748b',
            fontSize: 12,
            fontWeight: 600,
            lineHeight: 18,
            rich: { score: { color: BLUE, fontSize: 15, fontWeight: 800, lineHeight: 20 } }
          },
          splitLine: { lineStyle: { color: '#e2e8f0' } },
          axisLine: { lineStyle: { color: '#e2e8f0' } },
          splitArea: { areaStyle: { color: ['rgba(248,250,252,0.9)', 'rgba(241,245,249,0.65)'] } }
        },
        series: [
          {
            type: 'radar',
            symbol: 'circle',
            symbolSize: 7,
            lineStyle: { width: 2, color: BLUE },
            itemStyle: { color: BLUE },
            areaStyle: { color: 'rgba(124,58,237,0.22)' },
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
})(({ remoteModules, rows, centerValue, centerLabel, inline, height = 180 }) => {
  const [Echart] = remoteModules;
  const total = rows.reduce((sum, item) => sum + item.value, 0);
  // 全为 0 时 ECharts 会画一个灰色圆环，须先判空
  if (!total) {
    return <ChartEmpty height={height} />;
  }
  return (
    <>
      <div className={style.donut}>
        <Echart
          style={chartStyle(height)}
          option={{
            animationDuration: 280,
            tooltip: Object.assign({}, TOOLTIP, { trigger: 'item', formatter: '{b}：{c}（{d}%）' }),
            series: [
              {
                type: 'pie',
                radius: ['62%', '88%'],
                label: { show: false },
                labelLine: { show: false },
                data: rows.map(item => ({ name: item.name, value: item.value, itemStyle: { color: item.color } }))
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
})(({ remoteModules, steps, height = 260 }) => {
  const [Echart] = remoteModules;
  const max = Math.max(0, ...steps.map(item => item.value));
  if (!max) {
    return <ChartEmpty height={height} />;
  }
  return (
    <Echart
      style={chartStyle(height)}
      option={{
        animationDuration: 280,
        tooltip: Object.assign({}, TOOLTIP, { trigger: 'item', formatter: '{b}：{c}' }),
        series: [
          {
            type: 'funnel',
            left: '4%',
            top: 12,
            bottom: 12,
            width: '92%',
            min: 0,
            max,
            minSize: '16%',
            maxSize: '100%',
            sort: 'none',
            gap: 3,
            label: { show: true, position: 'inside', formatter: '{b}  {c}', fontSize: 12, fontWeight: 600, color: '#fff' },
            labelLine: { show: false },
            data: steps.map((item, index) => ({ name: item.label, value: item.value, itemStyle: { color: FUNNEL_COLORS[index % FUNNEL_COLORS.length], borderWidth: 0 } }))
          }
        ]
      }}
    />
  );
});
