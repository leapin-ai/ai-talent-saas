import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Flex, Spin } from 'antd';
import { BarChartOutlined, DownloadOutlined, DownOutlined, ExportOutlined, FileDoneOutlined, FunnelPlotOutlined, RadarChartOutlined, SafetyCertificateOutlined, TeamOutlined, UpOutlined } from '@ant-design/icons';
import { useIntl } from '@kne/react-intl';
import { BigFiveRadar, ChartEmpty, DonutChart, FunnelChart, ScoreDistribution } from './charts';
import { STAGE_LABEL, STAGES } from './constants';
import style from './style.module.scss';

const BIG_FIVE = ['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism'];
const ABILITIES = ['soft', 'hard', 'oral'];
const CHANNEL_COLORS = ['#0a66c2', '#8b5cf6', '#0ea5e9', '#f59e0b', '#14b8a6', '#ec4899', '#64748b'];
const CHANNEL_LABEL = { default: 'defaultChannel', share: 'systemShare', unknown: 'unknownChannel' };

const percentOf = (value, total) => (total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0);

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

const InsightCard = ({ icon, title, hint, extra, wide, children }) => (
  <section className={`${style.panel} ${wide ? style.panelWide : ''}`}>
    <div className={style.insightHead}>
      <div>
        <h3 className={style.panelTitle}>
          <span className={style.insightIcon}>{icon}</span>
          {title}
        </h3>
        <p className={style.insightHint}>{hint}</p>
      </div>
      {extra}
    </div>
    {children}
  </section>
);

const ScoreRow = ({ stats }) => {
  const { formatMessage } = useIntl();
  if (!stats) {
    return <ChartEmpty height={96} />;
  }
  return (
    <div className={style.scoreRow}>
      <div>
        <div className={style.scoreNum}>{stats.avg}</div>
        <div className={style.muted}>{formatMessage({ id: 'avgScore' })}</div>
      </div>
      <div className={style.scoreChart}>
        <ScoreDistribution stats={stats} />
      </div>
    </div>
  );
};

const ScoreCard = ({ abilities, extra }) => {
  const { formatMessage } = useIntl();
  const [openKey, setOpenKey] = useState('');
  return (
    <InsightCard wide icon={<BarChartOutlined />} title={formatMessage({ id: 'aiScoreTitle' })} hint={formatMessage({ id: 'aiScoreHint' })} extra={extra}>
      <ScoreRow stats={abilities.overall} />
      <div className={style.skillRow}>
        {ABILITIES.map(key => {
          const open = openKey === key;
          return (
            <button key={key} type="button" className={`${style.skillChip} ${open ? style.skillChipOpen : ''}`} aria-expanded={open} disabled={!abilities[key]} onClick={() => setOpenKey(open ? '' : key)}>
              <span>{formatMessage({ id: `${key}Score` })}</span>
              <span className={style.muted}>
                {formatMessage({ id: 'averageShort' })} <strong>{abilities[key]?.avg ?? '-'}</strong> {open ? <UpOutlined /> : <DownOutlined />}
              </span>
            </button>
          );
        })}
      </div>
      {openKey && abilities[openKey] ? (
        <div className={style.skillPanel}>
          <p className={style.insightHint}>{formatMessage({ id: `${openKey}AbilityHint` })}</p>
          <ScoreRow key={openKey} stats={abilities[openKey]} />
        </div>
      ) : null}
    </InsightCard>
  );
};

const UsageCard = ({ usage }) => {
  const { formatMessage } = useIntl();
  const { applications = 0, invites = 0, participated = 0, completed = 0, reports = 0 } = usage || {};
  const cells = [
    ['usageInvites', invites, `${invites}/${applications}`],
    ['participationRate', `${percentOf(participated, invites)}%`, `${participated}/${invites}`],
    ['completionRate', `${percentOf(completed, participated)}%`, `${completed}/${participated}`],
    ['reports', reports]
  ];
  return (
    <InsightCard icon={<BarChartOutlined />} title={formatMessage({ id: 'aiUsageTitle' })} hint={formatMessage({ id: 'aiUsageHint' })}>
      <div className={style.usageGrid}>
        {cells.map(([label, value, pair]) => (
          <div key={label} className={style.usageCell}>
            <div className={style.muted}>{formatMessage({ id: label })}</div>
            <div className={style.usageValue}>{value}</div>
            {pair ? <div className={style.muted}>{pair}</div> : null}
          </div>
        ))}
      </div>
    </InsightCard>
  );
};

const BigFiveCard = ({ bigFive }) => {
  const { formatMessage } = useIntl();
  return (
    <InsightCard icon={<RadarChartOutlined />} title={formatMessage({ id: 'bigFiveTitle' })} hint={formatMessage({ id: 'bigFiveHint' })}>
      {bigFive ? <BigFiveRadar rows={BIG_FIVE.map(key => ({ label: formatMessage({ id: `big5_${key}` }), value: Number(bigFive[key]) || 0 }))} /> : <ChartEmpty height={260} />}
    </InsightCard>
  );
};

const ScreeningCard = ({ screening }) => {
  const { formatMessage } = useIntl();
  const [open, setOpen] = useState(false);
  const { passed = 0, failed = 0, rules = [] } = screening || {};
  return (
    <InsightCard icon={<FileDoneOutlined />} title={formatMessage({ id: 'screeningResultTitle' })} hint={formatMessage({ id: 'screeningResultHint' })}>
      <DonutChart
        inline
        rows={[
          { key: 'passed', name: formatMessage({ id: 'matched' }), value: passed, color: '#2563eb' },
          { key: 'failed', name: formatMessage({ id: 'notMatched' }), value: failed, color: '#94a3b8' }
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
            <ul className={style.barList}>
              {rules.map(item => (
                <li key={item.type}>
                  <div className={style.barHead}>
                    <span>
                      {formatMessage({ id: `criterion_${item.type}` })} <em>{item.type === 'experience' ? `≥ ${item.value} ${formatMessage({ id: 'yearUnit' })}` : item.value}</em>
                    </span>
                    <span>
                      {formatMessage({ id: 'matched' })} {item.passed}/{item.total}
                    </span>
                  </div>
                  <div className={style.bar}>
                    <i style={{ width: `${percentOf(item.passed, item.total)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </InsightCard>
  );
};

const AntiCheatCard = ({ antiCheat }) => {
  const { formatMessage } = useIntl();
  return (
    <InsightCard icon={<SafetyCertificateOutlined />} title={formatMessage({ id: 'antiCheatTitle' })} hint={formatMessage({ id: 'antiCheatHint' })}>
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
          <ul className={`${style.barList} ${style.antiBars}`}>
            {antiCheat.checks.map(item => (
              <li key={item.key}>
                <div className={style.barHead}>
                  <span>{formatMessage({ id: `check_${item.key}` })}</span>
                  <span>
                    {formatMessage({ id: 'checkPassRate' })} {percentOf(item.passed, item.total)}% · {item.passed}/{item.total}
                  </span>
                </div>
                <div className={style.bar}>
                  <i style={{ width: `${percentOf(item.passed, item.total)}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <ChartEmpty height={180} />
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
  const steps = STAGES.filter(stage => stage !== 'archived' && (job.pipelineConfig?.[stage === 'ai_interview' ? 'aiInterview' : stage] !== false || insights.funnel?.[stage])).map(stage => ({
    label: formatMessage({ id: STAGE_LABEL[stage] }),
    value: insights.funnel?.[stage] ?? 0
  }));
  const channels = (insights.channels || []).map((item, index) => ({
    key: item.id || item.type,
    name: CHANNEL_LABEL[item.type] ? formatMessage({ id: CHANNEL_LABEL[item.type] }) : item.name,
    value: item.count,
    color: CHANNEL_COLORS[index % CHANNEL_COLORS.length]
  }));

  const exportReport = () => {
    const t = id => formatMessage({ id });
    downloadCsv(`${job.name}-${t('insights')}`, [
      [t('aiScoreTitle'), t('averageShort'), t('lowestShort'), t('highestShort')],
      ...[['avgScore', abilities.overall], ...ABILITIES.map(key => [`${key}Score`, abilities[key]])].map(([label, stats]) => [t(label), stats?.avg, stats?.min, stats?.max]),
      [],
      [t('aiUsageTitle')],
      [t('usageInvites'), usage.invites],
      [t('participated'), usage.participated],
      [t('weekCompletedTotal'), usage.completed],
      [t('reports'), usage.reports],
      [],
      [t('bigFiveTitle')],
      ...BIG_FIVE.map(key => [t(`big5_${key}`), insights.bigFive?.[key]]),
      [],
      [t('screeningResultTitle')],
      [t('matched'), insights.screening?.passed],
      [t('notMatched'), insights.screening?.failed],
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
      <UsageCard usage={usage} />
      <BigFiveCard bigFive={insights.bigFive} />
      <ScreeningCard screening={insights.screening} />
      <InsightCard icon={<FunnelPlotOutlined />} title={formatMessage({ id: 'funnel' })} hint={formatMessage({ id: 'funnelHint' })}>
        <FunnelChart steps={steps} />
      </InsightCard>
      <InsightCard icon={<TeamOutlined />} title={formatMessage({ id: 'channelDist' })} hint={formatMessage({ id: 'channelDistHint' })}>
        <DonutChart rows={channels} centerValue={channels.reduce((sum, item) => sum + item.value, 0)} centerLabel={formatMessage({ id: 'applyTotal' })} />
      </InsightCard>
      <AntiCheatCard antiCheat={insights.antiCheat} />
    </div>
  );
};

export default JobInsights;
