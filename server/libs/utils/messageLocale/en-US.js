/** Readiness mail subjects (readinessSend / readinessConfirm only) */
module.exports = {
  readinessQuestionnaireSubject: ({ companyName, count, isManager }) => {
    const prefix = companyName ? `${companyName} ` : '';
    const title = isManager ? 'AI-era Role Task & Impact Assessment (Manager)' : 'AI-era Role Task & Impact Assessment (Employee)';
    return `${prefix}${title}${count > 1 ? ` (${count} roles)` : ''}`;
  },
  readinessConfirmSubject: ({ companyName, names, isManager }) => {
    const prefix = companyName ? `${companyName} ` : '';
    const title = isManager ? 'Please confirm the Manager Role Task & AI Impact Assessment' : 'Please confirm the Employee Role Task & AI Impact Assessment';
    const list = Array.isArray(names) ? names : [];
    const suffix = list.length > 1 ? ` (${list.length})` : list[0] ? `: ${list[0]}` : '';
    return `${prefix}${title}${suffix}`;
  }
};
