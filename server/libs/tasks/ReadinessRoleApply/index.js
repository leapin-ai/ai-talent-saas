/**
 * Readiness 写回岗位：把 forecast / role_report 落到 position（任务、outlook、策略、经理），
 * 并把各参与人的 person_reports + assess 写成 skillAnalysis。
 * input.params = { positionId, forecast, role_report, manager, persons[] }
 */
const { buildPersonAnalysis, buildPositionOutlook, buildPositionTasks, buildRolePreview, buildRoleSkills, buildRoleStrategies } = require('../../utils/readiness-report-map');

const runner = async (fastify, options, { task, log }) => {
  const { params = {}, tenantId } = task.input || {};
  const { positionId, forecast, role_report: roleReport, manager = null, persons = [] } = params;
  const { services } = fastify.project;

  const step = async (message, data) => log({ message, data });
  const fail = async message => {
    await step('写回失败', { error: message });
    throw new Error(message);
  };

  if (!tenantId) {
    await fail('写回任务缺少 tenantId');
  }
  if (!positionId) {
    await fail('流程未关联岗位，无法写回 Role');
  }
  if (!forecast || !roleReport) {
    await fail('缺少 forecast 或 role_report，无法写回');
  }

  const auth = { tenantId };
  const roleSkills = buildRoleSkills(forecast);
  const tasks = buildPositionTasks(forecast);
  const outlook = buildPositionOutlook(roleReport);
  const workforceStrategy = buildRoleStrategies(roleReport);

  await step('写回岗位任务与洞察', {
    positionId,
    taskCount: tasks.length,
    strategyCount: workforceStrategy.length,
    impactScore: outlook.impactScore,
    tasksWithValueInvestment: tasks.filter(item => item?.detail?.value != null && item?.detail?.investment != null).length
  });

  await services.workforce.replaceTasks(auth, {
    positionId: String(positionId),
    tasks,
    outlook,
    workforceStrategy,
    skill: roleSkills
  });

  // AnalyzeTalent 经理条读 position.options.managerName（组织树无 leader 时回退）
  const managerName = String(manager?.name || '').trim();
  if (managerName) {
    try {
      const pos = await services.position.detail(auth, { id: String(positionId) });
      const prev = pos.options && typeof pos.options === 'object' ? pos.options : {};
      const nextOptions = Object.assign({}, prev, { managerName });
      const managerEmail = String(manager?.email || '').trim();
      if (managerEmail) {
        nextOptions.managerEmail = managerEmail;
      }
      if (manager?.employeeId != null && manager.employeeId !== '') {
        nextOptions.managerEmployeeId = String(manager.employeeId);
      }
      // 真实流程的参与态看邀请/答卷，不用注入时的已参与标记
      delete nextOptions.managerParticipated;
      pos.set('options', nextOptions);
      pos.changed('options', true);
      await pos.save();
      await step('写回岗位经理', {
        managerName,
        managerEmail: managerEmail || null,
        managerEmployeeId: nextOptions.managerEmployeeId || null
      });
    } catch (e) {
      await step('写回岗位经理失败', { error: e.message || String(e) });
    }
  }

  const personResults = [];
  const personAnalyses = [];
  for (const person of persons) {
    if (!person?.employeeId) {
      continue;
    }
    const analysis = buildPersonAnalysis({
      report: person.report,
      assess: person.assess,
      forecast
    });
    await services.position.skillAnalysisSave(auth, {
      positionId: String(positionId),
      employeeId: String(person.employeeId),
      readiness: analysis.readiness,
      summary: analysis.summary,
      metrics: analysis.metrics,
      skills: analysis.skills,
      priorityGaps: analysis.priorityGaps,
      keySkillGaps: analysis.keySkillGaps,
      developmentPlan: analysis.developmentPlan,
      replaceReadiness: true
    });
    personResults.push({
      personId: person.personId,
      employeeId: String(person.employeeId),
      name: person.name || '',
      readiness: analysis.readiness,
      skillCount: analysis.skills.length
    });
    personAnalyses.push({
      person: {
        id: person.personId,
        employeeId: String(person.employeeId),
        name: person.name || ''
      },
      analysis
    });
    await step('写回个人就绪度', {
      employeeId: String(person.employeeId),
      name: person.name,
      readiness: analysis.readiness
    });
  }

  // 写回后：分析完成 + 职位保持草稿，须人工「任务发布」后才变为已发布
  try {
    const pos = await services.position.detail(auth, { id: String(positionId) });
    if (services.workforce?.markAnalysisCompleted) {
      await services.workforce.markAnalysisCompleted(pos);
    } else if (pos?.assessmentStatus !== 'completed') {
      await pos.update({ assessmentStatus: 'completed' });
    }
    await pos.reload();
    if (pos.status !== 'draft') {
      await pos.update({ status: 'draft' });
    }
    await step('岗位评估完成并置为草稿', { positionId, assessmentStatus: 'completed', status: 'draft' });
  } catch (e) {
    await step('更新岗位完成状态失败', { error: e.message || String(e) });
  }

  // 写回后取岗位快照 + 落库任务：阶段结果洞察与租户 RoleInsights 同源（tasks + skill 回填）
  let position = null;
  let storedTasks = [];
  let talentMetrics = null;
  try {
    const row = await services.position.detail(auth, { id: String(positionId) });
    position = row?.toJSON ? row.toJSON() : row;
  } catch (e) {
    await step('读取岗位快照失败', { error: e.message || String(e) });
  }
  try {
    const listed = await services.workforce.listTasks(auth, { positionId: String(positionId) });
    storedTasks = Array.isArray(listed?.pageData) ? listed.pageData : Array.isArray(listed) ? listed : [];
  } catch (e) {
    await step('读取岗位任务失败', { error: e.message || String(e) });
    storedTasks = tasks;
  }
  try {
    const listed = await services.employee.list(auth, {
      positionId: String(positionId),
      currentPage: 1,
      perPage: 1,
      filter: { withTalentAnalysis: true }
    });
    talentMetrics = listed?.talentMetrics || null;
  } catch (e) {
    await step('读取人才指标失败', { error: e.message || String(e) });
  }

  const roleManager =
    talentMetrics && Object.prototype.hasOwnProperty.call(talentMetrics, 'roleManager')
      ? talentMetrics.roleManager || null
      : managerName
        ? {
            name: managerName,
            status: 'pending',
            employeeId: manager?.employeeId != null && manager.employeeId !== '' ? String(manager.employeeId) : null
          }
        : null;

  return {
    appliedAt: new Date().toISOString(),
    positionId: String(positionId),
    taskCount: storedTasks.length || tasks.length,
    strategyCount: workforceStrategy.length,
    outlookSummary: outlook.summary || '',
    personCount: personResults.length,
    persons: personResults,
    // 阶段结果展示：洞察 / 人员 / 详情（与租户岗位详情同结构）
    role: buildRolePreview({ report: roleReport, forecast }),
    personAnalyses,
    position,
    tasks: storedTasks,
    talentMetrics,
    roleManager
  };
};

module.exports = runner;
