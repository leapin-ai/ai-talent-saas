/** form-creator schema 工具：字段计数、预览态条件标注（对齐「按条件显示」文案） */

const asArray = value => (Array.isArray(value) ? value : []);

export const isFormCreatorSchema = value => value && typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.blocks);

const walkSchemaFields = (blocks, visit) => {
  asArray(blocks).forEach(block => {
    asArray(block?.list).forEach(visit);
    asArray(block?.items).forEach(step => {
      asArray(step?.list).forEach(visit);
      walkSchemaFields(step?.blocks, visit);
    });
    asArray(block?.options).forEach(option => {
      asArray(option?.list).forEach(visit);
      walkSchemaFields(option?.blocks, visit);
    });
    walkSchemaFields(block?.blocks, visit);
    walkSchemaFields(block?.itemBlocks, visit);
  });
};

const fieldKey = field => {
  if (field?.name != null && String(field.name).trim()) {
    return String(field.name).trim();
  }
  // FormCreator 部分字段以 id 作为答卷键
  if (field?.id != null && String(field.id).trim()) {
    return String(field.id).trim();
  }
  return '';
};

export const countSchemaFields = schema => {
  let count = 0;
  walkSchemaFields(schema?.blocks, field => {
    if (fieldKey(field)) {
      count += 1;
    }
  });
  return count;
};

export const collectSchemaFields = schema => {
  const fields = [];
  walkSchemaFields(schema?.blocks, field => {
    if (fieldKey(field)) {
      fields.push(field);
    }
  });
  return fields;
};

const OPERATOR_TEXT = {
  'zh-CN': {
    eq: '等于',
    neq: '不等于',
    in: '属于其一',
    includesAny: '包含任一',
    empty: '为空',
    notEmpty: '不为空',
    gt: '大于',
    gte: '大于等于',
    lt: '小于',
    lte: '小于等于',
    regex: '匹配正则'
  },
  'en-US': {
    eq: 'equals',
    neq: 'does not equal',
    in: 'is one of',
    includesAny: 'includes any of',
    empty: 'is empty',
    notEmpty: 'is not empty',
    gt: '>',
    gte: '>=',
    lt: '<',
    lte: '<=',
    regex: 'matches'
  }
};

const NO_VALUE_OPERATORS = ['empty', 'notEmpty'];

const resolveText = value => {
  if (value == null) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value['zh-CN'] || value['en-US'] || Object.values(value)[0] || '';
  }
  return String(value);
};

const sameValue = (a, b) => String(a?.value ?? a) === String(b?.value ?? b);

const joinPath = (prefix, name) => (prefix ? `${prefix}.${name}` : name);

/**
 * 对齐 form-creator collectConditionFields：object 模块带 name 前缀；
 * 并记录该 list 内 1-based 题号（与 showIndex 一致）。
 */
export const buildFieldConditionLookup = schema => {
  const byPath = new Map();
  const byName = new Map();
  const register = (list, prefix) => {
    asArray(list).forEach((field, index) => {
      if (field?.name == null || !String(field.name).trim()) {
        return;
      }
      const name = String(field.name).trim();
      const path = joinPath(prefix, name);
      const entry = { field, index: index + 1, path };
      byPath.set(path, entry);
      byName.set(name, entry);
    });
  };
  const walk = blocks => {
    asArray(blocks).forEach(block => {
      if (!block) {
        return;
      }
      register(block.list, block.kind === 'object' ? block.name || '' : '');
      asArray(block.items).forEach(step => {
        register(step?.list, '');
        walk(step?.blocks);
      });
      asArray(block.options).forEach(option => {
        register(option?.list, '');
        walk(option?.blocks);
      });
      walk(block.blocks);
      walk(block.itemBlocks);
    });
  };
  walk(schema?.blocks);
  return { byPath, byName };
};

export const resolveTriggerEntry = (lookup, fieldPath) => {
  if (!lookup || fieldPath == null || fieldPath === '') {
    return null;
  }
  const key = String(fieldPath).trim();
  if (lookup.byPath.has(key)) {
    return lookup.byPath.get(key);
  }
  if (lookup.byName.has(key)) {
    return lookup.byName.get(key);
  }
  const segments = key.split('.').filter(Boolean);
  for (let len = segments.length - 1; len >= 1; len -= 1) {
    const parent = segments.slice(0, len).join('.');
    if (lookup.byPath.has(parent)) {
      return lookup.byPath.get(parent);
    }
    if (lookup.byName.has(parent)) {
      return lookup.byName.get(parent);
    }
  }
  const leaf = segments[segments.length - 1];
  if (leaf && lookup.byName.has(leaf)) {
    return lookup.byName.get(leaf);
  }
  return null;
};

const collectFieldOptions = trigger => {
  const props = trigger?.props || {};
  return [...asArray(props.options), ...asArray(trigger?.options), ...(props.otherOption ? [props.otherOption] : [])];
};

const optionLabelOf = (trigger, value) => {
  const option = collectFieldOptions(trigger).find(item => sameValue(item?.value, value));
  if (option) {
    return resolveText(option.label) || String(option.value ?? value?.value ?? value);
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  return String(value?.value ?? value ?? '');
};

const formatConditionValue = (condition, trigger, lang) => {
  if (condition.operator === 'regex') {
    return `/${condition.value ?? ''}/${condition.flags || ''}`;
  }
  const sep = lang === 'en-US' ? ', ' : '、';
  return asArray(condition.value)
    .map(item => optionLabelOf(trigger, item))
    .join(sep);
};

const formatTriggerTitle = (entry, lang) => {
  if (!entry) {
    return '';
  }
  const indexText = lang === 'en-US' ? `Q${entry.index}` : `第${entry.index}题`;
  const label = resolveText(entry.field?.label);
  return label ? `${indexText}「${label}」` : indexText;
};

/** 对齐 form-creator formatVisibleWhen / conditionDescription；展示题号 + 选项 label */
export const formatVisibleWhenText = (visibleWhen, fieldLookup, locale = 'zh-CN') => {
  const lang = String(locale || '').startsWith('en') ? 'en-US' : 'zh-CN';
  const operators = OPERATOR_TEXT[lang];
  const join = visibleWhen?.logic === 'or' ? (lang === 'en-US' ? ' or ' : ' 或 ') : lang === 'en-US' ? ' and ' : ' 且 ';
  const lookup = fieldLookup instanceof Map ? { byPath: fieldLookup, byName: fieldLookup } : fieldLookup;
  const parts = asArray(visibleWhen?.conditions).map(condition => {
    const entry = resolveTriggerEntry(lookup, condition.field);
    const fieldLabel = formatTriggerTitle(entry, lang) || condition.field;
    const operatorText = operators[condition.operator] || condition.operator;
    if (NO_VALUE_OPERATORS.includes(condition.operator)) {
      return `${fieldLabel} ${operatorText}`;
    }
    return `${fieldLabel} ${operatorText} ${formatConditionValue(condition, entry?.field, lang)}`;
  });
  const condition = parts.join(join);
  return lang === 'en-US' ? `Shown when: ${condition}` : `满足条件时显示：${condition}`;
};

const mapFields = (fields, mapper) => asArray(fields).map(mapper);

const mapBlocks = (blocks, mapper) =>
  asArray(blocks).map(block => {
    const next = { ...block, list: mapFields(block.list, mapper) };
    if (block.items) {
      next.items = asArray(block.items).map(step => ({
        ...step,
        list: mapFields(step.list, mapper),
        blocks: mapBlocks(step.blocks, mapper)
      }));
    }
    if (block.options) {
      next.options = asArray(block.options).map(option => {
        if (!option || typeof option !== 'object') {
          return option;
        }
        return {
          ...option,
          list: mapFields(option.list, mapper),
          blocks: mapBlocks(option.blocks, mapper)
        };
      });
    }
    if (block.blocks) {
      next.blocks = mapBlocks(block.blocks, mapper);
    }
    if (block.itemBlocks) {
      next.itemBlocks = mapBlocks(block.itemBlocks, mapper);
    }
    return next;
  });

const defaultStepTitle = (index, locale) => (String(locale || '').startsWith('en') ? `Step ${index + 1}` : `第 ${index + 1} 步`);

/** 问卷展示强制开题号：formInfo / object 等带 list 的 block，以及 steps 的 items */
export const forceBlocksShowIndex = blocks =>
  asArray(blocks).map(block => {
    if (!block || typeof block !== 'object') {
      return block;
    }
    const next = { ...block, showIndex: true };
    if (block.items) {
      next.items = asArray(block.items).map(step => {
        if (!step || typeof step !== 'object') {
          return step;
        }
        return {
          ...step,
          showIndex: true,
          blocks: forceBlocksShowIndex(step.blocks)
        };
      });
    }
    if (block.blocks) {
      next.blocks = forceBlocksShowIndex(block.blocks);
    }
    if (block.itemBlocks) {
      next.itemBlocks = forceBlocksShowIndex(block.itemBlocks);
    }
    if (block.options) {
      next.options = asArray(block.options).map(option => {
        if (!option || typeof option !== 'object') {
          return option;
        }
        return {
          ...option,
          blocks: forceBlocksShowIndex(option.blocks)
        };
      });
    }
    return next;
  });

export const withForcedShowIndex = schema => {
  if (!isFormCreatorSchema(schema)) {
    return schema;
  }
  return { ...schema, blocks: forceBlocksShowIndex(schema.blocks) };
};

/** 员工卷常见的合成 block 标题（如 block_e0 / block_e1_intro），预览时当空标题，与经理卷一致 */
export const isSyntheticBlockTitle = title => {
  const text = resolveText(title).trim();
  if (!text) {
    return false;
  }
  return /^block[_-]?[a-z0-9_-]*$/i.test(text);
};

/**
 * 预览态对齐经理卷观感：清掉合成标题；外层空 list 且仅包一层空标题 formInfo 时上提字段；去掉无内容的空 formInfo 壳。
 */
export const sanitizePreviewBlocks = blocks =>
  asArray(blocks)
    .map(block => {
      if (!block || typeof block !== 'object') {
        return block;
      }
      let next = { ...block };
      if (block.kind === 'formInfo' && isSyntheticBlockTitle(block.title)) {
        next = { ...next, title: '' };
      }
      const children = asArray(next.blocks);
      if (next.kind === 'formInfo' && asArray(next.list).length === 0 && children.length === 1 && children[0]?.kind === 'formInfo') {
        const child = children[0];
        const childTitle = resolveText(child.title).trim();
        if (!childTitle || isSyntheticBlockTitle(child.title)) {
          next = {
            ...next,
            list: asArray(child.list),
            column: child.column || next.column,
            gap: child.gap != null ? child.gap : next.gap,
            blocks: asArray(child.blocks)
          };
        }
      }
      if (next.blocks) {
        next = { ...next, blocks: sanitizePreviewBlocks(next.blocks) };
      }
      if (next.itemBlocks) {
        next = { ...next, itemBlocks: sanitizePreviewBlocks(next.itemBlocks) };
      }
      if (next.items) {
        next = {
          ...next,
          items: asArray(next.items).map(step => {
            if (!step || typeof step !== 'object') {
              return step;
            }
            return {
              ...step,
              blocks: step.blocks ? sanitizePreviewBlocks(step.blocks) : step.blocks
            };
          })
        };
      }
      if (next.options) {
        next = {
          ...next,
          options: asArray(next.options).map(option => {
            if (!option || typeof option !== 'object' || !option.blocks) {
              return option;
            }
            return { ...option, blocks: sanitizePreviewBlocks(option.blocks) };
          })
        };
      }
      return next;
    })
    .filter(block => {
      if (!block || block.kind !== 'formInfo') {
        return true;
      }
      return asArray(block.list).length > 0 || asArray(block.blocks).length > 0;
    });

/**
 * 预览：steps 模块拆成多个 formInfo 平铺（保留步骤标题），正式填写仍按分步。
 * 返回 { blocks, flattenedSteps }
 */
export const flattenStepsBlocksForPreview = (blocks, locale = 'zh-CN') => {
  let flattenedSteps = false;
  const out = [];
  asArray(blocks).forEach(block => {
    if (block?.kind === 'steps') {
      flattenedSteps = true;
      asArray(block.items).forEach((step, index) => {
        const nested = flattenStepsBlocksForPreview(step?.blocks, locale);
        if (nested.flattenedSteps) {
          flattenedSteps = true;
        }
        out.push({
          id: step?.id || `${block.id || 'steps'}-step-${index}`,
          kind: 'formInfo',
          title: resolveText(step?.title) || defaultStepTitle(index, locale),
          subtitle: step?.subtitle,
          column: step?.column || 1,
          gap: block.gap,
          bordered: block.bordered !== false,
          showIndex: true,
          list: asArray(step?.list),
          blocks: nested.blocks
        });
      });
      return;
    }
    const next = { ...block, showIndex: true };
    if (block?.blocks) {
      const nested = flattenStepsBlocksForPreview(block.blocks, locale);
      next.blocks = nested.blocks;
      if (nested.flattenedSteps) {
        flattenedSteps = true;
      }
    }
    if (block?.itemBlocks) {
      const nested = flattenStepsBlocksForPreview(block.itemBlocks, locale);
      next.itemBlocks = nested.blocks;
      if (nested.flattenedSteps) {
        flattenedSteps = true;
      }
    }
    if (block?.options) {
      next.options = asArray(block.options).map(option => {
        if (!option || typeof option !== 'object' || !option.blocks) {
          return option;
        }
        const nested = flattenStepsBlocksForPreview(option.blocks, locale);
        if (nested.flattenedSteps) {
          flattenedSteps = true;
        }
        return { ...option, blocks: nested.blocks };
      });
    }
    out.push(next);
  });
  return { blocks: out, flattenedSteps };
};

const annotateVisibleWhenOnSchema = (schema, locale = 'zh-CN') => {
  const fieldLookup = buildFieldConditionLookup(schema);
  const annotateField = field => {
    if (!field || !Array.isArray(field.visibleWhen?.conditions) || !field.visibleWhen.conditions.length) {
      return field;
    }
    const tip = formatVisibleWhenText(field.visibleWhen, fieldLookup, locale);
    const description = field.description != null && String(field.description).trim() ? `${String(field.description).trim()}\n${tip}` : tip;
    const next = { ...field, description };
    delete next.visibleWhen;
    return next;
  };
  return { ...schema, blocks: mapBlocks(schema.blocks, annotateField) };
};

/**
 * 顶层唯一 focus steps：拆成「FocusSteps 同款 header + 该步表单」多段预览（全量展示、header 与填写态一致）。
 * 非 focus / 与其它模块混排时返回 null，走普通平铺。
 */
export const buildFocusStepPreviews = (schema, locale = 'zh-CN') => {
  if (!isFormCreatorSchema(schema)) {
    return null;
  }
  const blocks = asArray(schema.blocks);
  if (blocks.length !== 1 || blocks[0]?.kind !== 'steps' || blocks[0]?.stepsStyle !== 'focus') {
    return null;
  }
  const stepsBlock = blocks[0];
  const items = asArray(stepsBlock.items);
  if (!items.length) {
    return null;
  }
  const total = items.length;
  return items.map((step, index) => {
    const nested = flattenStepsBlocksForPreview(step?.blocks, locale);
    const formInfo = {
      id: step?.id || `${stepsBlock.id || 'steps'}-step-${index}`,
      kind: 'formInfo',
      column: step?.column || 1,
      gap: stepsBlock.gap,
      bordered: false,
      showIndex: true,
      list: asArray(step?.list),
      blocks: nested.blocks
    };
    const stepSchema = annotateVisibleWhenOnSchema(
      withForcedShowIndex({
        ...schema,
        blocks: [formInfo],
        actions: { ...(schema.actions || {}), showSubmit: false, showReset: false }
      }),
      locale
    );
    const title = resolveText(step?.title) || defaultStepTitle(index, locale);
    const nextTitle = index < total - 1 ? resolveText(items[index + 1]?.title) || defaultStepTitle(index + 1, locale) : null;
    return { id: formInfo.id, index, total, title, nextTitle, schema: stepSchema };
  });
};

/**
 * 确认/预览态：focus steps 按步拆开并带与填写态一致的 header；其它情况把 steps 平铺成 formInfo。
 * 清合成标题 / 空壳；条件字段全部展开并把 visibleWhen 写成 description；强制 showIndex。
 * 正式填写页仍用原始 schema 分步；仅预览走本函数。
 */
export const prepareSchemaForPreview = (schema, locale = 'zh-CN') => {
  if (!isFormCreatorSchema(schema)) {
    return { schema, flattenedSteps: false, focusStepPreviews: null };
  }
  const sanitized = sanitizePreviewBlocks(schema.blocks);
  const baseSchema = { ...schema, blocks: sanitized };
  const focusStepPreviews = buildFocusStepPreviews(baseSchema, locale);
  if (focusStepPreviews?.length) {
    return { schema: null, flattenedSteps: true, focusStepPreviews };
  }
  const { blocks: flatBlocks, flattenedSteps } = flattenStepsBlocksForPreview(sanitized, locale);
  const base = withForcedShowIndex({ ...schema, blocks: flatBlocks });
  return {
    schema: annotateVisibleWhenOnSchema(base, locale),
    flattenedSteps,
    focusStepPreviews: null
  };
};

/** @deprecated 使用 prepareSchemaForPreview */
export const annotateSchemaVisibleWhenForPreview = (schema, locale = 'zh-CN') => prepareSchemaForPreview(schema, locale).schema;
