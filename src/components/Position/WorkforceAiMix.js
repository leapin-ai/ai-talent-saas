import { useEffect, useMemo, useState } from 'react';
import { Card, Col, Empty, Flex, Row, Spin, Tooltip } from 'antd';
import classnames from 'classnames';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useNavigate } from 'react-router-dom';
import HintMark from '../../commons/HintMark';
import withLocale from './withLocale';
import { formatMixPercent, roundMixPercent } from './aiMixFormat';
import style from './workforceAiMix.module.scss';

// 未评估只计数，不参与占比
const ASSESSED_KEYS = ['automated', 'augmented', 'humanLed'];
const sumAssessed = mix => ASSESSED_KEYS.reduce((sum, key) => sum + (mix?.[key] || 0), 0);
// 标准色板：主色 #4F46E5、辅色 #22d3ee、warning #f59e0b
const MIX_COLORS = {
  automated: '#4F46E5',
  augmented: '#22d3ee',
  humanLed: '#f59e0b',
  unassessed: 'rgba(79, 70, 229, 0.1)'
};
// 与总览一致：按 readiness 评估完成，不按职位 status=published
const DEFAULT_ASSESSMENT_STATUS = ['completed'];

const toPercent = (count, total) => (total ? roundMixPercent((count / total) * 100) : 0);

const MixLegend = ({ formatMessage }) => (
  <Flex wrap gap={12} className={style.legend}>
    {ASSESSED_KEYS.map(key => (
      <span key={key} className={style['legend-item']}>
        <i style={{ background: MIX_COLORS[key] }} />
        {formatMessage({ id: `position.aiMix.${key}` })}
      </span>
    ))}
  </Flex>
);

// 段太窄放不下百分比文字时不显示
const DONUT_LABEL_MIN_PERCENT = 5;
// 标签落在环宽中线：外径 84px、环宽 28px
const DONUT_LABEL_RADIUS = 70;

const Donut = ({ mix, total, formatMessage }) => {
  const assessed = sumAssessed(mix);
  let start = 0;
  const segments = ASSESSED_KEYS.map(key => {
    const percent = assessed ? (mix[key] / assessed) * 100 : 0;
    const segment = { key, start, end: start + percent, percent };
    start += percent;
    return segment;
  });
  const stops = segments.map(({ key, start, end }) => `${MIX_COLORS[key]} ${start}% ${end}%`);
  return (
    <div className={style.donut} style={{ background: assessed ? `conic-gradient(${stops.join(', ')})` : MIX_COLORS.unassessed }}>
      {segments
        .filter(({ percent }) => percent >= DONUT_LABEL_MIN_PERCENT)
        .map(({ key, start, end, percent }) => {
          const angle = (((start + end) / 2) * 3.6 * Math.PI) / 180;
          return (
            <span
              key={key}
              className={style['donut-percent']}
              style={{
                left: `calc(50% + ${Math.sin(angle) * DONUT_LABEL_RADIUS}px)`,
                top: `calc(50% - ${Math.cos(angle) * DONUT_LABEL_RADIUS}px)`
              }}
            >
              {formatMixPercent(toPercent(mix[key], assessed))}%
            </span>
          );
        })}
      <div className={style['donut-hole']}>
        <span className={style['donut-value']}>{total}</span>
        <span className={style['donut-label']}>{formatMessage({ id: 'position.aiMix.tasksUnit' })}</span>
      </div>
    </div>
  );
};

const StackedBar = ({ role, formatMessage }) => (
  <div className={style['stack-bar']}>
    {ASSESSED_KEYS.map(key => {
      const percent = toPercent(role[key], sumAssessed(role));
      if (!percent) {
        return null;
      }
      return (
        <Tooltip key={key} title={`${formatMessage({ id: `position.aiMix.${key}` })} ${role[key]}（${formatMixPercent(percent)}%）`}>
          <span className={style['stack-seg']} style={{ width: `${percent}%`, background: MIX_COLORS[key] }}>
            {percent >= 12 ? `${formatMixPercent(percent)}%` : ''}
          </span>
        </Tooltip>
      );
    })}
  </div>
);

const TopStrip = ({ mix, taskCount, capacityPercent, roleCount, formatMessage }) => (
  <Row gutter={[12, 12]} align="stretch" className={style['top-strip']}>
    <Col xs={24} lg={16} className={style['panel-col']}>
      <div className={style.stats}>
        <div className={style.stat}>
          <div className={style['stat-value']}>{taskCount}</div>
          <div className={style['stat-label']}>
            {formatMessage({ id: 'position.aiMix.tasks' })}
            {mix.unassessed > 0 && <span className={style['stat-hint']}>{formatMessage({ id: 'position.aiMix.unassessedHint' }, { count: mix.unassessed })}</span>}
          </div>
        </div>
        {['automated', 'augmented', 'humanLed'].map(key => (
          <div className={style.stat} key={key}>
            <div className={style['stat-value']}>{formatMixPercent(toPercent(mix[key], sumAssessed(mix)))}%</div>
            <div className={style['stat-label']}>
              <i className={style['stat-dot']} style={{ background: MIX_COLORS[key] }} />
              {formatMessage({ id: `position.aiMix.${key}` })}
            </div>
          </div>
        ))}
      </div>
    </Col>
    <Col xs={24} lg={8} className={style['panel-col']}>
      <div className={style.capacity}>
        <div className={style['capacity-label']}>{formatMessage({ id: 'position.aiMix.capacity' })}</div>
        <div className={style['capacity-value']}>{capacityPercent == null ? '-' : formatMessage({ id: 'position.aiMix.capacityValue' }, { percent: capacityPercent })}</div>
        <div className={style['capacity-hint']}>{formatMessage({ id: 'position.aiMix.capacityHint' }, { count: roleCount || 0 })}</div>
      </div>
    </Col>
  </Row>
);

/** 纵览页顶部：任务数 + 构成占比 + 释放产能 */
export const WorkforceAiMixTopStrip = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset']
})(
  withLocale(({ remoteModules, apis }) => {
    const [usePreset] = remoteModules;
    const { ajax } = usePreset();
    const { formatMessage } = useIntl();
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
      if (!apis?.workforceAiMix) {
        return;
      }
      let cancelled = false;
      setLoading(true);
      ajax(
        Object.assign({}, apis.workforceAiMix, {
          params: {
            tenantOrgIds: '',
            assessmentStatus: DEFAULT_ASSESSMENT_STATUS.join(',')
          }
        })
      )
        .then(({ data: resData }) => {
          if (!cancelled && resData?.code === 0) {
            setData(resData.data || null);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) {
            setLoading(false);
          }
        });
      return () => {
        cancelled = true;
      };
    }, [ajax, apis?.workforceAiMix]);

    if (!apis?.workforceAiMix) {
      return null;
    }

    const mix = data?.mix || { automated: 0, augmented: 0, humanLed: 0, unassessed: 0 };
    return (
      <Spin spinning={loading} className={style.root}>
        <TopStrip mix={mix} taskCount={data?.taskCount || 0} capacityPercent={data?.capacity?.percent} roleCount={data?.capacity?.roleCount || 0} formatMessage={formatMessage} />
      </Spin>
    );
  })
);

const WorkforceAiMix = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:Common@SuperSelectTreeField']
})(
  withLocale(({ remoteModules, apis, baseUrl = '', showTopStrip = false, sharedData = null, readinessPublished = '' }) => {
    const [usePreset, SuperSelectTreeField] = remoteModules;
    const { ajax } = usePreset();
    const { formatMessage } = useIntl();
    const navigate = useNavigate();
    const [orgValue, setOrgValue] = useState([]);
    const [data, setData] = useState(sharedData);
    const [loading, setLoading] = useState(false);
    const orgIds = useMemo(() => orgValue.map(item => item.id), [orgValue]);
    const orgIdsKey = orgIds.join(',');
    const useShared = !orgIdsKey && sharedData != null;
    const positionDetailPath = id => `${String(baseUrl).replace(/\/$/, '')}/strategy/position/${id}`;

    useEffect(() => {
      // 总览页已拉过同参结果时复用，避免再打一遍 workforce-ai-mix
      if (useShared) {
        setData(sharedData);
        setLoading(false);
        return;
      }
      if (!apis?.workforceAiMix) {
        return;
      }
      let cancelled = false;
      setLoading(true);
      ajax(
        Object.assign({}, apis.workforceAiMix, {
          params: {
            tenantOrgIds: orgIdsKey,
            assessmentStatus: DEFAULT_ASSESSMENT_STATUS.join(','),
            ...(readinessPublished ? { readinessPublished } : {})
          }
        })
      )
        .then(({ data: resData }) => {
          if (!cancelled && resData?.code === 0) {
            setData(resData.data || null);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) {
            setLoading(false);
          }
        });
      return () => {
        cancelled = true;
      };
    }, [ajax, apis?.workforceAiMix, orgIdsKey, readinessPublished, sharedData, useShared]);

    // 按岗位列表只展示已评估；未评估仍计入整体 mix.unassessed，不出现在右侧行
    const roles = useMemo(() => (data?.roles || []).filter(item => item.total > 0 && sumAssessed(item) > 0).sort((a, b) => (b.aiEfficiencyGain || 0) - (a.aiEfficiencyGain || 0) || b.total - a.total), [data]);
    const maxGain = useMemo(() => roles.reduce((max, role) => Math.max(max, role.aiEfficiencyGain || 0), 0), [roles]);

    if (!apis?.workforceAiMix) {
      return null;
    }

    const mix = data?.mix || { automated: 0, augmented: 0, humanLed: 0, unassessed: 0 };
    const taskCount = data?.taskCount || 0;
    const capacityPercent = data?.capacity?.percent;
    const empty = <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={formatMessage({ id: 'position.aiMix.empty' })} />;

    return (
      <Card className={style.root}>
        <Spin spinning={loading}>
          {showTopStrip ? <TopStrip mix={mix} taskCount={taskCount} capacityPercent={capacityPercent} roleCount={data?.capacity?.roleCount || 0} formatMessage={formatMessage} /> : null}
          <Flex justify="space-between" align="center" wrap gap={12} className={style.header}>
            <div className={style.title}>{formatMessage({ id: 'position.roleAiMixTitle' })}</div>
            <Flex gap={8} wrap className={style.filters}>
              <SuperSelectTreeField
                className={style['filter-org']}
                api={apis.orgList}
                valueKey="id"
                labelKey="name"
                value={orgValue}
                onChange={next => setOrgValue(next || [])}
                allowClear
                placeholder={formatMessage({ id: 'position.aiMix.orgPlaceholder' })}
              />
            </Flex>
          </Flex>
          <Row gutter={[12, 12]} align="stretch">
            <Col xs={24} lg={7} className={style['panel-col']}>
              <div className={style.panel}>
                <div className={style['panel-title']}>
                  {formatMessage({ id: 'position.aiMix.overall' })}
                  <HintMark title={formatMessage({ id: 'position.aiMix.overallTip' })} />
                </div>
                {taskCount ? (
                  <Flex vertical align="center" gap={16} className={style['donut-wrap']}>
                    <Donut mix={mix} total={taskCount} formatMessage={formatMessage} />
                    <MixLegend formatMessage={formatMessage} />
                  </Flex>
                ) : (
                  empty
                )}
              </div>
            </Col>
            <Col xs={24} lg={17} className={style['panel-col']}>
              <div className={classnames(style.panel, style['role-panel'])}>
                <div className={style['role-panel-head']}>
                  <div className={style['panel-title']}>
                    {formatMessage({ id: 'position.aiMix.byRole' })}
                    <HintMark title={formatMessage({ id: 'position.aiMix.byRoleTip' })} />
                  </div>
                  <Flex wrap gap={12} align="center">
                    <MixLegend formatMessage={formatMessage} />
                    <span className={classnames(style['legend-item'], style['legend-capacity'])}>
                      <i className={style['legend-capacity-swatch']} />
                      {formatMessage({ id: 'position.aiMix.capacityByRole' })}
                    </span>
                  </Flex>
                </div>
                {roles.length ? (
                  <div className={style['role-list']}>
                    <div className={classnames(style['role-row'], style['role-row-head'])}>
                      <span>{formatMessage({ id: 'position.aiMix.colRole' })}</span>
                      <span>{formatMessage({ id: 'position.aiMix.colMix' })}</span>
                      <span className={style['role-head-capacity']}>{formatMessage({ id: 'position.aiMix.colCapacity' })}</span>
                    </div>
                    {roles.map(role => {
                      const hasGain = role.aiEfficiencyGain != null;
                      return (
                        <div className={style['role-row']} key={role.id}>
                          <button type="button" className={style['role-name']} title={role.name} onClick={() => navigate(positionDetailPath(role.id))}>
                            {role.name}
                          </button>
                          <StackedBar role={role} formatMessage={formatMessage} />
                          <span className={style['capacity-cell']}>
                            <span className={style['capacity-track']}>{hasGain ? <span className={style['capacity-bar']} style={{ width: `${maxGain ? (role.aiEfficiencyGain / maxGain) * 100 : 0}%` }} /> : null}</span>
                            <span className={classnames(style['role-total'], hasGain && style['role-total-value'])}>
                              {hasGain ? <span className={style['role-total-label']}>{formatMessage({ id: 'position.aiMix.capacityByRole' })}</span> : null}
                              {hasGain ? `${role.aiEfficiencyGain}%` : '—'}
                            </span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  empty
                )}
              </div>
            </Col>
          </Row>
        </Spin>
      </Card>
    );
  })
);

export default WorkforceAiMix;
