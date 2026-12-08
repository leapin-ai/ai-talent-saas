const { normalizeProfileCompletionPercent } = require('../../utils/profile-completion');


/** 档案完整度与从员工档案播种证据 */
module.exports = ({ models, services, Op, fastify }) => {
  const checklistItem = (key, label, done) => ({ key, label, done: !!done });

  const hasText = value => {
    if (typeof value === 'string') {
      return value.trim().length > 0;
    }
    if (value && typeof value === 'object') {
      const number = value.number ?? value.phone ?? value.value ?? value.email;
      return number != null && String(number).trim().length > 0;
    }
    return false;
  };

  const hasContent = value => {
    if (Array.isArray(value)) {
      return value.some(item => hasContent(item) || hasText(item));
    }
    if (value && typeof value === 'object') {
      return Object.values(value).some(item => hasContent(item) || hasText(item) || (typeof item === 'number' && Number.isFinite(item)));
    }
    return hasText(value) || (typeof value === 'number' && Number.isFinite(value));
  };

  /**
   * 按审核草稿与员工现有数据估算档案完成度（纯计算，不落库）。
   * 五项等权：基础信息、简历、填写信息、AI 面试、就绪度。（成长建议已下线，不计入）
   */
  const computeProfileCompletion = ({ employee = {}, assessment } = {}) => {
    const review = assessment?.reviewData && typeof assessment.reviewData === 'object' ? assessment.reviewData : {};
    const reviewEmployee = review.employee && typeof review.employee === 'object' ? review.employee : {};
    const reviewProfile = review.profile && typeof review.profile === 'object' ? review.profile : {};
    const profileData = assessment?.profileData && typeof assessment.profileData === 'object' ? assessment.profileData : {};
    const interview = assessment?.interviewData && typeof assessment.interviewData === 'object' ? assessment.interviewData : {};
    const resumes = employee.resumes || profileData.resumes || [];
    const skillAnalysis = review.skillAnalysis && typeof review.skillAnalysis === 'object' ? review.skillAnalysis : {};

    const hasBasic = hasText(reviewEmployee.name || employee.name) && (hasText(reviewEmployee.phone) || hasContent(reviewEmployee.phone) || hasText(reviewEmployee.email) || hasText(employee.phone) || hasText(employee.email));
    const hasCv = (Array.isArray(resumes) && resumes.length > 0) || !!employee.currentResumeId || hasContent(profileData.resumeParsed);
    const hasSubmittedInfo =
      hasText(reviewEmployee.description) || hasText(reviewEmployee.city) || hasText(reviewEmployee.college) || hasText(reviewEmployee.major) || hasContent(reviewProfile.skills) || hasContent(reviewProfile.intentionPosition);
    const hasInterview = !!(interview.interviewId || hasContent(interview.answers) || hasContent(interview.questionnaire) || (Array.isArray(interview.history) && interview.history.length > 0) || assessment?.clientUserId);
    const hasReadiness = skillAnalysis.readiness != null && skillAnalysis.readiness !== '' && Number.isFinite(Number(skillAnalysis.readiness));

    const checklist = [
      checklistItem('basic', '基础信息', hasBasic),
      checklistItem('cv', '简历', hasCv),
      checklistItem('submitted', '填写信息', hasSubmittedInfo),
      checklistItem('ai_interview', 'AI 面试', hasInterview),
      checklistItem('readiness', '就绪度', hasReadiness)
    ];
    const done = checklist.filter(item => item.done).length;
    const percent = Math.round((done / checklist.length) * 100);
    return { percent, checklist };
  };

  /**
   * 完善档案生成审核结束 / 审核通过后落库档案完成度。
   * reviewData.profileCompletionPercent 为审核人填写（或导入）的值时优先采用，否则按五项规则计算。
   */
  const recomputeProfileCompletion = async ({ tenantId, employeeId, assessment } = {}) => {
    const employee = await models.employee.findOne({
      where: { id: employeeId, tenantId },
      include: [models.profile]
    });
    if (!employee) {
      return null;
    }
    const { percent: estimated, checklist } = computeProfileCompletion({ employee, assessment });
    const override = normalizeProfileCompletionPercent(assessment?.reviewData?.profileCompletionPercent);
    const percent = override != null ? override : estimated;
    employee.profileCompletionPercent = percent;
    employee.profileCompletionChecklist = checklist;
    employee.changed('profileCompletionChecklist', true);
    await employee.save();
    return { percent, checklist };
  };

  const seedEvidenceFromEmployee = async ({ tenantId, employee, assessment }) => {
    if (!employee) {
      return;
    }
    const existing = await models.evidenceItem.count({ where: { tenantId, employeeId: employee.id } });
    if (existing > 0) {
      return;
    }
    const creates = [];
    const resumes = Array.isArray(assessment?.profileData?.resumes) ? assessment.profileData.resumes : [];
    resumes.forEach(file => {
      creates.push({
        tenantId,
        employeeId: employee.id,
        sourceType: 'cv',
        title: file.filename || file.name || 'CV',
        summary: '',
        fileId: file.id || file.fileId || null,
        capturedAt: new Date()
      });
    });
    if (assessment?.clientUserId) {
      creates.push({
        tenantId,
        employeeId: employee.id,
        sourceType: 'ai_interview',
        title: 'AI Interview',
        summary: '',
        uri: String(assessment.clientUserId),
        capturedAt: new Date()
      });
    }
    if (creates.length) {
      await models.evidenceItem.bulkCreate(creates);
    }
  };

  const REPORT_REASONS = ['level_too_low', 'level_too_high', 'evidence_incorrect', 'requirement_incorrect', 'other'];
  const ISSUE_STATUSES = ['open', 'resolved', 'closed'];

  return {
    computeProfileCompletion,
    recomputeProfileCompletion,
    seedEvidenceFromEmployee
  };
};
