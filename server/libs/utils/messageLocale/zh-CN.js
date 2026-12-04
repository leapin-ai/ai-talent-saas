/** 就绪度发信主题（readinessSend / readinessConfirm 专用） */
module.exports = {
  readinessQuestionnaireSubject: ({ companyName, count, isManager }) => {
    const prefix = companyName ? `${companyName} ` : '';
    const title = isManager ? 'AI 时代岗位任务与影响评估（经理卷）' : 'AI 时代岗位任务与影响评估（员工卷）';
    return `${prefix}${title}${count > 1 ? `（${count} 个岗位）` : ''}`;
  },
  readinessReassessSubject: ({ companyName, names }) => {
    const prefix = companyName ? `${companyName} ` : '';
    const list = (Array.isArray(names) ? names : []).map(name => String(name || '').trim()).filter(Boolean);
    if (list.length === 1) {
      return `${prefix}邀请您参与【${list[0]}】补充影响评估`;
    }
    if (list.length > 1) {
      return `${prefix}邀请您参与补充影响评估（${list.length} 个岗位）`;
    }
    return `${prefix}邀请您参与补充影响评估`;
  },
  readinessConfirmSubject: ({ companyName, names, isManager }) => {
    const prefix = companyName ? `${companyName} ` : '';
    const title = isManager ? '请确认【经理端】岗位任务与 AI 影响评估问卷' : '请确认【员工端】岗位任务与 AI 影响评估问卷';
    const list = Array.isArray(names) ? names : [];
    const suffix = list.length > 1 ? `（${list.length}）` : list[0] ? `：${list[0]}` : '';
    return `${prefix}${title}${suffix}`;
  }
};
