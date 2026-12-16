import { useMemo } from 'react';
import { Button, Empty, Flex } from 'antd';
import Tooltip from '../../../../commons/ResponsiveTooltip';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useNavigate, useParams } from 'react-router-dom';
import Fetch from '@kne/react-fetch';
import { Card, BOX_THEME } from '@kne/system-layout';
import { useIsMobile } from '@kne/responsive-utils';
import withLocale from '../../withLocale';
import style from './style.module.scss';
import iconSpark from './assets/icon-spark.svg';
import iconClipboard from './assets/icon-clipboard.svg';
import iconPlan from './assets/icon-plan.svg';

const DEFAULT_PRIMARY = '#4183F0';

const resolveSkillStatus = skill => {
  if (skill?.status) {
    return statusToneClass[skill.status] ? skill.status : 'unknown';
  }
  const current = Number(skill?.current) || 0;
  const required = Number(skill?.required) || 0;
  if (current > required) {
    return 'above';
  }
  if (current === required) {
    return 'onTarget';
  }
  if (required - current >= 2) {
    return 'critical';
  }
  return 'gap';
};

const statusToneClass = {
  critical: 'status-critical',
  gap: 'status-gap',
  onTarget: 'status-on-target',
  above: 'status-above',
  unknown: 'status-unknown'
};

const statusDotClass = {
  critical: 'dot-critical',
  gap: 'dot-gap',
  onTarget: 'dot-on-target',
  above: 'dot-above',
  unknown: 'dot-unknown'
};

const ReadinessRing = ({ value, name, formatMessage }) => {
  const pct = Math.min(100, Math.max(0, Number(value) || 0));
  const hasValue = value != null && value !== '' && Number.isFinite(Number(value));
  const size = 160;
  const stroke = 10;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - pct / 100);
  const readinessLabel = formatMessage({ id: 'position.talentSkillReadinessCaption' });

  return (
    <div className={style.ring} aria-label={formatMessage({ id: 'position.talentSkillReadinessAria' }, { percent: pct })}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle className={style['ring-track']} cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} fill="none" />
        <circle
          className={style['ring-progress']}
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={stroke}
          fill="none"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className={style['ring-label']}>
        <Tooltip
          placement="top"
          styles={{ root: { maxWidth: 440 } }}
          title={<div style={{ textAlign: 'justify' }}>{hasValue ? formatMessage({ id: 'position.talentSkillReadinessValueTip' }, { name, value: pct }) : formatMessage({ id: 'position.talentSkillReadinessValueTipEmpty' })}</div>}
        >
          <div className={`${style['ring-value']} ${style['halo-value-tip']}`}>{formatMessage({ id: 'position.talentSkillReadinessPercent' }, { percent: pct })}</div>
        </Tooltip>
        <div className={style['ring-caption']}>
          <Tooltip placement="bottom" styles={{ root: { maxWidth: 440 } }} title={<div style={{ whiteSpace: 'pre-line', textAlign: 'justify' }}>{formatMessage({ id: 'position.talentSkillReadinessTip' })}</div>}>
            <span className={style['halo-label-tip']}>{readinessLabel}</span>
          </Tooltip>
        </div>
      </div>
    </div>
  );
};

const SkillProgress = ({ current, required }) => {
  const max = Math.max(5, Number(required) || 5, Number(current) || 0);
  const currentPct = Math.min(100, ((Number(current) || 0) / max) * 100);
  const requiredPct = Math.min(100, ((Number(required) || 0) / max) * 100);
  const gap = Number(required) > Number(current);
  const gapLeft = Math.min(currentPct, requiredPct);
  const gapWidth = Math.max(0, requiredPct - currentPct);

  return (
    <div className={style['skill-bar']}>
      <div className={style['skill-bar-track']}>
        <div className={style['skill-bar-fill']} style={{ width: `${currentPct}%` }} />
        {gap && <div className={style['skill-bar-gap']} style={{ left: `${gapLeft}%`, width: `${gapWidth}%` }} />}
        <div className={style['skill-bar-mark']} style={{ left: `${requiredPct}%` }} />
      </div>
    </div>
  );
};

const HaloMetrics = ({ metrics, formatMessage, activeMetric, onMetricClick }) => {
  const criticalGaps = metrics?.criticalGaps ?? 0;
  const atOrAbove = metrics?.atOrAbove ?? 0;
  const monthsToClose = metrics?.monthsToClose;

  const renderMetric = (key, children) =>
    onMetricClick ? (
      <button type="button" className={`${style['halo-metric']} ${style['halo-metric-clickable']}`} aria-pressed={activeMetric === key} onClick={() => onMetricClick(key)}>
        {children}
      </button>
    ) : (
      <div className={style['halo-metric']}>{children}</div>
    );

  return (
    <Flex className={style['halo-metrics']} align="stretch" gap={0}>
      {renderMetric(
        'belowTarget',
        <>
          <div className={`${style['halo-metric-value']} ${style['halo-metric-critical']}`}>{criticalGaps}</div>
          <div className={style['halo-metric-label']}>{formatMessage({ id: 'position.talentSkillCriticalGaps' })}</div>
        </>
      )}
      <div className={style['halo-divider']} />
      {renderMetric(
        'atOrAbove',
        <>
          <div className={`${style['halo-metric-value']} ${style['halo-metric-ok']}`}>{atOrAbove}</div>
          <div className={style['halo-metric-label']}>{formatMessage({ id: 'position.talentSkillAtOrAbove' })}</div>
        </>
      )}
      <div className={style['halo-divider']} />
      <div className={style['halo-metric']}>
        <div className={`${style['halo-metric-value']} ${style['halo-metric-close']}`}>
          <Tooltip
            placement="top"
            styles={{ root: { maxWidth: 440 } }}
            title={
              <div style={{ textAlign: 'justify' }}>{monthsToClose == null ? formatMessage({ id: 'position.talentSkillToCloseValueTipEmpty' }) : formatMessage({ id: 'position.talentSkillToCloseValueTip' }, { months: monthsToClose })}</div>
            }
          >
            <span className={style['halo-value-tip']}>{monthsToClose == null ? formatMessage({ id: 'position.talentSkillEmptyValue' }) : formatMessage({ id: 'position.talentSkillMonthsValue' }, { months: monthsToClose })}</span>
          </Tooltip>
        </div>
        <div className={style['halo-metric-label']}>
          <Tooltip placement="bottom" styles={{ root: { maxWidth: 440 } }} title={<div style={{ whiteSpace: 'pre-line', textAlign: 'justify' }}>{formatMessage({ id: 'position.talentSkillToCloseTip' })}</div>}>
            <span className={style['halo-label-tip']}>{formatMessage({ id: 'position.talentSkillToClose' })}</span>
          </Tooltip>
        </div>
      </div>
    </Flex>
  );
};

const SkillsTable = ({ skills, firstName, formatMessage, cardColor, isMobile }) => {
  const statusLabel = status => {
    const map = {
      critical: 'position.talentSkillStatusCritical',
      gap: 'position.talentSkillStatusGap',
      onTarget: 'position.talentSkillStatusOnTarget',
      above: 'position.talentSkillStatusAbove',
      unknown: 'position.talentSkillStatusUnknown'
    };
    return formatMessage({ id: map[status] || map.gap });
  };

  return (
    <Card
      className={style['skills-card']}
      theme={BOX_THEME.inset}
      color={cardColor}
      hover={false}
      title={
        <span className={style['section-title']}>
          <span className={`${style['section-icon']} ${style['section-icon-clipboard']}`}>
            <img src={iconClipboard} alt="" />
          </span>
          {formatMessage({ id: 'position.talentSkillBySkillTitle' })}
        </span>
      }
      extra={
        <div className={style.legend}>
          <span className={style['legend-item']}>
            <span className={style['legend-fill']} />
            {firstName}
          </span>
          <span className={style['legend-item']}>
            <span className={style['legend-mark']} />
            {formatMessage({ id: 'position.talentSkillLegendRequired' })}
          </span>
          <span className={style['legend-item']}>
            <span className={style['legend-gap']} />
            {formatMessage({ id: 'position.talentSkillLegendGap' })}
          </span>
        </div>
      }
    >
      {skills.length === 0 ? (
        <Empty description={formatMessage({ id: 'position.talentSkillNoSkills' })} />
      ) : (
        <div className={style['skills-table']}>
          {!isMobile ? (
            <div className={`${style['skills-row']} ${style['skills-head']}`}>
              <div>{formatMessage({ id: 'position.talentSkillColSkill' })}</div>
              <div>{formatMessage({ id: 'position.talentSkillColProgress' })}</div>
              <div>{formatMessage({ id: 'position.talentSkillColStatus' })}</div>
              <div className={style['skills-col-end']}>{formatMessage({ id: 'position.talentSkillColEvidence' })}</div>
            </div>
          ) : null}
          {skills.map((skill, index) => {
            const status = resolveSkillStatus(skill);
            return (
              <div key={skill.id || `${skill.name}-${index}`} className={style['skills-row']}>
                <div className={style['skill-name']}>
                  <span className={`${style['skill-dot']} ${style[statusDotClass[status] || 'dot-gap']}`} />
                  <span>{skill.name}</span>
                </div>
                <div className={style['skill-progress-cell']}>
                  <SkillProgress current={skill.current} required={skill.required} />
                  <span className={style['skill-score']}>{formatMessage({ id: 'position.talentSkillScore' }, { current: skill.current ?? 0, required: skill.required ?? 0 })}</span>
                </div>
                <div>
                  <span className={`${style['status-pill']} ${style[statusToneClass[status] || 'status-gap']}`}>{statusLabel(status)}</span>
                </div>
                <div className={style['skill-evidence']}>
                  <span>
                    {(() => {
                      const evidence = skill.evidence;
                      if (!evidence) {
                        return formatMessage({ id: 'position.talentSkillEmptyValue' });
                      }
                      if (typeof evidence === 'string') {
                        return evidence.trim() || formatMessage({ id: 'position.talentSkillEmptyValue' });
                      }
                      if (Array.isArray(evidence)) {
                        const text = evidence
                          .map(item => (typeof item === 'string' ? item : item?.summary || item?.title || ''))
                          .map(item => String(item || '').trim())
                          .filter(Boolean)
                          .join('；');
                        return text || formatMessage({ id: 'position.talentSkillEmptyValue' });
                      }
                      if (typeof evidence === 'object') {
                        return evidence.summary || evidence.title || formatMessage({ id: 'position.talentSkillEmptyValue' });
                      }
                      return formatMessage({ id: 'position.talentSkillEmptyValue' });
                    })()}
                  </span>
                  <span className={`${style['evidence-dot']} ${style[statusDotClass[status] || 'dot-gap']}`} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
};

const DevelopmentPlan = ({ plan, formatMessage, cardColor }) => {
  const horizons = Array.isArray(plan?.horizons) ? plan.horizons : [];
  if (!plan || horizons.length === 0) {
    return null;
  }

  return (
    <Card
      className={style['plan-card']}
      theme={BOX_THEME.inset}
      color={cardColor}
      hover={false}
      title={
        <span className={style['section-title']}>
          <span className={`${style['section-icon']} ${style['section-icon-plan']}`}>
            <img src={iconPlan} alt="" />
          </span>
          {formatMessage({ id: 'position.talentSkillPlanTitle' })}
          <span className={style['plan-subtitle']}>{plan.subtitle || formatMessage({ id: 'position.talentSkillPlanSubtitle' })}</span>
        </span>
      }
    >
      <div className={style['plan-grid']}>
        {horizons.map((horizon, index) => {
          const tone = horizon.tone || (index === 0 ? 'primary' : index === 1 ? 'cyan' : 'rose');
          return (
            <div key={horizon.key || horizon.label || index} className={`${style['plan-horizon']} ${style[`tone-${tone}`]}`}>
              <div className={style['horizon-top']}>
                <div className={style['horizon-label']}>{horizon.label || formatMessage({ id: 'position.talentSkillHorizon' }, { n: index + 1 })}</div>
                <div className={style['horizon-period']}>{horizon.period}</div>
              </div>
              <div className={style['horizon-title']}>{horizon.title}</div>
              <div className={style['horizon-items']}>
                {(horizon.items || []).map((item, itemIndex) => (
                  <div key={`${item.tag}-${item.title}-${itemIndex}`} className={style['horizon-item']}>
                    {item.tag ? <div className={style['item-tag']}>{item.tag}</div> : null}
                    <div className={style['item-body']}>
                      <div className={style['item-title']}>{item.title}</div>
                      {item.meta ? <div className={style['item-meta']}>{item.meta}</div> : null}
                    </div>
                  </div>
                ))}
              </div>
              {horizon.target ? (
                <div className={style['horizon-target']}>
                  <span className={style['horizon-target-label']}>{formatMessage({ id: 'position.talentSkillPlanTargets' })}</span>
                  <strong className={style['horizon-target-text']}>{horizon.target}</strong>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </Card>
  );
};

const SEG_LEVELS = [1, 2, 3, 4];

const toSegLevel = value => {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    return 0;
  }
  return Math.min(4, Math.max(0, Math.round(n)));
};

const gapBandOf = (current, required) => {
  const cur = Number(current) || 0;
  const req = Number(required) || 0;
  if (cur <= 0) {
    return 'not_yet';
  }
  if (req - cur >= 2) {
    return 'emerging';
  }
  if (req > cur) {
    return 'developing';
  }
  return 'ready';
};

/** 能力现状卡内「最大技能缺口」——对齐草稿 ep-halo-gaps，间距与分段条重新收紧 */
const HaloMaxGaps = ({ gaps, formatMessage }) => {
  const list = (Array.isArray(gaps) ? gaps : []).filter(item => item && (item.title || item.name)).slice(0, 3);
  if (!list.length) {
    return null;
  }
  return (
    <div className={style['halo-gaps']}>
      <h3 className={style['halo-gaps-title']}>{formatMessage({ id: 'position.talentSkillMaxGaps' })}</h3>
      <ul className={style['halo-gaps-list']}>
        {list.map((gap, index) => {
          const title = gap.title || gap.name || '';
          const current = toSegLevel(gap.current);
          const target = Math.max(current, toSegLevel(gap.required) || 4);
          const band = gapBandOf(gap.current, gap.required);
          return (
            <li key={`${gap.rank}-${title}-${index}`} className={`${style['halo-gap-item']} ${style[`band-${band}`] || ''}`}>
              <div className={style['halo-gap-top']}>
                <span className={style['halo-gap-name']} title={title}>
                  {title}
                </span>
                <span className={style['halo-gap-band']}>{formatMessage({ id: `position.talentSkillGapBand.${band}` })}</span>
              </div>
              <div className={style['halo-gap-segs']} aria-label={`${current} / ${target}`}>
                {SEG_LEVELS.map(level => {
                  const on = level <= current;
                  const isTarget = level === target;
                  return <span key={level} className={`${style['halo-gap-seg']} ${on ? style['is-on'] : ''} ${isTarget ? style['is-target'] : ''}`} />;
                })}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

const CapabilityStatusCard = withLocale(({ name, readiness, summary, metrics, themeColor, extra = null, activeMetric = null, onMetricClick, priorityGaps = null }) => {
  const { formatMessage } = useIntl();
  const displayName = name || formatMessage({ id: 'position.talentSkillEmptyValue' });
  const firstName = String(displayName).split(/\s+/).filter(Boolean)[0] || displayName;
  const cardColor = themeColor || DEFAULT_PRIMARY;

  return (
    <Card className={style['halo-card']} theme={BOX_THEME.halo} color={cardColor} hover={false}>
      <div className={style['halo-body']}>
        <div className={style['halo-main']}>
          <ReadinessRing value={readiness} name={displayName} formatMessage={formatMessage} />
          <div className={style['halo-copy']}>
            <div className={style['halo-title-row']}>
              <div className={style['halo-title']}>
                <span className={style['halo-title-icon']}>
                  <img src={iconSpark} alt="" />
                </span>
                {formatMessage({ id: 'position.talentSkillWhereStands' }, { name: firstName })}
              </div>
              {extra}
            </div>
            <div className={style['halo-summary']}>{summary || formatMessage({ id: 'position.talentSkillNoSummary' })}</div>
          </div>
        </div>
        <HaloMaxGaps gaps={priorityGaps} formatMessage={formatMessage} />
        <HaloMetrics metrics={metrics} formatMessage={formatMessage} activeMetric={activeMetric} onMetricClick={onMetricClick} />
      </div>
    </Card>
  );
});

const TalentSkillAnalysisContent = ({ data, formatMessage, isMobile, themeColor }) => {
  const employee = data?.employee || {};
  const analysis = data?.analysis;
  const displayName = employee.name || employee.nameEn || formatMessage({ id: 'position.talentSkillEmptyValue' });
  const skills = Array.isArray(analysis?.skills) ? analysis.skills : [];
  const priorityGaps = Array.isArray(analysis?.priorityGaps) ? analysis.priorityGaps : [];
  const developmentPlan = analysis?.developmentPlan || null;
  const firstName = String(displayName).split(/\s+/)[0] || displayName;
  const cardColor = themeColor || DEFAULT_PRIMARY;

  if (!analysis) {
    return (
      <div className={style.root}>
        <Card theme={BOX_THEME.ribbon} color={cardColor} hover={false}>
          <Empty description={formatMessage({ id: 'position.talentSkillEmptyDesc' })} />
        </Card>
      </div>
    );
  }

  return (
    <div className={style.root}>
      <div className={style.top}>
        <CapabilityStatusCard
          name={displayName}
          readiness={analysis.readiness}
          summary={analysis.summary}
          metrics={analysis.metrics}
          themeColor={cardColor}
          priorityGaps={priorityGaps}
        />
      </div>

      <div className={style['full-width']}>
        <SkillsTable skills={skills} firstName={firstName} formatMessage={formatMessage} cardColor={cardColor} isMobile={isMobile} />
      </div>

      <div className={style['full-width']}>
        <DevelopmentPlan plan={developmentPlan} formatMessage={formatMessage} cardColor={cardColor} />
      </div>
    </div>
  );
};

const TalentSkillAnalysis = createWithRemoteLoader({
  modules: ['components-core:Global@useGlobalValue', 'components-core:Image.Avatar']
})(
  withLocale(({ remoteModules, baseUrl = '', apis, children }) => {
    const [useGlobalValue, Avatar] = remoteModules;
    const themeToken = useGlobalValue('themeToken') || {};
    const themeColor = themeToken.colorPrimary || DEFAULT_PRIMARY;
    const { formatMessage } = useIntl();
    const navigate = useNavigate();
    const { id: positionId, employeeId } = useParams();
    const isMobile = useIsMobile();

    const fetchApi = useMemo(() => {
      if (!apis?.skillAnalysisDetail || !positionId || !employeeId) {
        return null;
      }
      return Object.assign({}, apis.skillAnalysisDetail, {
        params: {
          positionId: String(positionId),
          employeeId: String(employeeId)
        }
      });
    }, [apis, positionId, employeeId]);

    if (!fetchApi) {
      return <div className={style.root}>{formatMessage({ id: 'position.talentSkillEmptyDesc' })}</div>;
    }

    return (
      <Fetch
        {...fetchApi}
        render={({ data }) => {
          const displayName = data?.employee?.name || data?.employee?.nameEn || formatMessage({ id: 'position.talentSkillPageTitle' });
          const title = (
            <Flex align="center" gap={10} className={style['page-title']}>
              <Avatar size={28} id={data?.employee?.avatar} gender={data?.employee?.gender || 'M'} />
              <span>{displayName}</span>
            </Flex>
          );
          const targetEmployeeId = data?.employee?.id || employeeId;
          const extra = targetEmployeeId ? (
            <Button type="primary" onClick={() => navigate(`${baseUrl}/strategy/employee/${targetEmployeeId}`)}>
              {formatMessage({ id: 'position.talentSkillViewEmployee' })}
            </Button>
          ) : null;
          const content = <TalentSkillAnalysisContent data={data} formatMessage={formatMessage} isMobile={isMobile} themeColor={themeColor} />;

          if (typeof children === 'function') {
            return children({
              title,
              extra,
              children: content
            });
          }
          return content;
        }}
      />
    );
  })
);

export default TalentSkillAnalysis;

export { CapabilityStatusCard };
