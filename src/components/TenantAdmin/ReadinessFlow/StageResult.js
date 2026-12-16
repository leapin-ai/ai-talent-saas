import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Collapse, Empty, Segmented, Spin, Tabs, Tag, Typography } from 'antd';
import { DownOutlined } from '@ant-design/icons';
import classnames from 'classnames';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import dayjs from 'dayjs';
import ActivityTaskTable from '@components/ActivityTaskTable';
import RoleInsightsContent from '@components/Position/Detail/RoleInsightsContent';
import RoleTalentActions from '@components/Position/Detail/RoleTalentActions';
import RoleOrgRedesign from '@components/Position/Detail/RoleOrgRedesign';
import PositionInfoPanel from '@components/Position/Detail/PositionInfoPanel';
import { outlookToVerdict, skillsFromPositionTasks } from '@components/Position/Detail/roleInsightsModel';
import { peopleFromPersonAnalyses, peopleFromRoleReportParams } from '@components/Position/Detail/talentActionMix';
import ProfileReadiness from '@components/TalentProfile/ProfileReadiness';
import confirmLocale from '@components/ReadinessConfirm/withLocale';
import QuestionnaireSchemaView from '@components/ReadinessConfirm/QuestionnaireSchemaView';
import { countSchemaFields, isFormCreatorSchema } from '@components/ReadinessConfirm/schemaUtils';
import { formatProjectPeriod, isBlankProject } from '@components/TenantAdmin/CompleteProfile/ProjectsStep';
import { hasSavedProfileData, splitAssessmentProfileData } from '@components/TenantAdmin/CompleteProfile/profileDataUtils';
import { buildPersonAnalysis, buildRoleActionMix, buildRolePreview, unwrap } from './readinessPreviewMap';
import RoleSimilarityMap from './RoleSimilarityMap';
import { notifyError } from './common';
import insightsStyle from '@components/Position/Detail/RoleInsights.module.scss';
import style from './result.module.scss';

/** Admin 阶段结果不走租户岗位接口，用阶段产出覆盖展示 */
const PREVIEW_APIS = { talentSaas: { tenant: { position: {} } } };

/** person_reports / role_report 的 input.params 常把 forecast.tasks 摊平为 params.tasks */
const forecastFromParams = params => {
  if (!params || typeof params !== 'object') {
    return null;
  }
  if (params.forecast) {
    return params.forecast;
  }
  if (Array.isArray(params.tasks)) {
    return { tasks: params.tasks };
  }
  return null;
};

const asArray = value => (Array.isArray(value) ? value : []);
const resultOf = output => (output && output.result && typeof output.result === 'object' && !Array.isArray(output.result) ? output.result : output || {});
const formatTime = value => (value ? dayjs(value).format('YYYY-MM-DD HH:mm') : null);
// 上游比例字段有 0–1 与 0–100 两种写法
const formatPct = value => (typeof value === 'number' ? `${Math.round(value <= 1 ? value * 100 : value)}%` : null);

const useResultText = () => {
  const { formatMessage } = useIntl();
  return (id, values) => formatMessage({ id: `tenantAdmin.readiness.result.${id}`, defaultMessage: id }, values);
};

/** 从阶段输入里找任务清单，用于把 task_id 显示成任务名 */
const taskNamesOf = input => {
  const params = input?.params || input || {};
  const tasks = asArray(params.tasks).length ? params.tasks : asArray(params.catalog?.tasks);
  return new Map(asArray(tasks).map(item => [item.task_id, item.task]));
};

const EXPOSURE_COLOR = { low: 'success', medium: 'warning', high: 'error' };
const CHANGE_COLOR = { add: 'success', change: 'processing', replaced: 'warning', replace: 'warning', disappear: 'error' };

const Stats = ({ items }) => (
  <div className={style.stats}>
    {items
      .filter(item => item && item[1] !== null && item[1] !== undefined)
      .map(([label, value]) => (
        <div key={label} className={style.stat}>
          <span className={style.statValue}>{value}</span>
          <span className={style.statLabel}>{label}</span>
        </div>
      ))}
  </div>
);

const Importance = ({ value }) =>
  typeof value === 'number' ? (
    <span className={style.importance} title={String(value)}>
      {[1, 2, 3, 4, 5].map(level => (
        <i key={level} className={level <= value ? style.importanceOn : undefined} />
      ))}
      <span className={style.importanceValue}>{value}</span>
    </span>
  ) : (
    '-'
  );

const AiLevel = ({ value, tr }) => (value && value !== 'unknown' ? <Tag color="blue">{value}</Tag> : <Tag>{tr('unknown')}</Tag>);

/** 任务按活动分组，用岗位洞察同款的分组任务表展示 */
const TaskTable = ({ tasks, tr, columns, renderSecondary, renderMetric, renderTrailing }) => {
  const [expanded, setExpanded] = useState({});
  const groups = useMemo(() => {
    const map = new Map();
    tasks.forEach(item => {
      const title = item.activity || item.task;
      if (!map.has(title)) {
        map.set(title, { id: title, title, children: [] });
      }
      map.get(title).children.push(Object.assign({}, item, { id: item.task_id || item.task, name: item.task }));
    });
    return [...map.values()].map(group => Object.assign(group, { countLabel: tr('countTasks', { count: group.children.length }) }));
  }, [tasks, tr]);
  return (
    <ActivityTaskTable
      groups={groups}
      expanded={expanded}
      onToggle={id => setExpanded(prev => Object.assign({}, prev, { [id]: prev[id] === false }))}
      columns={[tr('activityTask'), ...columns]}
      renderPrimary={item => item.task}
      renderSecondary={renderSecondary}
      renderMetric={renderMetric}
      renderTrailing={renderTrailing}
    />
  );
};

/** 岗位任务清单（draft / revise） */
const TaskListResult = ({ output, tr }) => {
  const tasks = asArray(resultOf(output).tasks);
  return (
    <>
      <Stats items={[[tr('tasks'), tasks.length]]} />
      <TaskTable tasks={tasks} tr={tr} columns={[tr('importanceNow'), '', '']} renderSecondary={item => <Importance value={item.importance_now} />} />
    </>
  );
};

const schemaOfResult = result => {
  if (isFormCreatorSchema(result?.schema)) {
    return result.schema;
  }
  if (isFormCreatorSchema(result?.questionnaire)) {
    return result.questionnaire;
  }
  if (isFormCreatorSchema(result?.reassess?.schema)) {
    return result.reassess.schema;
  }
  if (isFormCreatorSchema(result?.reassess)) {
    return result.reassess;
  }
  // stageDetail 的 questionnaireOf 已是 { schema, questionnaire, interview }
  if (isFormCreatorSchema(result)) {
    return result;
  }
  return null;
};

const ConfirmQuestionnaire = confirmLocale(({ schema, interview = [], answers, renderInterviewAnswer }) => {
  const { formatMessage, locale } = useIntl();
  const t = (id, values) => formatMessage({ id: `readinessConfirm.${id}` }, values);
  return (
    <div className={style.questionnaire}>
      <QuestionnaireSchemaView schema={schema} interview={interview} answers={answers} renderInterviewAnswer={renderInterviewAnswer} locale={locale} t={t} showSectionHead={false} />
    </div>
  );
});

/** 经理 / 员工问卷 */
const QuestionnaireResult = ({ output, tr }) => {
  const result = resultOf(output);
  const schema = schemaOfResult(result);
  const interview = asArray(result.interview);
  return (
    <>
      <Stats
        items={[
          [tr('questions'), countSchemaFields(schema)],
          [tr('interviews'), interview.length]
        ]}
      />
      <ConfirmQuestionnaire schema={schema} interview={interview} />
    </>
  );
};

/** 补充问卷 */
const ReassessResult = ({ output, tr }) => {
  const result = resultOf(output);
  const schema = schemaOfResult(result);
  const meta = result.reassess?.meta || {};
  return (
    <>
      <Stats
        items={[
          [tr('questions'), countSchemaFields(schema)],
          [tr('supplements'), meta.n_need_supplement],
          [tr('coverage'), formatPct(result.coverage_report?.absolute_task_coverage_pct)]
        ]}
      />
      <ConfirmQuestionnaire schema={schema} />
    </>
  );
};

/** 视频回答：录像（已转存到本仓文件系统）+ 转写 */
const VideoAnswer = createWithRemoteLoader({
  modules: ['components-core:FilePreview']
})(({ remoteModules, video, tr }) => {
  const [FilePreview] = remoteModules;
  const files = asArray(video?.files).filter(file => file?.fileId);
  return (
    <div className={style.video}>
      {files.length ? (
        files.map(file => (
          <div key={file.fileId} className={style.videoPlayer}>
            <FilePreview id={String(file.fileId)} filename="answer.mp4" />
          </div>
        ))
      ) : (
        <div className={style.muted}>{video ? tr('videoPending') : tr('noVideo')}</div>
      )}
      {video ? (
        <div className={style.transcriptBox}>
          <span className={style.transcriptLabel}>{tr('transcript')}</span>
          <span className={video.transcript ? undefined : style.muted}>{video.transcript || tr('noTranscript')}</span>
        </div>
      ) : null}
    </div>
  );
});

const answerText = value => (Array.isArray(value) ? value.join('、') : typeof value === 'object' ? JSON.stringify(value) : String(value));

const resumeFileId = file => (file == null ? null : String(file.id || file.fileId || file.value || ''));

const hasProfileCollect = profileData => hasSavedProfileData(profileData) || asArray(profileData?.resumes).some(item => resumeFileId(item));

/** 员工采集：简历文件 + LinkedIn / 核对信息 + 项目经历 */
const ProfileCollectResult = createWithRemoteLoader({
  modules: ['components-core:FilePreview']
})(({ remoteModules, profileData, tr }) => {
  const [FilePreview] = remoteModules;
  const { formatMessage } = useIntl();
  if (!hasProfileCollect(profileData)) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={tr('profileEmpty')} />;
  }
  const { review, projects } = splitAssessmentProfileData(profileData);
  const resumes = asArray(profileData?.resumes).filter(item => resumeFileId(item));
  const projectList = asArray(projects?.projects).filter(item => !isBlankProject(item));
  const soFarText = formatMessage({ id: 'tenantAdmin.completeSoFar', defaultMessage: 'Present' });
  const reviewFields = [
    [tr('profileName'), review.name],
    [tr('profileEmail'), review.email],
    [tr('profilePhone'), review.phone],
    [tr('profileLinkedin'), review.linkedin]
  ].filter(([, value]) => value != null && String(value).trim() !== '');

  return (
    <div className={style.block}>
      {resumes.length ? (
        <div className={style.profileBlock}>
          <div className={style.profileBlockTitle}>{tr('profileResumes')}</div>
          <div className={style.resumeList}>
            {resumes.map(file => {
              const id = resumeFileId(file);
              const name = String(file?.filename || file?.name || file?.originalName || id);
              return (
                <div key={id} className={style.resumeItem}>
                  <span className={style.resumeName}>{name}</span>
                  {FilePreview ? <FilePreview id={id} filename={name} /> : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
      {reviewFields.length ? (
        <div className={style.profileBlock}>
          <div className={style.profileBlockTitle}>{tr('profileReview')}</div>
          <dl className={style.fields}>
            {reviewFields.map(([label, value]) => (
              <div key={label} className={style.field}>
                <dt>{label}</dt>
                <dd>{String(value)}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
      {projectList.length ? (
        <div className={style.profileBlock}>
          <div className={style.profileBlockTitle}>{tr('profileProjects')}</div>
          <div className={style.projectList}>
            {projectList.map((project, index) => {
              const periodText = formatProjectPeriod(project.period, soFarText);
              const meta = [project.role, periodText].filter(Boolean).join(' · ');
              const skills = asArray(project.skills).filter(Boolean);
              return (
                <div key={`${project.name || 'p'}-${index}`} className={style.projectCard}>
                  <Typography.Title level={5} className={style.projectTitle}>
                    {project.name || tr('untitledProject')}
                  </Typography.Title>
                  {meta ? <div className={style.muted}>{meta}</div> : null}
                  {project.description ? <Typography.Paragraph className={style.projectDesc}>{project.description}</Typography.Paragraph> : null}
                  {skills.length ? (
                    <div className={style.projectTags}>
                      {skills.map(skill => (
                        <Tag key={skill} bordered={false}>
                          {skill}
                        </Tag>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
});

/** 答卷正文（不含采集档案） */
const AnswersBody = ({ output, questionnaire, tr }) => {
  const answers = output?.answers || {};
  const videos = asArray(output?.videoAnswers);
  const schema = schemaOfResult(questionnaire);
  const interview = asArray(questionnaire?.interview);
  const fieldCount = countSchemaFields(schema);
  const answeredCount = Object.values(answers).filter(value => value !== undefined && value !== null && value !== '').length;
  // FormCreator schema 解析失败时不要展示「44 / 0」；退回已作答数或仅显示答卷数
  const questionTotal = fieldCount > 0 ? fieldCount : answeredCount;

  if (fieldCount || interview.length || answeredCount) {
    const videoOf = (item, index) => videos.find(video => video.title && video.title === item.question) || videos[index];
    const matched = new Set(interview.map(videoOf).filter(Boolean));
    const extraVideos = videos.filter(video => !matched.has(video));
    const answeredStat = fieldCount > 0 ? [tr('answeredOf', { total: questionTotal }), answeredCount] : answeredCount ? [tr('answers'), answeredCount] : null;
    return (
      <div className={style.answersBody}>
        <Stats
          items={[answeredStat, interview.length || videos.length ? [tr('videoAnsweredOf', { total: interview.length || videos.length }), videos.filter(video => asArray(video.files).length || asArray(video.fileIds).length).length] : null]}
        />
        {fieldCount || interview.length ? (
          <ConfirmQuestionnaire schema={schema} interview={interview} answers={answers} renderInterviewAnswer={(item, index) => <VideoAnswer video={videoOf(item, index)} tr={tr} />} />
        ) : (
          <div className={style.answerGrid}>
            {Object.entries(answers).map(([key, value]) => (
              <div key={key} className={style.answer}>
                <span className={style.questionNo}>{key}</span>
                <span className={style.answerValue}>{answerText(value)}</span>
              </div>
            ))}
          </div>
        )}
        {extraVideos.map((video, index) => (
          <div key={video.questionId || index} className={style.question}>
            <div className={style.questionText}>{video.title}</div>
            <VideoAnswer video={video} tr={tr} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className={style.answersBody}>
      <Stats
        items={[
          [tr('answers'), answeredCount],
          [tr('videoAnswers'), videos.length]
        ]}
      />
      <div className={style.answerGrid}>
        {Object.entries(answers).map(([key, value]) => (
          <div key={key} className={style.answer}>
            <span className={style.questionNo}>{key}</span>
            <span className={style.answerValue}>{answerText(value)}</span>
          </div>
        ))}
      </div>
      {videos.map((video, index) => (
        <div key={video.questionId || index} className={style.question}>
          <div className={style.questionText}>{video.title}</div>
          <VideoAnswer video={video} tr={tr} />
        </div>
      ))}
    </div>
  );
};

/** 答卷：有采集档案时分「答卷 / 采集档案」两个 Tab */
const AnswersResult = ({ output, questionnaire, tr }) => {
  const showProfile = hasProfileCollect(output?.profileData);
  if (!showProfile) {
    return <AnswersBody output={output} questionnaire={questionnaire} tr={tr} />;
  }
  return (
    <Tabs
      size="small"
      className={style.answersTabs}
      items={[
        {
          key: 'answers',
          label: tr('answersTab'),
          children: <AnswersBody output={output} questionnaire={questionnaire} tr={tr} />
        },
        {
          key: 'profile',
          label: tr('profileCollect'),
          children: <ProfileCollectResult profileData={output?.profileData} tr={tr} />
        }
      ]}
    />
  );
};

/** 个人评估 / 更新个人评估 */
const AssessResult = ({ output, tr }) => {
  const result = resultOf(output);
  const tasks = asArray(result.tasks);
  return (
    <>
      <Stats
        items={[
          [tr('completion'), formatPct(result.profile_completion_pct)],
          [tr('tasks'), tasks.length],
          [tr('evaluated'), tasks.filter(item => item.ai_level && item.ai_level !== 'unknown').length]
        ]}
      />
      <TaskTable
        tasks={tasks}
        tr={tr}
        columns={[tr('aiLevel'), tr('efficiencyGain'), tr('confidence')]}
        renderSecondary={item => <AiLevel value={item.ai_level} tr={tr} />}
        renderMetric={item => formatPct(item.efficiency_gain_pct) || '-'}
        renderTrailing={item => formatPct(item.level_confidence) || '-'}
      />
    </>
  );
};

const EvidenceList = ({ list, tr }) => (
  <div className={style.evidenceList}>
    {list.map((item, index) => (
      <div key={index} className={style.evidence}>
        <div className={style.questionHead}>
          <span className={style.evidenceTitle}>{item.title}</span>
          {item.source ? <Tag bordered={false}>{item.source}</Tag> : null}
          {typeof item.score === 'number' ? <span className={style.muted}>{tr('score', { score: item.score.toFixed(2) })}</span> : null}
        </div>
        {item.summary ? <div className={style.evidenceSummary}>{item.summary}</div> : null}
      </div>
    ))}
  </div>
);

/** 外部证据召回 */
const RecallResult = ({ output, input, tr }) => {
  const external = asArray(resultOf(output).external);
  const names = taskNamesOf(input);
  const total = external.reduce((sum, item) => sum + asArray(item.evidence).length, 0);
  return (
    <>
      <Stats
        items={[
          [tr('tasks'), external.length],
          [tr('evidence'), total]
        ]}
      />
      <Collapse
        size="small"
        defaultActiveKey={external[0] ? [external[0].task_id] : []}
        items={external.map((item, index) => ({
          key: item.task_id || String(index),
          label: (
            <span className={style.collapseLabel}>
              {names.get(item.task_id) || tr('taskIndex', { index: index + 1 })}
              <span className={style.muted}>{tr('evidenceCount', { count: asArray(item.evidence).length })}</span>
            </span>
          ),
          children: <EvidenceList list={asArray(item.evidence)} tr={tr} />
        }))}
      />
    </>
  );
};

/** 技能演进：每项任务按 A1–A5 等级查看技能 */
const SkillsResult = ({ output, tr }) => {
  const taskSkills = asArray(resultOf(output).task_skills);
  return (
    <>
      <Stats items={[[tr('tasks'), taskSkills.length]]} />
      <Collapse
        size="small"
        defaultActiveKey={taskSkills[0] ? [taskSkills[0].task_id] : []}
        items={taskSkills.map((item, index) => {
          const levels = Object.entries(item.levels || {});
          return {
            key: item.task_id || String(index),
            label: (
              <span className={style.collapseLabel}>
                {item.task || tr('taskIndex', { index: index + 1 })}
                {item.status ? <Tag bordered={false}>{item.status}</Tag> : null}
                <span className={style.muted}>{levels.map(([level, list]) => `${level} ${asArray(list).length}`).join(' · ')}</span>
              </span>
            ),
            children: levels.length ? (
              <Tabs
                size="small"
                items={levels.map(([level, list]) => ({
                  key: level,
                  label: `${level} (${asArray(list).length})`,
                  children: (
                    <div className={style.skillList}>
                      {asArray(list).map(skill => (
                        <div key={skill.skill_id || skill.name} className={style.skill}>
                          <div className={style.questionHead}>
                            <span className={style.evidenceTitle}>{skill.name}</span>
                            {skill.category ? <Tag bordered={false}>{skill.category}</Tag> : null}
                            {skill.change ? (
                              <Tag bordered={false} color={CHANGE_COLOR[skill.change]}>
                                {skill.change}
                              </Tag>
                            ) : null}
                          </div>
                          {skill.description ? <div className={style.evidenceSummary}>{skill.description}</div> : null}
                        </div>
                      ))}
                    </div>
                  )
                }))}
              />
            ) : (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )
          };
        })}
      />
    </>
  );
};

/** 岗位预测 */
const ForecastResult = ({ output, tr }) => {
  const tasks = asArray(resultOf(output).tasks);
  return (
    <>
      <Stats
        items={[
          [tr('tasks'), tasks.length],
          [tr('highExposure'), tasks.filter(item => item.ai_exposure === 'high').length]
        ]}
      />
      <TaskTable
        tasks={tasks}
        tr={tr}
        columns={[tr('aiExposure'), tr('importanceTrend'), tr('confidence')]}
        renderSecondary={item =>
          item.ai_exposure ? (
            <Tag bordered={false} color={EXPOSURE_COLOR[item.ai_exposure]}>
              {item.ai_exposure}
            </Tag>
          ) : (
            '-'
          )
        }
        renderMetric={item => (
          <span className={style.metric}>
            {typeof item.importance_now === 'number' ? `${item.importance_now} → ${item.importance_year ?? '-'}` : '-'}
            <AiLevel value={item.expected_ai_level} tr={tr} />
          </span>
        )}
        renderTrailing={item => formatPct(item.prediction_confidence) || '-'}
      />
    </>
  );
};

const CLAIM_TYPE_COLOR = {
  role_change: 'processing',
  ai_impact: 'purple',
  skill_gap: 'warning',
  capability: 'blue'
};

/** 能力声明：按类型 / 来源 / 任务可视化，不再 dump JSON */
const ClaimsResult = ({ output, input, tr }) => {
  const internal = asArray(resultOf(output).internal);
  const names = taskNamesOf(input);
  const typeCounts = new Map();
  internal.forEach(item => {
    if (!item || typeof item === 'string') {
      return;
    }
    const key = item.claim_type || item.type;
    if (key) {
      typeCounts.set(key, (typeCounts.get(key) || 0) + 1);
    }
  });
  const typeStats = [...typeCounts.entries()].map(([type, count]) => [tr(`claimType.${type}`), count]);

  return (
    <>
      <Stats items={[[tr('claims'), internal.length], ...typeStats]} />
      {internal.length ? (
        <div className={style.evidenceList}>
          {internal.map((item, index) => {
            if (typeof item === 'string') {
              return (
                <div key={index} className={style.evidence}>
                  <div className={style.claimSummary}>{item}</div>
                </div>
              );
            }
            const claimType = item.claim_type || item.type || '';
            const title =
              (typeof item.title === 'string' && item.title.trim()) ||
              (typeof item.claim === 'string' && item.claim.trim()) ||
              (typeof item.text === 'string' && item.text.trim()) ||
              (typeof item.statement === 'string' && item.statement.trim()) ||
              '';
            const summary = (typeof item.summary === 'string' && item.summary.trim()) || (!title ? item.claim || item.text || item.statement || '' : '');
            const taskName = item.task_id ? names.get(item.task_id) : null;
            const heading = title || tr('claimIndex', { index: index + 1 });
            return (
              <div key={item.task_id ? `${item.task_id}-${index}` : index} className={style.evidence}>
                <div className={style.questionHead}>
                  <span className={style.evidenceTitle}>{heading}</span>
                  {claimType ? (
                    <Tag bordered={false} color={CLAIM_TYPE_COLOR[claimType] || 'default'}>
                      {tr(`claimType.${claimType}`)}
                    </Tag>
                  ) : null}
                  {item.source ? <Tag bordered={false}>{item.source}</Tag> : null}
                </div>
                {taskName || item.task_id ? (
                  <div className={style.muted}>
                    {tr('claimTask')}: {taskName || item.task_id}
                  </div>
                ) : null}
                {summary ? <div className={style.claimSummary}>{summary}</div> : null}
              </div>
            );
          })}
        </div>
      ) : (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={tr('noClaims')} />
      )}
    </>
  );
};

/** 个人报告：映射为 ProfileReadiness 只读预览 */
const PersonReportResult = ({ output, input, personName, tr }) => {
  const params = input?.params || {};
  const analysis = useMemo(
    () =>
      buildPersonAnalysis({
        report: output,
        assess: params.assess,
        forecast: forecastFromParams(params)
      }),
    [output, input]
  );
  const displayName = personName || params.person_name || params.name || params.person_id || '';
  return (
    <ProfileReadiness
      positionId={params.positionId ? String(params.positionId) : ''}
      employeeId={params.employeeId ? String(params.employeeId) : String(params.person_id || '')}
      displayName={displayName}
      readOnly
      showLooksWrong={false}
      analysisOverride={analysis}
      apis={PREVIEW_APIS}
    />
  );
};

/**
 * fanOut 个人报告：顶栏阶段只显示「个人报告」；预览区内用员工分段切换。
 * people: [{ id, key, label, personName }]
 */
const PersonReportsResult = ({ people, load, cacheRef, onCached }) => {
  const tr = useResultText();
  const list = Array.isArray(people) ? people : [];
  const [personKey, setPersonKey] = useState(list[0]?.key || null);
  const selected = list.find(item => item.key === personKey) || list[0];
  const id = selected?.id ? String(selected.id) : null;
  const detail = id ? cacheRef.current.get(id) : null;

  useEffect(() => {
    if (!id || !load || cacheRef.current.has(id)) {
      return;
    }
    let cancelled = false;
    load(id)
      .then(next => {
        if (cancelled) {
          return;
        }
        cacheRef.current.set(id, next);
        onCached?.();
      })
      .catch(notifyError);
    return () => {
      cancelled = true;
    };
  }, [id, load, cacheRef, onCached]);

  if (!selected) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />;
  }

  return (
    <div className={style.personReports}>
      {list.length > 1 ? (
        <div className={style.personSwitcher}>
          <span className={style.personSwitcherLabel}>{tr('personName')}</span>
          <Segmented size="small" value={selected.key} onChange={setPersonKey} options={list.map(item => ({ value: item.key, label: item.personName || item.label }))} />
        </div>
      ) : selected.personName || selected.label ? (
        <div className={style.personHead}>
          <span className={style.personHeadLabel}>{tr('personName')}</span>
          <span className={style.personHeadName}>{selected.personName || selected.label}</span>
        </div>
      ) : null}
      {detail ? <PersonReportResult output={detail.output} input={detail.input} personName={selected.personName || selected.label} tr={tr} /> : <Spin className={style.panelLoading} />}
    </div>
  );
};

/** 岗位报告：洞察 / 人才行动 两个 Tab（与写回结果、岗位详情一致） */
const RoleReportResult = ({ output, input, personDirectory }) => {
  const { formatMessage } = useIntl();
  const [tab, setTab] = useState('insights');
  const role = useMemo(() => buildRolePreview({ report: output, forecast: forecastFromParams(input?.params) }), [output, input]);
  const talentPeople = useMemo(() => peopleFromRoleReportParams(input?.params, personDirectory), [input?.params, personDirectory]);
  return (
    <Tabs
      activeKey={tab}
      onChange={setTab}
      items={[
        {
          key: 'insights',
          label: formatMessage({ id: 'position.tabRoleInsights' }),
          children: (
            <RoleInsightsContent
              skill={role?.skills || []}
              verdict={role?.verdict || {}}
              strategies={role?.strategies || []}
              skillChange={role?.skillChange || []}
              onOpenTalent={() => setTab('analyze')}
            />
          )
        },
        {
          key: 'analyze',
          label: formatMessage({ id: 'position.tabAnalyzeTalent' }),
          children: <RoleTalentActions people={talentPeople} actionMix={role?.actionMix || []} detailDisabled />
        }
      ]}
    />
  );
};

/** 与租户岗位详情 RoleInsights 底栏指标同源（写回产出里的 talentMetrics / position） */
const buildApplyImpact = ({ formatMessage, position, talentMetrics }) => {
  const magnitude = position?.changeMagnitude || 'low';
  const assessed = talentMetrics?.assessed || 0;
  const total = talentMetrics?.total || 0;
  const teamReadiness = talentMetrics?.teamReadiness;
  const efficiencyGain = position?.outlook?.aiEfficiencyGain ?? position?.verdict?.aiEfficiencyGain;
  const efficiencyText = efficiencyGain == null || efficiencyGain === '' || !Number.isFinite(Number(efficiencyGain)) ? '—' : `${Math.round(Number(efficiencyGain))}%`;

  return (
    <div className={insightsStyle.impact}>
      <div className={insightsStyle['impact-item']}>
        <div className={insightsStyle['impact-value']}>{formatMessage({ id: `position.changeMagnitude.${magnitude}` })}</div>
        <div className={insightsStyle['impact-caption']}>{formatMessage({ id: 'position.aiImpactCaption' })}</div>
      </div>
      <div className={insightsStyle['impact-divider']} />
      <div className={insightsStyle['impact-item']}>
        <div className={insightsStyle['impact-value']}>{teamReadiness == null ? '—' : `${teamReadiness}%`}</div>
        <div className={insightsStyle['impact-caption']}>{formatMessage({ id: 'position.teamReadinessCaption' })}</div>
      </div>
      <div className={insightsStyle['impact-divider']} />
      <div className={insightsStyle['impact-item']}>
        <div className={insightsStyle['impact-value']}>{efficiencyText}</div>
        <div className={insightsStyle['impact-caption']}>{formatMessage({ id: 'position.aiEfficiencyGainCaption' })}</div>
      </div>
      <div className={insightsStyle['impact-divider']} />
      <div className={insightsStyle['impact-item']}>
        <div className={insightsStyle['impact-value']}>{formatMessage({ id: 'position.assessedValue' }, { assessed, total })}</div>
        <div className={insightsStyle['impact-caption']}>{formatMessage({ id: 'position.assessedCaption' })}</div>
      </div>
    </div>
  );
};

/**
 * 写回岗位：Tab / 洞察数据与租户岗位详情一致。
 * AI 构成：落库 tasks + position.skill 回填（同 RoleInsights），不用 forecast 另映射。
 */
const RoleApplyResult = ({ output, input, tr, personDirectory = [] }) => {
  const { formatMessage } = useIntl();
  const [tab, setTab] = useState('insights');
  const params = input?.params || {};
  const fallbackRole = useMemo(() => output?.role || buildRolePreview({ report: params.role_report, forecast: params.forecast }), [output?.role, params.role_report, params.forecast]);
  const position = output?.position && typeof output.position === 'object' ? output.position : null;
  // 人员预览始终按报告原文现算，不用写回时缓存的 personAnalyses（避免旧反推指标）
  const personAnalyses = useMemo(() => {
    const fromParams = asArray(params.persons)
      .filter(item => item?.employeeId)
      .map(item => ({
        person: { id: item.personId, employeeId: String(item.employeeId), name: item.name || '' },
        analysis: buildPersonAnalysis({ report: item.report, assess: item.assess, forecast: params.forecast })
      }));
    if (fromParams.length) {
      return fromParams;
    }
    return Array.isArray(output?.personAnalyses) ? output.personAnalyses : [];
  }, [output?.personAnalyses, params.forecast, params.persons]);

  const skills = useMemo(() => {
    const fromTasks = skillsFromPositionTasks(output?.tasks, position?.skill || fallbackRole?.skills);
    if (fromTasks.length) {
      return fromTasks;
    }
    return fallbackRole?.skills || [];
  }, [output?.tasks, position?.skill, fallbackRole]);

  const verdict = useMemo(() => {
    if (position?.outlook) {
      return outlookToVerdict(position.outlook);
    }
    return fallbackRole?.verdict || {};
  }, [position?.outlook, fallbackRole]);

  const strategies = useMemo(() => {
    if (Array.isArray(position?.workforceStrategy) && position.workforceStrategy.length) {
      return position.workforceStrategy;
    }
    return fallbackRole?.strategies || [];
  }, [position?.workforceStrategy, fallbackRole]);

  const skillChange = useMemo(() => {
    const fromOutlook = position?.outlook?.skillChange || position?.outlook?.skill_change;
    if (Array.isArray(fromOutlook) && fromOutlook.length) {
      return fromOutlook;
    }
    return fallbackRole?.skillChange || [];
  }, [position?.outlook, fallbackRole]);

  const actionMix = useMemo(() => {
    const fromOutlook = position?.outlook?.actionMix || position?.outlook?.action_mix;
    if (Array.isArray(fromOutlook) && fromOutlook.length) {
      // 归一化 snake_case / 数组 common_traits，避免策略卡丢正文后回退成类型名
      return buildRoleActionMix({ action_mix: fromOutlook });
    }
    return fallbackRole?.actionMix || [];
  }, [position?.outlook, fallbackRole]);

  // 与岗位报告同源：persons 报告拼 people_actions；目录补缺口 / 档案完成度（流程参与人）
  const talentPeople = useMemo(() => {
    const people_actions = asArray(params.persons).map(item => {
      const report = unwrap(item.report);
      const readinessRaw = report.readiness_score ?? report.readiness;
      const readinessNum = readinessRaw == null || readinessRaw === '' ? null : Number(readinessRaw);
      return {
        person_id: String(item.personId || item.employeeId || ''),
        person_name: item.name || '',
        readiness: Number.isFinite(readinessNum) ? Math.min(100, Math.max(0, Math.round(readinessNum <= 1 ? readinessNum * 100 : readinessNum))) : null,
        summary: report.where_they_stand || report.summary || '',
        key_skill_gaps: asArray(report.key_skill_gaps || report.keySkillGaps),
        recommended_actions: asArray(report.recommended_actions || report.recommendedActions)
      };
    });
    const fromPanel = new Map(asArray(personDirectory).map(item => [String(item.id || item.personId || ''), item]));
    const directory = personAnalyses.map(item => {
      const id = String(item.person?.id || item.person?.employeeId || '');
      const panel = fromPanel.get(id) || {};
      return {
        id,
        name: item.person?.name || panel.name || '',
        summary: String(item.analysis?.summary || panel.summary || '').trim(),
        readiness: panel.readiness,
        profileCompletion: panel.profileCompletion ?? panel.profileCompletionPct ?? null,
        priorityGaps: Array.isArray(item.analysis?.priorityGaps) && item.analysis.priorityGaps.length ? item.analysis.priorityGaps : Array.isArray(panel.priorityGaps) ? panel.priorityGaps : []
      };
    });
    const fromActions = peopleFromRoleReportParams({ people_actions }, directory);
    return fromActions.length ? fromActions : peopleFromPersonAnalyses(personAnalyses);
  }, [params.persons, personAnalyses, personDirectory]);

  const impact = useMemo(() => buildApplyImpact({ formatMessage, position, talentMetrics: output?.talentMetrics }), [formatMessage, position, output?.talentMetrics]);

  return (
    <Tabs
      activeKey={tab}
      onChange={setTab}
      items={[
        {
          key: 'insights',
          label: formatMessage({ id: 'position.tabRoleInsights' }),
          children: (
            <RoleInsightsContent
              skill={skills}
              verdict={verdict}
              strategies={strategies}
              impact={impact}
              skillChange={skillChange}
              onOpenTalent={() => setTab('analyze')}
            />
          )
        },
        {
          key: 'analyze',
          label: formatMessage({ id: 'position.tabAnalyzeTalent' }),
          children: <RoleTalentActions people={talentPeople} actionMix={actionMix} detailDisabled />
        },
        {
          key: 'org',
          label: formatMessage({ id: 'position.tabOrgRedesign' }),
          children: position ? (
            <RoleOrgRedesign positionId={position.id} positionName={position.name || ''} />
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={tr('noPosition')} />
          )
        },
        {
          key: 'role',
          label: formatMessage({ id: 'position.tabRoleDetails' }),
          children: position ? <PositionInfoPanel data={position} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={tr('noPosition')} />
        }
      ]}
    />
  );
};

/** 岗位相似度：Role map（左关系图 + 右重叠详情） */
const RoleSimilarityResult = ({ output, input, tr }) => {
  const data = resultOf(output);
  const edges = asArray(data.edges);
  if (data.skipped && !edges.length) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={tr('similaritySkipped')} />;
  }
  if (!edges.length) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={tr('similarityEmpty')} />;
  }
  const sourceName =
    data.source_role_name ||
    data.sourceRoleName ||
    input?.params?.source?.role_name ||
    input?.params?.source?.roleName ||
    input?.params?.role_name ||
    '';
  return (
    <div className={style.similarity}>
      {data.computedAt ? (
        <Stats
          items={[
            [tr('similarityEdgeCount'), edges.length],
            [tr('computedAt'), formatTime(data.computedAt)]
          ]}
        />
      ) : null}
      <RoleSimilarityMap sourceName={sourceName} edges={edges} tr={tr} />
    </div>
  );
};

/** 人工阶段（确认 / 发布 / 发送 / 触发）：关键字段列表 */
const FieldsResult = ({ output, tr }) => {
  const via = output?.via ? tr(`via.${output.via}`) : null;
  const fields = [
    [tr('skippedAt'), formatTime(output?.skippedAt)],
    [tr('rejected'), output?.rejected ? tr('yes') : null],
    [tr('rejectedBy'), output?.rejected ? [output?.rejectedByName, output?.rejectedByEmail].filter(Boolean).join(' · ') || null : null],
    [tr('rejectComment'), output?.rejected ? output?.comment || '-' : null],
    [tr('rejectedAt'), formatTime(output?.rejectedAt)],
    [tr('confirmedBy'), [output?.confirmedByName, output?.confirmedByEmail].filter(Boolean).join(' · ') || null],
    [tr('confirmedAt'), formatTime(output?.confirmedAt)],
    [tr('via'), via],
    [tr('projectName'), output?.projectName],
    [tr('questions'), output?.questionnaireFields ? asArray(output.questionnaireFields).length : null],
    [tr('questionnaireVersion'), output?.questionnaireVersion ? `v${output.questionnaireVersion}` : null],
    [tr('deadline'), formatTime(output?.deadline)],
    [tr('sentAt'), formatTime(output?.sentAt)],
    [tr('recipients'), output?.recipients ? asArray(output.recipients).join('、') : null],
    [tr('triggeredAt'), formatTime(output?.triggeredAt)],
    [tr('appliedAt'), formatTime(output?.appliedAt)],
    [tr('taskCount'), output?.taskCount != null ? output.taskCount : null],
    [tr('strategyCount'), output?.strategyCount != null ? output.strategyCount : null],
    [tr('personCount'), output?.personCount != null ? output.personCount : null],
    [tr('outlookSummary'), output?.outlookSummary || null]
  ].filter(([, value]) => value !== null && value !== undefined && value !== '');
  return fields.length ? (
    <dl className={style.fields}>
      {fields.map(([label, value]) => (
        <div key={label} className={style.field}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  ) : (
    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />
  );
};

const RESULT_VIEWS = {
  draft: TaskListResult,
  revise: TaskListResult,
  manager_questionnaire: QuestionnaireResult,
  staff_questionnaire: QuestionnaireResult,
  reassess: ReassessResult,
  manager_answers: AnswersResult,
  answers: AnswersResult,
  reassess_answers: AnswersResult,
  assess: AssessResult,
  assess_update: AssessResult,
  recall: RecallResult,
  skills: SkillsResult,
  forecast: ForecastResult,
  person_reports: PersonReportResult,
  role_report: RoleReportResult,
  claims: ClaimsResult,
  manager_claims: ClaimsResult,
  manager_confirm: FieldsResult,
  staff_confirm: FieldsResult,
  reassess_confirm: FieldsResult,
  manager_publish: FieldsResult,
  staff_publish: FieldsResult,
  reassess_publish: FieldsResult,
  manager_send: FieldsResult,
  staff_send: FieldsResult,
  reassess_send: FieldsResult,
  await_persons: FieldsResult,
  role_apply: RoleApplyResult,
  role_similarity: RoleSimilarityResult
};

/** 只有关键字段的人工阶段不在页面内展开，仍可在「查看数据」里看 */
const INLINE_VIEWS = new Set([TaskListResult, QuestionnaireResult, ReassessResult, AnswersResult, AssessResult, RecallResult, SkillsResult, ForecastResult, PersonReportResult, RoleReportResult, ClaimsResult, RoleApplyResult, RoleSimilarityResult]);

export const hasStageResult = (stage, output) => Boolean(RESULT_VIEWS[stage] && output && typeof output === 'object');
export const hasInlineResult = stage => INLINE_VIEWS.has(RESULT_VIEWS[stage]);

/** 按阶段把产出渲染成可读的结果视图；没有专属视图的阶段由调用方回退到原始 JSON */
const StageResult = ({ stage, output, input, questionnaire, personName, personDirectory }) => {
  const tr = useResultText();
  const View = RESULT_VIEWS[stage];
  return (
    <div className={style.result}>
      <View output={output} input={input} questionnaire={questionnaire} tr={tr} personName={personName} personDirectory={personDirectory} />
    </div>
  );
};

/** 按阶段数据 id 取详情（含 output / input），由流程详情页提供 */
export const StageResultLoader = createContext(null);

/**
 * 页面内的阶段结果：整块可展开/收起；展开后用分段切换各阶段（默认最近产出）。
 * fanOut（个人报告）在顶栏只占「个人报告」一项，员工切换放在预览区内。
 * 详情按 id 缓存，轮询刷新时不重复请求。
 */
export const StageResultPanel = ({ t, stages, persons = [] }) => {
  const load = useContext(StageResultLoader);
  const personById = useMemo(() => {
    const map = new Map();
    asArray(persons).forEach(item => {
      const id = String(item?.id || item?.personId || '');
      if (id) {
        map.set(id, item);
      }
    });
    return map;
  }, [persons]);
  const list = useMemo(
    () =>
      (stages || []).flatMap(item => {
        // 只有个人报告（person_reports）带 people；写回岗位等绝不能走切人预览
        if (item.key === 'person_reports' && Array.isArray(item.results) && item.results.length) {
          return [
            {
              key: item.key,
              label: item.label,
              people: item.results,
              result: { id: item.results[0].id }
            }
          ];
        }
        return item.result ? [{ key: item.key, label: item.label, people: null, result: item.result }] : [];
      }),
    [stages]
  );
  const [open, setOpen] = useState(true);
  const [selectedKey, setSelectedKey] = useState(null);
  const selected = list.find(item => item.key === selectedKey) || list[list.length - 1];
  const id = selected?.result.id;
  const personReports = selected?.key === 'person_reports' && Array.isArray(selected?.people) && selected.people.length > 0;
  const personReportPeople = useMemo(() => {
    const fanOut = list.find(item => item.key === 'person_reports' && Array.isArray(item.people));
    return fanOut?.people || [];
  }, [list]);
  const cacheRef = useRef(new Map());
  const [loaded, setLoaded] = useState(0);
  const bump = useMemo(() => () => setLoaded(count => count + 1), []);

  // 岗位报告名单：补姓名 / 摘要 / 对齐 / 档案 / 最大技能缺口
  const personDirectory = useMemo(() => {
    return personReportPeople
      .map(item => {
        const personId = String(item.personId || '');
        const resultId = String(item.id || '');
        const detail = (resultId && cacheRef.current.get(resultId)) || null;
        const params = detail?.input?.params || {};
        const report = detail ? unwrap(detail.output) : {};
        const analysis = detail
          ? buildPersonAnalysis({
              report: detail.output,
              assess: params.assess,
              forecast: forecastFromParams(params)
            })
          : null;
        const readinessRaw = report.readiness_score ?? report.readiness;
        const readinessNum = readinessRaw == null || readinessRaw === '' ? null : Number(readinessRaw);
        const runPerson = personById.get(personId) || null;
        const profileRaw = runPerson?.profileCompletionPct ?? runPerson?.profileCompletionPercent ?? runPerson?.profileCompletion;
        const profileNum = profileRaw == null || profileRaw === '' ? null : Number(profileRaw);
        return {
          id: personId || resultId,
          name: item.personName || item.label || runPerson?.name || '',
          summary: String(analysis?.summary || '').trim(),
          readiness: Number.isFinite(readinessNum) ? Math.min(100, Math.max(0, Math.round(readinessNum <= 1 ? readinessNum * 100 : readinessNum))) : null,
          profileCompletion: Number.isFinite(profileNum) ? Math.min(100, Math.max(0, Math.round(profileNum))) : null,
          priorityGaps: Array.isArray(analysis?.priorityGaps) ? analysis.priorityGaps : []
        };
      })
      .filter(item => item.id);
    // loaded 用于个人报告详情入缓存后刷新摘要/缺口/对齐
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personReportPeople, loaded, personById]);

  useEffect(() => {
    if (!open || !id || !load || personReports || cacheRef.current.has(id)) {
      return;
    }
    load(id)
      .then(detail => {
        cacheRef.current.set(id, detail);
        setLoaded(count => count + 1);
      })
      .catch(notifyError);
  }, [open, id, load, personReports]);

  // 看岗位报告时预拉个人报告，补全「结果与行动」当前人摘要
  useEffect(() => {
    if (!open || selected?.key !== 'role_report' || !load || !personReportPeople.length) {
      return;
    }
    let cancelled = false;
    personReportPeople.forEach(item => {
      const resultId = item?.id != null ? String(item.id) : '';
      if (!resultId || cacheRef.current.has(resultId)) {
        return;
      }
      load(resultId)
        .then(detail => {
          if (cancelled) {
            return;
          }
          cacheRef.current.set(resultId, detail);
          bump();
        })
        .catch(notifyError);
    });
    return () => {
      cancelled = true;
    };
  }, [open, selected?.key, load, personReportPeople, bump]);

  if (!selected || !load) {
    return null;
  }
  const detail = cacheRef.current.get(id);
  return (
    <div className={classnames(style.panel, { [style.panelCollapsed]: !open })}>
      <div className={style.panelHead}>
        <button type="button" className={style.panelToggle} aria-expanded={open} onClick={() => setOpen(value => !value)}>
          <DownOutlined className={classnames(style.panelToggleIcon, { [style.panelToggleIconOpen]: open })} />
          <span className={style.panelTitle}>{t('result.title')}</span>
        </button>
        {open ? list.length > 1 ? <Segmented size="small" value={selected.key} onChange={setSelectedKey} options={list.map(item => ({ value: item.key, label: item.label }))} /> : <span className={style.muted}>{selected.label}</span> : null}
      </div>
      {open ? (
        <div className={style.panelBody}>
          {personReports ? (
            <PersonReportsResult people={selected.people} load={load} cacheRef={cacheRef} onCached={bump} />
          ) : detail ? (
            <StageResult stage={detail.stage} output={detail.output} input={detail.input} questionnaire={detail.questionnaire} personDirectory={personDirectory} />
          ) : (
            <Spin className={style.panelLoading} />
          )}
        </div>
      ) : null}
    </div>
  );
};

export default StageResult;
