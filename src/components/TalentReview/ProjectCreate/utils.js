import dayjs from 'dayjs';
import { getDefaultCellMap } from '../constants';
import zhCN from '../locale/zh-CN';
import enUS from '../locale/en-US';

let seed = 0;
export const uid = prefix => `${prefix}_${Date.now().toString(36)}_${(seed++).toString(36)}`;

export const createDimension = () => ({ key: uid('dim'), type: undefined, modelId: undefined, modelName: '', selected: {} });

const CHOICE_TYPES = ['RadioGroup', 'CheckboxGroup'];
export const isChoiceQuestion = type => CHOICE_TYPES.includes(type);

/** 题目卡片默认展示策略：报告默认关；单选/多选默认进人才画像概览 */
export const createQuestion = () => ({
  key: uid('q'),
  title: '',
  type: 'RadioGroup',
  required: true,
  options: [],
  showInReport: false,
  reportTitle: '',
  showInDensity: true
});

/** 对象信息默认勾选项；optionIds 在运行时按语言包解析 */
export const DEFAULT_OBJECT_PRESETS = [
  {
    id: 'age',
    titleId: 'presetAge',
    type: 'RadioGroup',
    optionIds: ['presetAgeOpt1', 'presetAgeOpt2', 'presetAgeOpt3', 'presetAgeOpt4', 'presetAgeOpt5', 'presetAgeOpt6', 'presetAgeOpt7']
  },
  {
    id: 'education',
    titleId: 'presetEducation',
    type: 'RadioGroup',
    optionIds: ['presetEducationOpt1', 'presetEducationOpt2', 'presetEducationOpt3', 'presetEducationOpt4', 'presetEducationOpt5']
  },
  {
    id: 'workYears',
    titleId: 'presetWorkYears',
    type: 'RadioGroup',
    optionIds: ['presetYearsOpt1', 'presetYearsOpt2', 'presetYearsOpt3', 'presetYearsOpt4', 'presetYearsOpt5']
  },
  {
    id: 'tenure',
    titleId: 'presetTenure',
    type: 'RadioGroup',
    optionIds: ['presetYearsOpt1', 'presetYearsOpt2', 'presetYearsOpt3', 'presetYearsOpt4', 'presetYearsOpt5']
  },
  { id: 'level', titleId: 'presetLevel', type: 'TextArea', optionIds: [] },
  { id: 'salary', titleId: 'presetSalary', type: 'TextArea', optionIds: [] }
];

const messagePack = locale =>
  String(locale || '')
    .toLowerCase()
    .startsWith('en')
    ? enUS
    : zhCN;

export const translateMessage = (locale, id) => messagePack(locale)[id] || id;

export const buildPresetQuestion = (preset, locale) => {
  const type = preset.type || 'TextArea';
  return {
    key: uid('q'),
    presetId: preset.id,
    titleId: preset.titleId,
    optionIds: preset.optionIds || [],
    title: translateMessage(locale, preset.titleId),
    type,
    required: true,
    options: (preset.optionIds || []).map(optionId => translateMessage(locale, optionId)),
    showInReport: false,
    reportTitle: '',
    showInDensity: isChoiceQuestion(type)
  };
};

/** 未手工改过的预设题按当前语言刷新标题/选项 */
export const localizeQuestions = (questions, locale) =>
  (questions || []).map(question => {
    const preset = DEFAULT_OBJECT_PRESETS.find(item => item.id === question.presetId);
    if (!preset || question.optionsCustomized) {
      return question;
    }
    return Object.assign({}, question, {
      titleId: preset.titleId,
      optionIds: preset.optionIds || [],
      title: translateMessage(locale, preset.titleId),
      options: (preset.optionIds || []).map(optionId => translateMessage(locale, optionId))
    });
  });

export const initialValue = () => ({
  info: {},
  digitalId: undefined,
  modelId: undefined,
  modelName: '',
  questions: [],
  dimensions: [createDimension()],
  groupOrder: [],
  performance: { enable: true, scoreScale: 100 },
  assessment: {
    enableManualScore: false,
    ai: 50,
    manual: 50,
    superior: 50,
    peer: 50,
    hr: 0,
    gridType: 9,
    nineSquareGrid: {}
  }
});

export const UNGROUPED = '__ungrouped__';

/** 题目所属模型分组：选题面板与编辑回填共用，保证预览按同一 groupName 聚合 */
export const questionGroup = (question, model, ungroupedLabel) => {
  const group = (question?.groups || [])[0];
  const code = !group ? UNGROUPED : typeof group === 'object' ? group.code || group.name || UNGROUPED : group;
  const fallback = group && typeof group === 'object' ? group.name : undefined;
  const name = (model?.groups || []).find(item => item.code === code)?.name || fallback || (code === UNGROUPED ? ungroupedLabel : code);
  return { code, name };
};

const QUESTION_TYPE_VALUES = ['RadioGroup', 'CheckboxGroup', 'TextArea'];

/** 读取 questionnaireResult 中某类字段 code 列表；未配置返回 null（与空数组区分，便于走默认） */
const pickResultFieldCodes = (questionnaireResult, key) => {
  if (!questionnaireResult || typeof questionnaireResult !== 'object') {
    return null;
  }
  if (Array.isArray(questionnaireResult[key])) {
    return questionnaireResult[key].map(String);
  }
  if (Array.isArray(questionnaireResult.fields)) {
    return questionnaireResult.fields.map(String);
  }
  return null;
};

const pickResultFieldTitleMap = (questionnaireResult, key) => {
  const titles = questionnaireResult?.[key];
  if (!titles || typeof titles !== 'object' || Array.isArray(titles)) {
    return {};
  }
  return titles;
};

/** 问卷 schema → 对象信息题目卡片；含卡片无法表达的结构（多分组、其它字段类型）时返回 null，编辑时保持原问卷不动 */
export const questionnaireToQuestions = (questionnaire, questionnaireResult) => {
  if (!questionnaire?.enabled) return [];
  const blocks = questionnaire.schema?.blocks || [];
  if (blocks.length > 1 || blocks.some(block => block.kind !== 'formInfo')) return null;
  const list = blocks[0]?.list || [];
  if (list.some(field => !QUESTION_TYPE_VALUES.includes(field.type))) return null;
  const reportFields = pickResultFieldCodes(questionnaireResult, 'reportFields');
  const densityFields = pickResultFieldCodes(questionnaireResult, 'densityFields');
  const reportTitles = pickResultFieldTitleMap(questionnaireResult, 'reportFieldTitles');
  return list.map(field => {
    const code = field.name != null ? String(field.name) : '';
    const choice = isChoiceQuestion(field.type);
    return {
      key: field.id || uid('q'),
      title: field.label || '',
      type: field.type,
      required: /\bREQ\b/.test(field.rule || ''),
      options: (field.props?.options || []).map(item => (typeof item === 'object' ? item.label : item)).filter(Boolean),
      showInReport: reportFields ? reportFields.includes(code) : false,
      reportTitle: typeof reportTitles[code] === 'string' ? reportTitles[code] : '',
      // 未配置过结果展示时，单选/多选默认进入人才画像概览
      showInDensity: choice ? (densityFields ? densityFields.includes(code) : true) : false
    };
  });
};

const toPercent = (value, fallback) => Math.round(Number(value == null ? fallback : value) * 100);

const modelSettingOf = model => model?.setting || model?.options?.setting || {};

/**
 * 题库模型 setting → 盘点设置表单默认值（与 projectToValue 权重换算一致）。
 * 选模型 / 进入评估步时载入，避免一直停在 initialValue 硬编码。
 */
export const modelToAssessmentFields = model => {
  const setting = modelSettingOf(model);
  const nineSquareGrid = setting.nineSquareGrid || {};
  const { type: gridType, ...gridCells } = nineSquareGrid;
  const enableManualScore =
    setting.enableManualScore != null ? !!setting.enableManualScore : !!(setting.scoreSourceWeight && Number(setting.scoreSourceWeight.manual) > 0);
  return {
    performance: {
      enable: setting.enablePerformance !== false,
      scoreScale: Number(setting.scoreScale) === 5 ? 5 : 100
    },
    assessment: {
      enableManualScore,
      ai: toPercent(setting.scoreSourceWeight?.ai, enableManualScore ? 0.5 : 1),
      manual: toPercent(setting.scoreSourceWeight?.manual, enableManualScore ? 0.5 : 0),
      superior: toPercent(setting.manualRoleWeight?.superior, 0.5),
      peer: toPercent(setting.manualRoleWeight?.peer, 0.5),
      hr: toPercent(setting.manualRoleWeight?.hr, 0),
      gridType: Number(gridType) === 4 ? 4 : 9,
      nineSquareGrid: gridCells
    },
    assessmentAppliedFromModelId: model?.id != null ? String(model.id) : undefined
  };
};

/** 把模型盘点设置合并进向导 value；保留已选绩效文件 */
export const applyModelAssessmentToValue = (current, model) => {
  if (!model) {
    return current;
  }
  const fields = modelToAssessmentFields(model);
  return Object.assign({}, current, {
    performance: Object.assign({}, current.performance || {}, fields.performance),
    assessment: fields.assessment,
    assessmentAppliedFromModelId: fields.assessmentAppliedFromModelId
  });
};

/** 项目详情 → 向导表单值（编辑回填）；models 用于还原题目分组名 */
export const projectToValue = (project, { models = [], ungroupedLabel } = {}) => {
  const setting = project.setting || {};
  const rows = [...(project.projectQuestions || [])].sort((a, b) => (a.index || 0) - (b.index || 0));
  const dimensionList = (setting.dimensions || []).filter(item => item?.type);
  const groupOrder = [];
  const dimensions = dimensionList.map(dim => {
    const model = models.find(item => String(item.id) === String(dim.questionModelId));
    const selected = {};
    rows.forEach(row => {
      const types = row.options?.projectDimension;
      if (Array.isArray(types) ? !types.includes(dim.type) : dimensionList.length > 1) return;
      const question = row.questionDigital?.question || {};
      const groupName = questionGroup(question, model, ungroupedLabel).name;
      selected[String(row.questionDigitalId)] = { title: question.title || row.questionDigital?.title || '', answerType: question.answerType, groupName };
      const key = groupName || UNGROUPED;
      if (!groupOrder.includes(key)) groupOrder.push(key);
    });
    return { key: uid('dim'), type: dim.type, modelId: dim.questionModelId ? String(dim.questionModelId) : undefined, modelName: dim.questionModelName || model?.name || '', selected };
  });
  const questions = questionnaireToQuestions(setting.questionnaire, setting.questionnaireResult);
  const nineSquareGrid = setting.nineSquareGrid || {};
  const { type: gridType, ...gridCells } = nineSquareGrid;
  const modelId = dimensions[0]?.modelId;
  return {
    info: {
      name: project.name,
      period: project.startTime && project.endTime ? [dayjs(project.startTime), dayjs(project.endTime)] : undefined,
      reviewPeriod:
        setting.options?.reviewPeriod?.startTime && setting.options?.reviewPeriod?.endTime
          ? [dayjs(setting.options.reviewPeriod.startTime), dayjs(setting.options.reviewPeriod.endTime)]
          : undefined,
      language: project.language,
      owner: setting.owner ? { id: setting.owner.id, name: setting.owner.name } : undefined,
      description: project.description
    },
    digitalId: project.digitalId ? String(project.digitalId) : undefined,
    modelId,
    modelName: dimensions[0]?.modelName || '',
    questions: questions || [],
    questionnaireLocked: questions === null,
    dimensions: dimensions.length ? dimensions : [createDimension()],
    groupOrder,
    performance: { enable: setting.enablePerformance !== false, scoreScale: Number(setting.scoreScale) === 5 ? 5 : 100 },
    assessment: {
      enableManualScore: !!setting.enableManualScore,
      ai: toPercent(setting.scoreSourceWeight?.ai, 1),
      manual: toPercent(setting.scoreSourceWeight?.manual, 0),
      superior: toPercent(setting.manualRoleWeight?.superior, 0.5),
      peer: toPercent(setting.manualRoleWeight?.peer, 0.5),
      hr: toPercent(setting.manualRoleWeight?.hr, 0),
      gridType: Number(gridType) === 4 ? 4 : 9,
      nineSquareGrid: gridCells
    },
    // 编辑回填已是项目自身 setting，标记为已对齐，避免再被模型默认覆盖
    assessmentAppliedFromModelId: modelId
  };
};

/** 对象信息题目 → 面试前问卷，结构与 AI 面试 FormCreator schema 一致 */
export const buildQuestionnaire = (questions, title) => {
  const list = questions
    .filter(item => item.title)
    .map((item, index) => ({
      id: item.key,
      type: item.type,
      name: `q_${index + 1}`,
      label: item.title,
      tips: '',
      description: '',
      rule: item.required ? 'REQ' : '',
      block: true,
      hidden: false,
      props: isChoiceQuestion(item.type)
        ? {
            inline: false,
            modern: true,
            block: true,
            indexType: item.type === 'CheckboxGroup' ? 'check' : 'letter',
            options: item.options.filter(Boolean).map(label => ({ label, value: label }))
          }
        : item.type === 'TextArea'
          ? { rows: 3 }
          : {}
    }));
  if (!list.length) {
    return { enabled: false };
  }
  return {
    enabled: true,
    timing: 'before',
    title,
    description: '',
    schema: {
      title: '',
      subtitle: '',
      column: 1,
      gap: 24,
      blocks: [{ id: 'objectInfo', kind: 'formInfo', title: '', subtitle: '', column: 1, gap: 24, list }],
      actions: { showSubmit: true, showReset: false, showCancel: false, submitText: '', resetText: '', cancelText: '', align: 'center', gap: 16 }
    }
  };
};

/**
 * 题目卡片展示开关 → AI 面试 setting.questionnaireResult
 * （报告字段 / 人才画像密度字段与 FormCreator name 对齐为 q_N）
 */
export const buildQuestionnaireResult = questions => {
  const reportFields = [];
  const densityFields = [];
  const reportFieldTitles = {};
  (questions || [])
    .filter(item => item.title)
    .forEach((item, index) => {
      const code = `q_${index + 1}`;
      if (item.showInReport) {
        reportFields.push(code);
        const title = typeof item.reportTitle === 'string' ? item.reportTitle.trim() : '';
        if (title) {
          reportFieldTitles[code] = title;
        }
      }
      if (isChoiceQuestion(item.type) && item.showInDensity !== false) {
        densityFields.push(code);
      }
    });
  return {
    showInReport: reportFields.length > 0,
    reportFields,
    reportFieldTitles,
    showInDensity: densityFields.length > 0,
    densityFields,
    densityFieldTitles: {}
  };
};

/** 用户编辑过的格子覆盖默认文案后写入 setting.nineSquareGrid */
export const buildNineSquareGrid = (assessment, dimensionTypes, locale) => {
  const gridType = String(assessment.gridType);
  const result = { type: assessment.gridType };
  dimensionTypes.forEach(type => {
    const cells = Object.assign({}, getDefaultCellMap(gridType, type, locale), assessment.nineSquareGrid?.[type]?.cells?.[gridType]);
    result[type] = { cells: { [gridType]: cells } };
  });
  return result;
};

const fraction = value => Math.round(Number(value || 0)) / 100;

/**
 * 预览 / 提交共用：按题目分组名聚合，同一 questionDigitalId 只出现一次（与实际面试一致），
 * 多维度勾选合并到 types；拖拽顺序 groupOrder 兼容旧 key「维度-分组名」。
 */
export const buildPreviewGroups = (dimensions, groupOrder = []) => {
  const groups = [];
  dimensions
    .filter(dim => dim.type)
    .forEach(dim => {
      Object.keys(dim.selected)
        .filter(id => dim.selected[id])
        .forEach(id => {
          const meta = dim.selected[id];
          const key = meta.groupName || UNGROUPED;
          let group = groups.find(item => item.key === key);
          if (!group) {
            group = { key, name: meta.groupName || key, list: [], types: [] };
            groups.push(group);
          }
          if (!group.types.includes(dim.type)) {
            group.types.push(dim.type);
          }
          const existing = group.list.find(item => item.id === id);
          if (existing) {
            if (!existing.types.includes(dim.type)) {
              existing.types.push(dim.type);
            }
          } else {
            group.list.push(Object.assign({}, meta, { id, types: [dim.type] }));
          }
        });
    });
  const rank = key => {
    const exact = groupOrder.indexOf(key);
    if (exact !== -1) {
      return exact;
    }
    // 旧版 key 为 `${type}-${groupName}`
    const legacy = groupOrder.findIndex(item => item === key || item.endsWith(`-${key}`));
    return legacy === -1 ? Number.MAX_SAFE_INTEGER : legacy;
  };
  return groups
    .map((group, index) => ({ group, index }))
    .sort((a, b) => rank(a.group.key) - rank(b.group.key) || a.index - b.index)
    .map(item => item.group);
};

export const buildPayload = (value, { locale, questionnaireTitle, dimensionName }) => {
  const { info, questions, dimensions, performance, assessment } = value;
  const usedDimensions = dimensions.filter(item => item.type && item.modelId);
  const types = usedDimensions.map(item => item.type);
  const equalWeight = types.length ? Math.round((1 / types.length) * 100) / 100 : 0;
  const questionList = [];
  buildPreviewGroups(usedDimensions, value.groupOrder).forEach(group => {
    group.list.forEach(({ id: questionDigitalId, types }) => {
      const dimensionTypes = Array.isArray(types) && types.length ? types : group.types || [];
      const exists = questionList.find(item => item.questionDigitalId === questionDigitalId);
      if (exists) {
        dimensionTypes.forEach(type => {
          if (!exists.dimensionTypes.includes(type)) {
            exists.dimensionTypes.push(type);
          }
        });
      } else {
        questionList.push({ questionDigitalId, dimensionTypes: [...dimensionTypes] });
      }
    });
  });
  const [start, end] = (info.period || []).map(item => (item ? dayjs(item) : item));
  const [reviewStart, reviewEnd] = (info.reviewPeriod || []).map(item => (item ? dayjs(item) : item));
  /** TenantUserSelect.Input 默认 object-output-value 会交出纯 id；兼容对象 / 字符串 */
  const normalizeOwner = owner => {
    if (owner == null || owner === '') {
      return undefined;
    }
    if (typeof owner === 'string' || typeof owner === 'number') {
      return { id: String(owner) };
    }
    const id = owner.id ?? owner.value;
    if (id == null || id === '') {
      return undefined;
    }
    const name = owner.name || owner.label;
    return name ? { id, name } : { id };
  };
  return {
    name: info.name,
    language: info.language,
    description: info.description,
    startTime: start ? start.startOf('day').toISOString() : undefined,
    endTime: end ? end.endOf('day').toISOString() : undefined,
    digitalId: value.digitalId ? String(value.digitalId) : undefined,
    questionModelId: String(usedDimensions[0]?.modelId || ''),
    questions: questionList,
    setting: {
      owner: normalizeOwner(info.owner),
      // 盘点扩展字段进 setting.options，避免与 AI 面试 setting 业务键混放、保存时被冲掉
      options: {
        reviewPeriod:
          reviewStart && reviewEnd
            ? { startTime: reviewStart.startOf('day').toISOString(), endTime: reviewEnd.endOf('day').toISOString() }
            : null
      },
      dimensions: usedDimensions.map(item => ({ type: item.type, name: dimensionName(item.type), questionModelId: item.modelId, questionModelName: item.modelName })),
      dimensionWeight: types.reduce((result, type) => Object.assign(result, { [type]: equalWeight }), {}),
      enablePerformance: performance.enable,
      scoreScale: performance.scoreScale,
      enableManualScore: assessment.enableManualScore,
      scoreSourceWeight: assessment.enableManualScore ? { ai: fraction(assessment.ai), manual: fraction(assessment.manual) } : { ai: 1, manual: 0 },
      manualRoleWeight: { superior: fraction(assessment.superior), peer: fraction(assessment.peer), subordinate: 0, hr: fraction(assessment.hr) },
      nineSquareGrid: buildNineSquareGrid(assessment, types, locale),
      questionnaire: buildQuestionnaire(localizeQuestions(questions, info.language || locale), questionnaireTitle || translateMessage(info.language || locale, 'stepObjectInfo')),
      questionnaireResult: buildQuestionnaireResult(localizeQuestions(questions, info.language || locale))
    }
  };
};
