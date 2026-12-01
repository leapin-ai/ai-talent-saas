import { useMemo, useState } from 'react';
import classnames from 'classnames';
import Tooltip from '../../../commons/ResponsiveTooltip';
import { useIntl } from '@kne/react-intl';
import withLocale from '../withLocale';
import SkillList from './SkillList';
import SkillOverview from './SkillList/SkillOverview';
import RoleAiMixBar from './RoleAiMixBar';
import TaskValueEffortChart from './TaskValueEffortChart';
import { pointsFromSkills } from './taskValueEffort';
import style from './RoleInsights.module.scss';

const STRATEGY_ACTIONS = ['BUILD', 'MOVE', 'BUY', 'AUGMENT'];

/**
 * Role Insights 只读展示：指标行 + 研判（含 AI 构成）/ 任务价值与投入 + Task 列表 + Gap Recommendations。
 * 岗位详情与分析任务预览共用，保证样式一致。
 */
const RoleInsightsContent = withLocale(({ skill, verdict, impact = null, strategies = null }) => {
  const { formatMessage } = useIntl();
  const [changeFilter, setChangeFilter] = useState('all');
  const [taskView, setTaskView] = useState('list');
  const [focusedSkillId, setFocusedSkillId] = useState(null);
  const skills = Array.isArray(skill) ? skill : [];
  const strategyList = Array.isArray(strategies) ? strategies.filter(card => card && (card.action || card.title || card.detail)) : [];
  const vePoints = useMemo(() => pointsFromSkills(skills), [skills]);

  return (
    <div className={style.stack}>
      {impact ? <section className={style['metric-row']}>{impact}</section> : null}

      <section className={style['insight-grid']}>
        <article className={style.card}>
          <h2 className={style['section-title']}>{formatMessage({ id: 'position.skillVerdictTitle' })}</h2>
          <SkillOverview skill={skills} verdict={verdict} hideTitle hideMetrics />
          <div className={style['ai-mix-foot']}>
            <RoleAiMixBar skills={skills} />
          </div>
        </article>
        <article className={style.card}>
          <h2 className={style['section-title']}>{formatMessage({ id: 'position.taskValueEffortTitle' })}</h2>
          <TaskValueEffortChart
            points={vePoints}
            focusedId={focusedSkillId}
            onPointClick={id => {
              setFocusedSkillId(id);
              setChangeFilter('all');
            }}
          />
        </article>
      </section>

      <section className={style.card}>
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
          title={<h2 className={classnames(style['section-title'], style['task-title'])}>{formatMessage({ id: 'position.skillListTitle' })}</h2>}
        />
      </section>
      {strategyList.length ? (
        <section className={style.card}>
          <h2 className={style['section-title']}>{formatMessage({ id: 'position.gapRecommendations' })}</h2>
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
        </section>
      ) : null}
    </div>
  );
});

export default RoleInsightsContent;
