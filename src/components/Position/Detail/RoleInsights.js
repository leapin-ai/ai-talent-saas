import { useEffect, useMemo, useState } from 'react';
import Tooltip from '../../../commons/ResponsiveTooltip';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import withLocale from '../withLocale';
import RoleInsightsContent from './RoleInsightsContent';
import { outlookToVerdict, skillsFromPositionTasks } from './roleInsightsModel';
import style from './RoleInsights.module.scss';

const RoleInsights = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset']
})(
  withLocale(({ remoteModules, apis, position, onOpenTalent }) => {
    const [usePreset] = remoteModules;
    const { ajax } = usePreset();
    const { formatMessage } = useIntl();
    const [tasks, setTasks] = useState(null);
    const [talentMetrics, setTalentMetrics] = useState(null);

    useEffect(() => {
      let cancelled = false;
      const load = async () => {
        if (!apis?.tasks || !position?.id) {
          setTasks([]);
          return;
        }
        try {
          const { data: resData } = await ajax(Object.assign({}, apis.tasks, { params: { positionId: position.id } }));
          if (!cancelled) {
            setTasks(resData?.code === 0 ? resData.data?.pageData || [] : []);
          }
        } catch (e) {
          if (!cancelled) {
            setTasks([]);
          }
        }
      };
      load();
      return () => {
        cancelled = true;
      };
    }, [ajax, apis?.tasks, position?.id]);

    useEffect(() => {
      let cancelled = false;
      const load = async () => {
        if (!apis?.employeeList || !position?.id) {
          return;
        }
        try {
          const { data: resData } = await ajax(
            Object.assign({}, apis.employeeList, {
              params: {
                positionId: String(position.id),
                currentPage: 1,
                perPage: 1,
                filter: { withTalentAnalysis: true }
              }
            })
          );
          if (!cancelled && resData?.code === 0) {
            setTalentMetrics(resData.data?.talentMetrics || null);
          }
        } catch (e) {
          if (!cancelled) {
            setTalentMetrics(null);
          }
        }
      };
      load();
      return () => {
        cancelled = true;
      };
    }, [ajax, apis?.employeeList, position?.id]);

    const skills = useMemo(() => skillsFromPositionTasks(tasks, position?.skill), [tasks, position?.skill]);

    const strategies = Array.isArray(position?.workforceStrategy) ? position.workforceStrategy : [];
    const magnitude = position?.changeMagnitude || 'low';
    const assessed = talentMetrics?.assessed || 0;
    const total = talentMetrics?.total || 0;
    const efficiencyGain = position?.outlook?.aiEfficiencyGain ?? position?.verdict?.aiEfficiencyGain;
    const efficiencyText = efficiencyGain == null || efficiencyGain === '' || !Number.isFinite(Number(efficiencyGain)) ? '—' : `${Math.round(Number(efficiencyGain))}%`;

    if (tasks == null) {
      return null;
    }

    const renderCaption = (captionId, tipId) => (
      <div className={style['impact-caption']}>
        <Tooltip placement="bottom" styles={{ root: { maxWidth: 440 } }} title={<div style={{ whiteSpace: 'pre-line', textAlign: 'justify' }}>{formatMessage({ id: tipId })}</div>}>
          <span className={style['impact-caption-tip']}>{formatMessage({ id: captionId })}</span>
        </Tooltip>
      </div>
    );

    const renderValue = (text, tip) => (
      <div className={style['impact-value']}>
        <Tooltip placement="top" styles={{ root: { maxWidth: 440 } }} title={<div style={{ textAlign: 'justify' }}>{tip}</div>}>
          <span className={style['impact-value-tip']}>{text}</span>
        </Tooltip>
      </div>
    );

    const teamReadiness = talentMetrics?.teamReadiness;
    const efficiencyValue = efficiencyText === '—' ? null : Math.round(Number(efficiencyGain));

    const impact = (
      <div className={style.impact}>
        <div className={style['impact-item']}>
          {renderValue(formatMessage({ id: `position.changeMagnitude.${magnitude}` }), formatMessage({ id: `position.aiImpactValueTip.${magnitude}` }))}
          {renderCaption('position.aiImpactCaption', 'position.aiImpactTip')}
        </div>
        <div className={style['impact-divider']} />
        <div className={style['impact-item']}>
          {renderValue(
            teamReadiness == null ? '—' : `${teamReadiness}%`,
            teamReadiness == null ? formatMessage({ id: 'position.teamReadinessValueTipEmpty' }) : formatMessage({ id: 'position.teamReadinessValueTip' }, { count: assessed, value: teamReadiness })
          )}
          {renderCaption('position.teamReadinessCaption', 'position.teamReadinessTip')}
        </div>
        <div className={style['impact-divider']} />
        <div className={style['impact-item']}>
          {renderValue(efficiencyText, efficiencyValue == null ? formatMessage({ id: 'position.aiEfficiencyGainValueTipEmpty' }) : formatMessage({ id: 'position.aiEfficiencyGainValueTip' }, { value: efficiencyValue }))}
          {renderCaption('position.aiEfficiencyGainCaption', 'position.aiEfficiencyGainTip')}
        </div>
        <div className={style['impact-divider']} />
        <div className={style['impact-item']}>
          <div className={style['impact-value']}>{formatMessage({ id: 'position.assessedValue' }, { assessed, total })}</div>
          <div className={style['impact-caption']}>{formatMessage({ id: 'position.assessedCaption' })}</div>
        </div>
      </div>
    );

    return (
      <RoleInsightsContent
        skill={skills}
        verdict={outlookToVerdict(position?.outlook)}
        impact={impact}
        strategies={strategies}
        skillChange={position?.outlook?.skillChange || position?.outlook?.skill_change || []}
        locale={position?.language || undefined}
        onOpenTalent={onOpenTalent}
      />
    );
  })
);

export default RoleInsights;
