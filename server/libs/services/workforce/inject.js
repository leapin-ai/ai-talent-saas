/** 平台注入：与 ReadinessRoleApply 同源写回 */
const { normalizeProfileCompletionPercent } = require('../../utils/profile-completion');
const { hasManagerIdentity, nextParticipatingManagerOptions } = require('../../utils/position-manager');

const normalizeProfileChecklist = list => {
  if (!Array.isArray(list)) {
    return null;
  }
  return list
    .filter(item => item && typeof item === 'object')
    .map(item => ({
      key: typeof item.key === 'string' ? item.key.trim().slice(0, 40) : '',
      label: typeof item.label === 'string' ? item.label.trim().slice(0, 40) : '',
      done: item.done === true
    }))
    .filter(item => item.key || item.label);
};

module.exports = ({ models, services, replaceTasks, listTasks, listStrategies, markAnalysisCompleted }) => {
  const injectReadiness = async (
    authenticatePayload,
    {
      positionId,
      skill,
      tasks,
      outlook,
      workforceStrategy,
      verdict,
      manager,
      persons = []
    } = {}
  ) => {
    const { tenantId } = authenticatePayload;
    const targetId = String(positionId || '').trim();
    if (!targetId) {
      throw new Error('岗位不能为空');
    }
    if (!Array.isArray(skill) || skill.length === 0) {
      throw new Error('请提供 skill');
    }
    if (!Array.isArray(tasks) || tasks.length === 0) {
      throw new Error('请提供 tasks');
    }

    const position = await models.position.findOne({ where: { id: targetId, tenantId } });
    if (!position) {
      throw new Error('未找到职位');
    }

    if (verdict && typeof verdict === 'object') {
      await position.update({ verdict });
      await position.reload();
    }

    await replaceTasks(authenticatePayload, {
      positionId: targetId,
      tasks,
      outlook: outlook && typeof outlook === 'object' ? outlook : undefined,
      workforceStrategy: Array.isArray(workforceStrategy) ? workforceStrategy : undefined,
      skill
    });

    await position.reload();
    let savedManager = null;
    if (hasManagerIdentity(manager)) {
      let managerName = String(manager.name || '').trim();
      let managerEmail = String(manager.email || '').trim();
      const managerEmployeeId = manager.employeeId != null && manager.employeeId !== '' ? String(manager.employeeId) : '';
      if (managerEmployeeId && models.employee) {
        const employee = await models.employee.findOne({ where: { id: managerEmployeeId, tenantId } });
        if (employee) {
          if (!managerName) {
            managerName = String(employee.name || employee.nameEn || '').trim();
          }
          if (!managerEmail) {
            managerEmail = String(employee.email || '').trim();
          }
        }
      }
      const prev = position.options && typeof position.options === 'object' ? position.options : {};
      const nextOptions = nextParticipatingManagerOptions(prev, {
        name: managerName,
        email: managerEmail,
        employeeId: managerEmployeeId
      });
      position.set('options', nextOptions);
      position.changed('options', true);
      await position.save();
      savedManager = {
        name: nextOptions.managerName,
        email: nextOptions.managerEmail || null,
        employeeId: nextOptions.managerEmployeeId,
        participated: true
      };
    }

    const employeeResults = [];
    const personList = Array.isArray(persons) ? persons : [];
    if (personList.length && services.position?.skillAnalysisSave) {
      for (const person of personList) {
        const employeeId = person?.employeeId != null && person.employeeId !== '' ? String(person.employeeId) : '';
        if (!employeeId) {
          continue;
        }
        try {
          const saved = await services.position.skillAnalysisSave(authenticatePayload, {
            positionId: targetId,
            employeeId,
            readiness: person.readiness,
            summary: person.summary,
            metrics: person.metrics,
            skills: person.skills,
            priorityGaps: person.priorityGaps,
            keySkillGaps: person.keySkillGaps,
            developmentPlan: person.developmentPlan,
            replaceReadiness: true
          });
          const profileCompletionPercent = normalizeProfileCompletionPercent(person.profileCompletionPercent);
          const profileCompletionChecklist = normalizeProfileChecklist(person.profileCompletionChecklist);
          if ((profileCompletionPercent != null || profileCompletionChecklist) && models.employee) {
            const employee = await models.employee.findOne({ where: { id: employeeId, tenantId } });
            if (employee) {
              if (profileCompletionPercent != null) {
                employee.profileCompletionPercent = profileCompletionPercent;
              }
              if (profileCompletionChecklist) {
                employee.profileCompletionChecklist = profileCompletionChecklist;
                employee.changed('profileCompletionChecklist', true);
              }
              await employee.save();
            }
          }
          employeeResults.push({
            employeeId,
            readiness: saved?.readiness ?? person.readiness ?? null,
            profileCompletionPercent: profileCompletionPercent ?? null,
            ok: true
          });
        } catch (error) {
          employeeResults.push({ employeeId, ok: false, message: error?.message || String(error) });
        }
      }
    }

    await position.reload();
    await markAnalysisCompleted(position);
    await position.reload();
    // 注入只落到「完成」，不发布。已发布的岗收回草稿，等用户自己点发布后再算相似度
    if (position.status === 'published') {
      await position.update({ status: 'draft' });
      await position.reload();
    }

    const listedTasks = await listTasks(authenticatePayload, { positionId: targetId });
    const strategies = await listStrategies(authenticatePayload, { positionId: targetId });
    await position.reload();
    return {
      positionId: targetId,
      status: position.status,
      assessmentStatus: position.assessmentStatus,
      changeMagnitude: position.changeMagnitude,
      skillCount: Array.isArray(position.skill) ? position.skill.length : 0,
      taskCount: Array.isArray(listedTasks?.pageData) ? listedTasks.pageData.length : 0,
      workforceStrategyCount: Array.isArray(strategies) ? strategies.length : 0,
      manager: savedManager,
      employees: employeeResults
    };
  };

  return {
    injectReadiness
  };
};
