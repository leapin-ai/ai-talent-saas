export const STAGES = ['applied', 'screening', 'ai_interview', 'interview', 'offer', 'hired', 'archived'];

export const FILTER_STAGES = STAGES.filter(stage => stage !== 'screening');

export const boardStageOf = stage => (stage === 'screening' ? 'applied' : stage);

export const screeningActionsOf = (rules = {}) => {
  const raw = rules && typeof rules === 'object' ? rules : {};
  if (!Object.prototype.hasOwnProperty.call(raw, 'passToAi') && !Object.prototype.hasOwnProperty.call(raw, 'failArchive') && Object.prototype.hasOwnProperty.call(raw, 'autoAdvance')) {
    return { passToAi: raw.autoAdvance !== false, failArchive: raw.autoAdvance !== false };
  }
  return { passToAi: raw.passToAi === true, failArchive: raw.failArchive !== false };
};

export const canMoveStage = (from, to, pipeline) => {
  if (!STAGES.includes(to) || to === 'screening' || boardStageOf(from) === to) {
    return false;
  }
  const fromStage = boardStageOf(from);
  if (to === 'archived') {
    return fromStage !== 'hired' && fromStage !== 'archived';
  }
  if (fromStage === 'hired') {
    return false;
  }
  const order = pipelineStages(pipeline);
  if (fromStage === 'archived') {
    return order.includes(to);
  }
  const fromIndex = order.indexOf(fromStage);
  const toIndex = order.indexOf(to);
  return fromIndex >= 0 && toIndex > fromIndex;
};

export const pipelineStages = (pipeline = {}) => {
  const config = Object.assign({ screening: true, aiInterview: true, interview: true, offer: true, hired: true }, pipeline || {});
  const order = ['applied'];
  if (config.aiInterview) order.push('ai_interview');
  if (config.interview) order.push('interview');
  if (config.offer) order.push('offer');
  if (config.hired) order.push('hired');
  return order;
};

export const STAGE_LABEL = {
  applied: 'applied',
  screening: 'stageScreening',
  ai_interview: 'aiInterview',
  interview: 'interview',
  offer: 'offer',
  hired: 'hired',
  archived: 'archived'
};

export const JOB_STATUSES = ['draft', 'active', 'closed'];

export const jobStatusText = (formatMessage, status) => (JOB_STATUSES.includes(status) ? formatMessage({ id: status }) : '-');

export const stageText = (formatMessage, stage) => {
  const key = STAGE_LABEL[boardStageOf(stage)];
  return key ? formatMessage({ id: key }) : '-';
};

export const filterValueOf = value => (value && typeof value === 'object' ? value.value : value);

export const BIZ_UNIT_FILTER = (value, getFilterValue) => ({ filter: getFilterValue(value) });

export const statusTone = status => {
  if (status === 'active') return 'success';
  if (status === 'draft') return 'warning';
  return 'default';
};

export const fileIdOf = value => {
  if (!value) {
    return '';
  }
  if (typeof value === 'string' || typeof value === 'number') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return fileIdOf(value[0]);
  }
  return String(value.id || value.fileId || value.value || '');
};

export const optionList = (page, labelKeys = ['name', 'title']) =>
  (page?.pageData || page?.list || (Array.isArray(page) ? page : [])).map(item => ({
    value: String(item.id),
    label: labelKeys.map(key => item[key]).find(Boolean) || String(item.id)
  }));

export const jobFormData = job => {
  if (!job) {
    return {
      screening: true,
      aiInterview: true,
      interview: true,
      offer: true,
      hired: true,
      passToAi: false,
      failArchive: true,
      language: 'zh-CN',
      answerOrder: 'video',
      abilitySoft: 40,
      abilityHard: 40,
      abilityOral: 20,
      autoSendPersonalReport: false,
      ownerDigest: false,
      offerEnabled: true,
      hiredEnabled: true
    };
  }
  return {
    name: job.name,
    department: job.department,
    location: job.location,
    ownerName: job.ownerName,
    ownerEmail: job.ownerEmail,
    jd: job.jd,
    deadline: job.deadline,
    screening: job.pipelineConfig?.screening !== false,
    aiInterview: job.pipelineConfig?.aiInterview !== false,
    interview: job.pipelineConfig?.interview !== false,
    offer: job.pipelineConfig?.offer !== false,
    hired: job.pipelineConfig?.hired !== false,
    minYears: job.screeningRules?.minYears || 0,
    keywords: (job.screeningRules?.requiredKeywords || []).join(', '),
    education: job.screeningRules?.education || '',
    passToAi: screeningActionsOf(job.screeningRules).passToAi,
    failArchive: screeningActionsOf(job.screeningRules).failArchive,
    questionModelId: job.aiInterview?.questionModelId || '',
    digitalId: job.aiInterview?.digitalId || '',
    language: job.aiInterview?.language || 'zh-CN',
    answerOrder: job.aiInterview?.answerOrder || 'video',
    abilitySoft: job.aiInterview?.abilityMix?.soft ?? 40,
    abilityHard: job.aiInterview?.abilityMix?.hard ?? 40,
    abilityOral: job.aiInterview?.abilityMix?.oral ?? 20,
    autoSendPersonalReport: !!job.aiInterview?.autoSendPersonalReport,
    ownerDigest: !!job.aiInterview?.ownerDigest,
    humanSubject: job.humanInterview?.subject || '',
    humanHtml: job.humanInterview?.html || '',
    offerEnabled: job.offerHired?.offerEnabled !== false,
    hiredEnabled: job.offerHired?.hiredEnabled !== false
  };
};

export const jobPayloadOf = (values, id) => {
  const keywords = String(values.keywords || '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
  return {
    id,
    name: values.name,
    department: values.department,
    location: values.location,
    ownerName: values.ownerName,
    ownerEmail: values.ownerEmail,
    jd: values.jd,
    deadline: values.deadline,
    pipelineConfig: {
      screening: values.screening !== false,
      aiInterview: values.aiInterview !== false,
      interview: values.interview !== false,
      offer: values.offer !== false,
      hired: values.hired !== false
    },
    screeningRules: {
      enabled: values.screening !== false,
      minYears: Number(values.minYears) || 0,
      requiredKeywords: keywords,
      education: values.education || '',
      passToAi: !!values.passToAi,
      failArchive: values.failArchive !== false
    },
    aiInterview: {
      questionModelId: values.questionModelId,
      digitalId: values.digitalId,
      language: values.language || 'zh-CN',
      answerOrder: values.answerOrder || 'video',
      abilityMix: {
        soft: Number(values.abilitySoft) || 0,
        hard: Number(values.abilityHard) || 0,
        oral: Number(values.abilityOral) || 0
      },
      autoSendPersonalReport: !!values.autoSendPersonalReport,
      ownerDigest: !!values.ownerDigest
    },
    humanInterview: {
      enabled: values.interview !== false,
      subject: values.humanSubject,
      html: values.humanHtml
    },
    offerHired: {
      offerEnabled: values.offerEnabled !== false,
      hiredEnabled: values.hiredEnabled !== false
    }
  };
};
