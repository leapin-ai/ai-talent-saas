import { useMemo, useState } from 'react';
import { Card, CARD_THEME } from '@kne/system-layout';
import { useIntl } from '@kne/react-intl';
import withLocale from '../withLocale';
import SkillList from './SkillList';
import SkillOverview from './SkillList/SkillOverview';
import RoleAiMixBar from './RoleAiMixBar';
import TaskValueEffortChart from './TaskValueEffortChart';
import RoleSkillFlowCard from './RoleSkillFlowCard';
import { buildFlowFromSkillChange } from './skillChangeFlow';
import { buildRoleAiMix, pointsFromSkills } from './taskValueEffort';
import HintMark from '../../../commons/HintMark';
import style from './RoleInsights.module.scss';

/**
 * Role Insights 只读展示：指标行 + 研判（含 AI 构成）/ 任务价值与投入 + 技能变化 + Task 列表。
 * 岗位详情与分析任务预览共用；分区卡走 system-layout CARD_THEME.section。
 */
const RoleInsightsContent = withLocale(({ skill, aiMix, verdict, impact = null, skillChange = null, onOpenTalent }) => {
  const { formatMessage } = useIntl();
  const [changeFilter, setChangeFilter] = useState('all');
  const [taskView, setTaskView] = useState('list');
  const [focusedSkillId, setFocusedSkillId] = useState(null);
  const skills = Array.isArray(skill) ? skill : [];
  const vePoints = useMemo(() => pointsFromSkills(skills), [skills]);
  // 有接口 aiMix（含 null）就用接口值；未传（写回前预览）才现算
  const mix = useMemo(() => (aiMix !== undefined ? aiMix : buildRoleAiMix(skills)), [aiMix, skills]);
  const notInRoleName = formatMessage({ id: 'position.skillFlow.notInRole' });
  const skillFlow = useMemo(() => buildFlowFromSkillChange(skillChange, { notInRoleName }), [skillChange, notInRoleName]);

  return (
    <div className={style.stack}>
      {impact ? <section className={style['metric-row']}>{impact}</section> : null}

      <section className={style['insight-grid']}>
        <Card
          className={style['grid-card']}
          theme={CARD_THEME.section}
          hover={false}
          title={formatMessage({ id: 'position.skillVerdictTitle' })}
          description={formatMessage({ id: 'position.skillVerdictSubtitle' })}
        >
          <SkillOverview skill={skills} verdict={verdict} hideTitle hideMetrics />
          <div className={style['ai-mix-foot']}>
            <RoleAiMixBar value={mix} />
          </div>
        </Card>
        <Card
          className={style['grid-card']}
          theme={CARD_THEME.section}
          hover={false}
          title={
            <>
              {formatMessage({ id: 'position.taskValueEffortTitle' })}
              <HintMark title={formatMessage({ id: 'position.taskValueEffortTip' })} />
            </>
          }
          description={formatMessage({ id: 'position.taskValueEffortSubtitle' })}
        >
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
    </div>
  );
});

export default RoleInsightsContent;
