import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Flex, Spin } from 'antd';
import { BarChartOutlined, DownloadOutlined, DownOutlined, ExportOutlined, FileDoneOutlined, FunnelPlotOutlined, RadarChartOutlined, SafetyCertificateOutlined, TeamOutlined, UpOutlined } from '@ant-design/icons';
import { useIntl } from '@kne/react-intl';
import { BOX_COLORS, BOX_PALETTE, BigFiveRadar, ChartEmpty, DonutChart, FunnelChart, HorizontalRateChart, ScoreDistribution, UsageBarChart } from './charts';
import { STAGE_LABEL, pipelineStages } from './constants';
import style from './style.module.scss';

const BIG_FIVE = ['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism'];
const ABILITIES = [
  { key: 'soft', color: BOX_COLORS.purple },
  { key: 'hard', color: BOX_COLORS.green },
  { key: 'oral', color: BOX_COLORS.orange }
];
const CHANNEL_LABEL = { default: 'defaultChannel', share: 'systemShare', unknown: 'unknownChannel' };

const percentOf = (value, total) => (total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0);

const rateColorOf = rate => (rate >= 80 ? BOX_COLORS.green : rate >= 60 ? BOX_COLORS.yellow : BOX_COLORS.red);

const downloadCsv = (name, rows) => {
  // 以 = + - @ 开头的文本会被表格软件当成公式执行，前面补单引号
  const cellOf = value => {
    const text = String(value ?? '');
    return `"${(typeof value === 'string' && /^[=+\-@]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
  };
  const url = URL.createObjectURL(new Blob([`\ufeff${rows.map(row => row.map(cellOf).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}.csv`;
  link.click();
  URL.revokeObjectURL(url);
};

const InsightCard = ({ icon, iconColor = BOX_COLORS.blue, title, hint, extra, wide, children }) => (
  <section className={`${style.panel} ${wide ? style.panelWide : ''}`}>
    <div className={style.insightHead}>
      <div>
        <h3 className={style.panelTitle}>
          <span className={style.insightIcon} style={{ color: iconColor }}>
            {icon}
          </span>
          {title}
        </h3>
        <p className={style.insightHint}>{hint}</p>
      </div>
      {extra}
    </div>
    {children}
  </section>
);

const ScoreRow = ({ stats, color = BOX_COLORS.blue, height = 160 }) => {
  const { formatMessage } = useIntl();
  if (!stats) {
    return <ChartEmpty height={height} />;
  }
  return (
    <div className={style.scoreRow}>
      <div className={style.scoreSummary}>
        <div className={style.scoreNum} style={{ color }}>
          {stats.avg}
        </div>
        <div className={style.muted}>{formatMessage({ id: 'avgScore' })}</div>
        <div className={style.scoreMeta}>
          <span>
            {formatMessage({ id: 'lowestShort' })} {stats.min}
          </span>
          <span>
            {formatMessage({ id: 'highestShort' })} {stats.max}
          </span>
          <span>{formatMessage({ id: 'peopleCount' }, { count: stats.values?.length || 0 })}</span>
        </div>
      </div>
      <div className={style.scoreChart}>
        <ScoreDistribution stats={stats} color={color} height={height} />
      </div>
    </div>
  );
};

const ScoreCard = ({ abilities, extra }) => {
  const { formatMessage } = useIntl();
  const [openKey, setOpenKey] = useState('');
  const active = ABILITIES.find(item => item.key === openKey);
  return (
    <InsightCard wide icon={<BarChartOutlined />} iconColor={BOX_COLORS.blue} title={formatMessage({ id: 'aiScoreTitle' })} hint={formatMessage({ id: 'aiScoreHint' })} extra={extra}>
      <ScoreRow stats={abilities.overall} color={BOX_COLORS.blue} height={160} />
      <div className={style.skillRow}>
        {ABILITIES.map(({ key, color }) => {
          const open = openKey === key;
          return (
            <button key={key} type="button" className={`${style.skillChip} ${open ? style.skillChipOpen : ''}`} aria-expanded={open} disabled={!abilities[key]} onClick={() => setOpenKey(open ? '' : key)}>
              <span className={style.skillChipLabel}>
                <i style={{ background: color }} />
                {formatMessage({ id: `${key}Score` })}
              </span>
              <span className={style.muted}>
                {formatMessage({ id: 'averageShort' })} <strong>{abilities[key]?.avg ?? '-'}</strong> {open ? <UpOutlined /> : <DownOutlined />}
              </span>
            </button>
          );
        })}
      </div>
      {active && abilities[active.key] ? (
        <div className={style.skillPanel}>
          <p className={style.insightHint}>{formatMessage({ id: `${active.key}AbilityHint` })}</p>
          <ScoreRow key={active.key} stats={abilities[active.key]} color={active.color} height={136} />
        </div>
      ) : null}
    </InsightCard>
  );
};

const UsageCard = ({ usage, wide }) => {
  const { formatMessage } = useIntl();
  const { applications = 0, invites = 0, participated = 0, completed = 0, reports = 0 } = usage || {};
  const participateRate = `${percentOf(participated, invites)}%`;
  const completeRate = `${percentOf(completed, participated)}%`;
  const cells = [
    ['usageInvites', invites, `${invites}/${applications}`, BOX_COLORS.blue],
    ['participationRate', participateRate, `${participated}/${invites}`, BOX_COLORS.purple],
    ['completionRate', completeRate, `${completed}/${participated}`, BOX_COLORS.green],
    ['reports', reports, '', BOX_COLORS.yellow]
  ];
  const chartRows = [
    { name: formatMessage({ id: 'usageInvites' }), value: invites, extra: applications ? `${percentOf(invites, applications)}%` : '', color: BOX_COLORS.blue },
    { name: formatMessage({ id: 'participated' }), value: participated, extra: invites ? participateRate : '', color: BOX_COLORS.purple },
    { name: formatMessage({ id: 'weekCompletedTotal' }), value: completed, extra: participated ? completeRate : '', color: BOX_COLORS.green },
    { name: formatMessage({ id: 'reports' }), value: reports, extra: '', color: BOX_COLORS.yellow }
  ];
  return (
    <InsightCard wide={wide} icon={<BarChartOutlined />} iconColor={BOX_COLORS.blue} title={formatMessage({ id: 'aiUsageTitle' })} hint={formatMessage({ id: 'aiUsageHint' })}>
      <div className={style.usageSummary}>
        {cells.map(([label, value, pair, color]) => (
          <div key={label} className={style.usageMetric}>
            <div className={style.muted}>{formatMessage({ id: label })}</div>
            <div className={style.usageValue} style={{ color }}>
              {value}
            </div>
            {pair ? <div className={style.muted}>{pair}</div> : null}
          </div>
        ))}
      </div>
      <UsageBarChart rows={chartRows} />
    </InsightCard>
  );
};

const BigFiveCard = ({ bigFive }) => {
  const { formatMessage } = useIntl();
  return (
    <InsightCard icon={<RadarChartOutlined />} iconColor={BOX_COLORS.purple} title={formatMessage({ id: 'bigFiveTitle' })} hint={formatMessage({ id: 'bigFiveHint' })}>
      {bigFive ? <BigFiveRadar rows={BIG_FIVE.map(key => ({ label: formatMessage({ id: `big5_${key}` }), value: Number(bigFive[key]) || 0 }))} /> : <ChartEmpty height={270} />}
    </InsightCard>
  );
};

const ScreeningCard = ({ screening }) => {
  const { formatMessage } = useIntl();
  const [open, setOpen] = useState(false);
  const { passed = 0, failed = 0, rules = [] } = screening || {};
  const ruleRows = rules.map(item => {
    const cond = item.type === 'experience' ? `≥ ${item.value} ${formatMessage({ id: 'yearUnit' })}` : item.value;
    const label = formatMessage({ id: `criterion_${item.type}` });
    const rate = percentOf(item.passed, item.total);
    return {
      name: label,
      fullName: cond ? `${label}（${cond}）` : label,
      rate,
      detail: `${rate}% · ${item.passed}/${item.total}`,
      color: BOX_COLORS.blue
    };
  });
  return (
    <InsightCard icon={<FileDoneOutlined />} iconColor={BOX_COLORS.green} title={formatMessage({ id: 'screeningResultTitle' })} hint={formatMessage({ id: 'screeningResultHint' })}>
      <DonutChart
        inline
        rows={[
          { key: 'passed', name: formatMessage({ id: 'matched' }), value: passed, color: BOX_COLORS.green },
          { key: 'failed', name: formatMessage({ id: 'notMatched' }), value: failed, color: BOX_COLORS.gray }
        ]}
        centerValue={`${percentOf(passed, passed + failed)}%`}
        centerLabel={formatMessage({ id: 'passRate' })}
      />
      {rules.length ? (
        <>
          <button type="button" className={`${style.skillChip} ${style.ruleToggle} ${open ? style.skillChipOpen : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}>
            <strong>{formatMessage({ id: 'rulesConfigured' })}</strong>
            <span className={style.muted}>
              {formatMessage({ id: 'details' })} {open ? <UpOutlined /> : <DownOutlined />}
            </span>
          </button>
          {open ? (
            <div className={style.ruleChart}>
              <HorizontalRateChart rows={ruleRows} />
            </div>
          ) : null}
        </>
      ) : null}
    </InsightCard>
  );
};

const AntiCheatCard = ({ antiCheat }) => {
  const { formatMessage } = useIntl();
  const checkRows = (antiCheat?.checks || []).map(item => {
    const rate = percentOf(item.passed, item.total);
    return {
      name: formatMessage({ id: `check_${item.key}` }),
      rate,
      detail: `${rate}% · ${item.passed}/${item.total}`,
      color: rateColorOf(rate)
    };
  });
  return (
    <InsightCard icon={<SafetyCertificateOutlined />} iconColor={BOX_COLORS.red} title={formatMessage({ id: 'antiCheatTitle' })} hint={formatMessage({ id: 'antiCheatHint' })}>
      {antiCheat ? (
        <>
          <div className={style.antiStats}>
            <div className={style.antiSuspect}>
              <span>{formatMessage({ id: 'cheatSuspects' })}</span>
              <strong>{antiCheat.suspects}</strong>
            </div>
            <div className={style.antiException}>
              <span>{formatMessage({ id: 'cheatExceptions' })}</span>
              <strong>{antiCheat.exceptions}</strong>
            </div>
          </div>
          <div className={style.antiChart}>
            <HorizontalRateChart rows={checkRows} />
          </div>
        </>
      ) : (
        <ChartEmpty height={200} />
      )}
    </InsightCard>
  );
};

const JobInsights = ({ insights, error, job, baseUrl }) => {
  const navigate = useNavigate();
  const { formatMessage } = useIntl();
  if (!insights) {
    return error ? (
      <div className={style.empty}>{formatMessage({ id: 'empty' })}</div>
    ) : (
      <Flex justify="center" className={style.insightLoading}>
        <Spin />
      </Flex>
    );
  }
  const abilities = insights.abilities || {};
  const usage = insights.usage || {};
  const modelId = job.aiInterview?.questionModelId;
  const showScreening = (job.pipelineConfig?.screening !== false && job.screeningRules?.enabled !== false) || (insights.screening?.passed || 0) + (insights.screening?.failed || 0) > 0;
  const steps = pipelineStages(job.pipelineConfig).map(stage => ({
    label: formatMessage({ id: STAGE_LABEL[stage] }),
    value: insights.conversionFunnel?.[stage] ?? insights.funnel?.[stage] ?? 0,
    current: insights.funnel?.[stage] ?? 0
  }));
  const channels = (insights.channels || []).map((item, index) => ({
    key: item.id || item.type,
    name: CHANNEL_LABEL[item.type] ? formatMessage({ id: CHANNEL_LABEL[item.type] }) : item.name,
    value: item.count,
    color: BOX_PALETTE[index % BOX_PALETTE.length]
  }));

  const exportReport = () => {
    const t = id => formatMessage({ id });
    downloadCsv(`${job.name}-${t('insights')}`, [
      [t('aiScoreTitle'), t('averageShort'), t('lowestShort'), t('highestShort')],
      ...[['avgScore', abilities.overall], ...ABILITIES.map(({ key }) => [`${key}Score`, abilities[key]])].map(([label, stats]) => [t(label), stats?.avg, stats?.min, stats?.max]),
      [],
      [t('aiUsageTitle')],
      [t('usageInvites'), usage.invites],
      [t('participated'), usage.participated],
      [t('weekCompletedTotal'), usage.completed],
      [t('reports'), usage.reports],
      [],
      [t('bigFiveTitle')],
      ...BIG_FIVE.map(key => [t(`big5_${key}`), insights.bigFive?.[key]]),
      ...(showScreening ? [[], [t('screeningResultTitle')], [t('matched'), insights.screening?.passed], [t('notMatched'), insights.screening?.failed]] : []),
      [],
      [t('funnel')],
      ...steps.map(item => [item.label, item.value]),
      [],
      [t('channelDist')],
      ...channels.map(item => [item.name, item.value]),
      [],
      [t('antiCheatTitle')],
      [t('cheatSuspects'), insights.antiCheat?.suspects],
      [t('cheatExceptions'), insights.antiCheat?.exceptions]
    ]);
  };

  return (
    <div className={style.insightGrid}>
      <ScoreCard
        abilities={abilities}
        extra={
          <Flex gap={8} wrap>
            {modelId ? (
              <Button size="small" icon={<ExportOutlined />} onClick={() => navigate(`${baseUrl}/models/${modelId}`)}>
                {formatMessage({ id: 'viewModel' })}
              </Button>
            ) : null}
            <Button size="small" icon={<DownloadOutlined />} onClick={exportReport}>
              {formatMessage({ id: 'exportReport' })}
            </Button>
          </Flex>
        }
      />
      <UsageCard usage={usage} wide={!showScreening} />
      <BigFiveCard bigFive={insights.bigFive} />
      {showScreening ? <ScreeningCard screening={insights.screening} /> : null}
      <InsightCard icon={<FunnelPlotOutlined />} iconColor={BOX_COLORS.orange} title={formatMessage({ id: 'funnel' })} hint={formatMessage({ id: 'funnelHint' })}>
        <FunnelChart steps={steps} />
      </InsightCard>
      <InsightCard icon={<TeamOutlined />} iconColor={BOX_COLORS.pink} title={formatMessage({ id: 'channelDist' })} hint={formatMessage({ id: 'channelDistHint' })}>
        <DonutChart rows={channels} centerValue={channels.reduce((sum, item) => sum + item.value, 0)} centerLabel={formatMessage({ id: 'applyTotal' })} />
      </InsightCard>
      <AntiCheatCard antiCheat={insights.antiCheat} />
    </div>
  );
};

export default JobInsights;
