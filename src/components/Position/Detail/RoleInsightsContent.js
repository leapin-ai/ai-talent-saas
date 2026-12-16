import { useMemo, useState } from 'react';
import { Card, CARD_THEME } from '@kne/system-layout';
import Tooltip from '../../../commons/ResponsiveTooltip';
import { useIntl } from '@kne/react-intl';
import withLocale from '../withLocale';
import SkillList from './SkillList';
import SkillOverview from './SkillList/SkillOverview';
import RoleAiMixBar from './RoleAiMixBar';
import TaskValueEffortChart from './TaskValueEffortChart';
import RoleSkillFlowCard from './RoleSkillFlowCard';
import { buildFlowFromSkillChange } from './skillChangeFlow';
import { pointsFromSkills } from './taskValueEffort';
import style from './RoleInsights.module.scss';

const STRATEGY_ACTIONS = ['BUILD', 'MOVE', 'BUY', 'AUGMENT'];

/**
 * Role Insights 只读展示：指标行 + 研判（含 AI 构成）/ 任务价值与投入 + 技能变化 + Task 列表 + Gap Recommendations。
 * 岗位详情与分析任务预览共用；分区卡走 system-layout CARD_THEME.section。
 */
const RoleInsightsContent = withLocale(({ skill, verdict, impact = null, strategies = null, skillChange = null, locale = 'zh-CN', onOpenTalent }) => {
  const { formatMessage, locale: intlLocale } = useIntl();
  const [changeFilter, setChangeFilter] = useState('all');
  const [taskView, setTaskView] = useState('list');
  const [focusedSkillId, setFocusedSkillId] = useState(null);
  const skills = Array.isArray(skill) ? skill : [];
  const strategyList = Array.isArray(strategies) ? strategies.filter(card => card && (card.action || card.title || card.detail)) : [];
  const vePoints = useMemo(() => pointsFromSkills(skills), [skills]);
  const skillFlow = useMemo(
    () => buildFlowFromSkillChange(skillChange, { locale: locale || intlLocale || 'zh-CN' }),
    [skillChange, locale, intlLocale]
  );

  return (
    <div className={style.stack}>
      {impact ? <section className={style['metric-row']}>{impact}</section> : null}

      <section className={style['insight-grid']}>
        <Card className={style['grid-card']} theme={CARD_THEME.section} hover={false} title={formatMessage({ id: 'position.skillVerdictTitle' })}>
          <SkillOverview skill={skills} verdict={verdict} hideTitle hideMetrics />
          <div className={style['ai-mix-foot']}>
            <RoleAiMixBar skills={skills} />
          </div>
        </Card>
        <Card className={style['grid-card']} theme={CARD_THEME.section} hover={false} title={formatMessage({ id: 'position.taskValueEffortTitle' })}>
          <TaskValueEffortChart
            points={vePoints}
            focusedId={focusedSkillId}
            onPointClick={id => {
              setFocusedSkillId(id);
              setChangeFilter('all');
            }}
          />
        </Card>
      </section>

      {skillFlow ? <RoleSkillFlowCard flow={skillFlow} onOpenTalent={onOpenTalent} /> : null}

      <Card theme={CARD_THEME.section} hover={false} title={formatMessage({ id: 'position.skillListTitle' })}>
        <SkillList
          skill={skills}
          filter={changeFilter}
          onFilterChange={setChangeFilter}
          focusSkillId={focusedSkillId}
          taskView={taskView}
          onTaskViewChange={next => {
            if (next === 'board') {
              setChangeFilter('all');
            }
            setTaskView(next);
          }}
        />
      </Card>
      {strategyList.length ? (
        <Card theme={CARD_THEME.section} hover={false} title={formatMessage({ id: 'position.gapRecommendations' })}>
          <div className={style.strategies}>
            {strategyList.map(card => {
              const action = String(card.action || '').toUpperCase();
              const known = STRATEGY_ACTIONS.includes(action);
              return (
                <article key={card.id || `${action}-${card.title}`} className={style.strategy}>
                  <div className={style['strategy-action']}>
                    {known ? (
                      <Tooltip title={formatMessage({ id: `position.strategyActionTip.${action}` })}>
                        <span className={style['strategy-action-label']}>{formatMessage({ id: `position.strategyAction.${action}` })}</span>
                      </Tooltip>
                    ) : (
                      action || '—'
                    )}
                  </div>
                  <div className={style['strategy-title']}>{card.title || '—'}</div>
                  {card.detail ? <p className={style['strategy-detail']}>{card.detail}</p> : null}
                </article>
              );
            })}
          </div>
        </Card>
      ) : null}
    </div>
  );
});

export default RoleInsightsContent;
