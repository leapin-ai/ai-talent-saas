/** Readiness mail subjects (readinessSend / readinessConfirm only) */
module.exports = {
  readinessQuestionnaireSubject: ({ companyName, count, isManager }) => {
    const prefix = companyName ? `${companyName} ` : '';
    const title = isManager ? 'AI-era Role Task & Impact Assessment (Manager)' : 'AI-era Role Task & Impact Assessment (Employee)';
    return `${prefix}${title}${count > 1 ? ` (${count} roles)` : ''}`;
  },
  readinessReassessSubject: ({ companyName, names }) => {
    const prefix = companyName ? `${companyName} ` : '';
    const list = (Array.isArray(names) ? names : []).map(name => String(name || '').trim()).filter(Boolean);
    if (list.length === 1) {
      return `${prefix}You are invited to a follow-up impact assessment for [${list[0]}]`;
    }
    if (list.length > 1) {
      return `${prefix}You are invited to a follow-up impact assessment (${list.length} roles)`;
    }
    return `${prefix}You are invited to a follow-up impact assessment`;
  },
  readinessConfirmSubject: ({ companyName, names, isManager }) => {
    const prefix = companyName ? `${companyName} ` : '';
    const title = isManager ? 'Please confirm the Manager Role Task & AI Impact Assessment' : 'Please confirm the Employee Role Task & AI Impact Assessment';
    const list = Array.isArray(names) ? names : [];
    const suffix = list.length > 1 ? ` (${list.length})` : list[0] ? `: ${list[0]}` : '';
    return `${prefix}${title}${suffix}`;
  }
};
