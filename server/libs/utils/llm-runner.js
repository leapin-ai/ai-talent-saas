/**
 * AI 调用工具：
 * 1) azure：直连 Azure OpenAI（对齐 telent-coach live-components-ai 的环境变量）
 * 2) runner：LLM Runner completion（对齐 coach i18n-translate；需已注册 config_id）
 *
 * position 步：先出技能列表，再按技能逐条生成明细后合并。
 * person 步：每位员工单独调用一次大模型，生成完整分析后再合并。
 */

const parseJsonLoose = value => {
  if (value == null) {
    return null;
  }
  if (typeof value === 'object') {
    return value;
  }
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.trim();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    const matched = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (!matched) {
      return null;
    }
    try {
      return JSON.parse(matched[0]);
    } catch (err) {
      return null;
    }
  }
};

/** 兼容 data / data.Result / data.Report.Result / 纯 JSON 字符串 */
const unwrapCompletionData = data => {
  if (data == null) {
    return null;
  }
  const candidates = [data, data?.Result, data?.result, data?.Report?.Result, data?.output, data?.data];
  for (const item of candidates) {
    const parsed = parseJsonLoose(item);
    if (parsed && typeof parsed === 'object') {
      return parsed;
    }
  }
  return parseJsonLoose(data);
};

const requestCompletion = async (fastify, { configId, promptData }) => {
  const host = String(fastify.config.LLM_RUNNER_URL || 'https://llm-runner.staging.leapin-ai.com').replace(/\/$/, '');
  const token = fastify.config.LLM_RUNNER_TOKEN;
  if (!token) {
    throw new Error('未配置 LLM_RUNNER_TOKEN');
  }
  if (!configId) {
    throw new Error('未配置 LLM config_id');
  }

  const response = await fetch(`${host}/api/v1/completion`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({
      config_id: configId,
      prompt_data: promptData || {}
    })
  });

  let payload;
  try {
    payload = await response.json();
  } catch (e) {
    throw new Error(`LLM 接口返回非 JSON: HTTP ${response.status}`);
  }

  if (!response.ok || (payload.code != null && payload.code !== 0)) {
    const message = payload?.message || payload?.detail || payload?.error_msg || `LLM 调用失败 HTTP ${response.status}`;
    throw new Error(message);
  }

  return payload.data;
};

/**
 * 阿里云百炼 OpenAI 兼容 Responses API（LLM_HOST / LLM_KEY / LLM_MODEL）
 * 文档：https://docs.bailian.console.aliyun.com/zh/model-studio/qwen-api-via-openai-responses
 */
const extractResponsesText = payload => {
  if (!payload || typeof payload !== 'object') {
    return '';
  }
  if (typeof payload.output_text === 'string' && payload.output_text.trim()) {
    return payload.output_text;
  }
  const chunks = [];
  const output = Array.isArray(payload.output) ? payload.output : [];
  output.forEach(item => {
    if (!item || typeof item !== 'object') {
      return;
    }
    if (item.type === 'message' && Array.isArray(item.content)) {
      item.content.forEach(part => {
        if (part && (part.type === 'output_text' || part.type === 'text') && typeof part.text === 'string') {
          chunks.push(part.text);
        }
      });
    }
  });
  return chunks.join('\n').trim();
};

const requestBailianResponsesJson = async (fastify, { system, user, model, maxOutputTokens } = {}) => {
  const host = String(fastify.config.LLM_HOST || '')
    .trim()
    .replace(/\/$/, '');
  const apiKey = String(fastify.config.LLM_KEY || '').trim();
  const modelName = String(model || fastify.config.LLM_MODEL || 'qwen-plus').trim();

  if (!host) {
    throw new Error('未配置 LLM_HOST');
  }
  if (!apiKey) {
    throw new Error('未配置 LLM_KEY');
  }
  if (!modelName) {
    throw new Error('未配置 LLM_MODEL');
  }

  const url = `${host}/responses`;
  const input = [];
  if (system) {
    input.push({ role: 'system', content: String(system) });
  }
  input.push({ role: 'user', content: String(user || '') });

  const body = {
    model: modelName,
    input,
    store: false,
    text: {
      format: {
        type: 'json_object'
      }
    }
  };
  if (Number(maxOutputTokens) > 0) {
    body.max_output_tokens = Number(maxOutputTokens);
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json'
    },
    body: JSON.stringify(body)
  });

  let payload;
  try {
    payload = await response.json();
  } catch (e) {
    throw new Error(`百炼 Responses 返回非 JSON: HTTP ${response.status}`);
  }

  if (!response.ok) {
    const message = payload?.error?.message || payload?.message || payload?.error_msg || `百炼 Responses 调用失败 HTTP ${response.status}`;
    throw new Error(message);
  }

  const content = extractResponsesText(payload);
  const parsed = parseJsonLoose(content);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('百炼 Responses 未返回有效 JSON');
  }
  return parsed;
};

const requestAzureChatJson = async (fastify, { system, user, maxTokens }) => {
  const apiKey = String(fastify.config.AZURE_OPENAI_API_KEY || '').trim();
  const resourceName = String(fastify.config.AZURE_OPENAI_RESOURCE_NAME || '').trim();
  const deployment = String(fastify.config.AZURE_OPENAI_CHAT_DEPLOYMENT || '').trim();
  const apiVersion = String(fastify.config.AZURE_OPENAI_API_VERSION || '2024-08-01-preview').trim();

  if (!apiKey || !resourceName || !deployment) {
    throw new Error('未配置 Azure OpenAI（AZURE_OPENAI_API_KEY / RESOURCE_NAME / CHAT_DEPLOYMENT）');
  }
  if (/^https?:\/\//i.test(deployment)) {
    throw new Error('AZURE_OPENAI_CHAT_DEPLOYMENT 应为部署名（如 gpt-4o），不是 URL');
  }

  const url = `https://${resourceName}.openai.azure.com/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(apiVersion)}`;
  const body = {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ],
    temperature: 0.3,
    response_format: { type: 'json_object' },
    max_completion_tokens: Number(maxTokens) > 0 ? Number(maxTokens) : 12288
  };
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-key': apiKey
    },
    body: JSON.stringify(body)
  });

  let payload;
  try {
    payload = await response.json();
  } catch (e) {
    throw new Error(`Azure OpenAI 返回非 JSON: HTTP ${response.status}`);
  }

  if (!response.ok) {
    const message = payload?.error?.message || payload?.message || `Azure OpenAI 调用失败 HTTP ${response.status}`;
    throw new Error(message);
  }

  const content = payload?.choices?.[0]?.message?.content;
  const parsed = parseJsonLoose(content);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Azure OpenAI 未返回有效 JSON');
  }
  return parsed;
};

const HORIZON_META_ZH = {
  short: { key: 'short', label: '短期', period: '0-3个月', tone: 'primary' },
  mid: { key: 'mid', label: '中期', period: '3-6个月', tone: 'cyan' },
  long: { key: 'long', label: '长期', period: '6-12个月', tone: 'rose' }
};

const HORIZON_META_EN = {
  short: { key: 'short', label: 'Short-term', period: '0-3 months', tone: 'primary' },
  mid: { key: 'mid', label: 'Mid-term', period: '3-6 months', tone: 'cyan' },
  long: { key: 'long', label: 'Long-term', period: '6-12 months', tone: 'rose' }
};

const normalizeOutputLanguage = language => (language === 'en-US' ? 'en-US' : 'zh-CN');

const getHorizonMeta = (horizonKey, language) => {
  const map = normalizeOutputLanguage(language) === 'en-US' ? HORIZON_META_EN : HORIZON_META_ZH;
  return map[horizonKey] || map.mid;
};

const languageInstruction = language => {
  if (normalizeOutputLanguage(language) === 'en-US') {
    return ' OUTPUT_LANGUAGE=en-US. All human-readable text fields (names of content, summaries, titles, descriptions, tags that are words, plan items, verdict, etc.) MUST be written in English. Do not use Chinese.';
  }
  return ' OUTPUT_LANGUAGE=zh-CN. 所有可读文案字段（摘要、标题、描述、计划条目、研判等）必须使用简体中文，不要使用英文句子。';
};

/**
 * 岗位分析 AI 填充基础调用。
 * person 步由上层按员工逐人调用后合并。
 */
const requestPositionAnalysisFill = async (fastify, { step, schema, context, draft, maxTokens, language }) => {
  const outputLanguage = normalizeOutputLanguage(language || context?.outputLanguage || context?.position?.language);
  const provider = String(fastify.config.LLM_POSITION_ANALYSIS_PROVIDER || 'azure')
    .trim()
    .toLowerCase();
  const instruction =
    '根据 CONTEXT 与 DRAFT 生成当前步骤可直接写入表单的 JSON。只返回 JSON 对象，不要 markdown。保留 DRAFT 中已有的 id/employeeId/employeeName。内容需与岗位详情/人才分析展示字段一致。' +
    languageInstruction(outputLanguage) +
    (step === 'position'
      ? ' 先输出岗位研判 verdict、工作内容 description、工作要求 requirement、skill 技能列表（至少 3 项；每项必须含 id、name、origin、activityCode、activityTitle。activityCode 是编号，如 A01；activityTitle 是内容，如 Customer Focus。同一 Activity 下的多条 Task 必须共用同一 activityCode 与 activityTitle。禁止在此步输出 importanceNow/contentItems 等明细字段），以及 workforceStrategy（Gap Recommendations：优先各一张 BUILD/MOVE/BUY/AUGMENT，每张含 action/title/detail）。verdict.aiEfficiencyGain 必填：岗位级 AI 效率增益，0-100 的整数（12 表示 12%），按任务的 AI 暴露与可自动化程度估算，不要省略、不要带百分号。'
      : '') +
    (step === 'position-skill'
      ? ' 仅为 CONTEXT.targetSkill 指定的这一条技能生成完整明细。严格返回 { skill: [ 恰好 1 条 ] }，禁止返回其它技能、禁止返回 skill 列表。保留该技能 id/name/origin。activityCode（编号）与 activityTitle（内容）必须有值：DRAFT 或 CONTEXT.targetSkill 已有则原样保留，为空则补全，且同一 Activity 的任务保持一致。必须含 importanceNow/importanceYear/change（must_build|ai_emerging|new|enhanced|stable|declining）、aiExposure/confidence。contentItems 是该技能的「依据」列表：至少 2 条，每条含 title（自定义标题，不要固定套「职位描述 / 胜任力」「冲击报告」）、description（具体说明，结合岗位与该技能）、source（来源，如岗位JD/行业报告/AI冲击分析）。contentItems 不可为空。禁止输出 jd/shockReport，禁止把其它技能的依据抄进来。'
      : '') +
    (step === 'person'
      ? ' 仅为 CONTEXT 中当前这一位员工生成完整人才分析。返回 { employees: [ 恰好 1 条 ] }，保留 employeeId/employeeName。必须含 readiness/summary/metrics/skills/priorityGaps，以及 developmentPlan（subtitle + 恰好 short/mid/long 三阶段，每阶段含 label/period/title/tone/target，且每阶段 2～3 条 items，items 不可为空）。skills 必须与 CONTEXT.targetTasks 逐条一一对应：id 与 name 原样保留，禁止新增、改名、合并或拆分任务。skills 每项必须含 confidence 与 evidence 数组；evidence 每一条都必须有 source+title+summary（禁止只填第一条），source 为真实来源如 简历/AI面试/项目经历，禁止「分析依据」。horizons.label/period 使用 OUTPUT_LANGUAGE。'
      : '');

  const promptContext = Object.assign({}, context, { outputLanguage });

  if (provider === 'runner') {
    const configId = fastify.config.LLM_POSITION_ANALYSIS_CONFIG_ID || 'talent-saas-position-analysis-fill';
    const completionData = await requestCompletion(fastify, {
      configId,
      promptData: {
        STEP: step,
        INSTRUCTION: instruction,
        SCHEMA: JSON.stringify(schema),
        CONTEXT: JSON.stringify(promptContext),
        DRAFT: JSON.stringify(draft || {})
      }
    });
    const raw = unwrapCompletionData(completionData);
    if (!raw) {
      throw new Error('LLM Runner 未返回有效 JSON 数据');
    }
    return raw;
  }

  return requestAzureChatJson(fastify, {
    system: `${instruction}\nSCHEMA=${JSON.stringify(schema)}`,
    user: JSON.stringify({
      CONTEXT: promptContext,
      DRAFT: draft || {}
    }),
    maxTokens: Number(maxTokens) > 0 ? Number(maxTokens) : 8192
  });
};

/**
 * 根据 AI 面试（问卷 + 作答/视频转写）、简历解析、填写信息生成就绪度 / 成长计划 / 岗位匹配。
 */
const requestTalentInsightFill = async (fastify, { schema, context, draft, maxTokens, language }) => {
  const outputLanguage = normalizeOutputLanguage(language || context?.outputLanguage);
  const provider = String(fastify.config.LLM_TALENT_INSIGHT_PROVIDER || fastify.config.LLM_ASSESSMENT_PROFILE_PROVIDER || fastify.config.LLM_POSITION_ANALYSIS_PROVIDER || 'azure')
    .trim()
    .toLowerCase();
  const instruction =
    '根据 CONTEXT 生成人才洞察 JSON，用于写回就绪度分析与成长计划/岗位匹配。' +
    'CONTEXT 含：interviewSignals（问卷答案 questionnaireAnswers、题目作答 answers；视频题 answerText/transcript 来自语音转写 aiResult）、resumeParsed（简历解析）、submittedInfo（员工填写信息）、position（目标岗位，可空）、employee（基础信息）。' +
    '只返回 JSON，不要 markdown。结构必须为 { readiness: {...}, aiSuggest: {...} }。' +
    'readiness 含 readiness(0-100)、summary、metrics、priorityGaps、keySkillGaps、skills、developmentPlan(含 short/mid/long 三个 horizons，每阶段 2-3 条 items)。' +
    'keySkillGaps 为 3-5 条关键技能变化（按 score 降序、rank 从 1 起）：skillNow 是员工当前已具备、将演变为 skillFuture 的技能（多条表示合并，空数组表示全新技能）；skillFuture 为 AI 重塑岗位后需要的技能，name 同 skillFuture；category 取 tool|action|knowledge；primaryTask/alsoOnTasks 取 position.skill 中的任务名。' +
    'skills 每项必须含 confidence(high|medium|low：基于所用来源的置信度) 与 evidence。' +
    'CONTEXT.targetTasks 存在时，skills 必须与其逐条一一对应：id 与 name 原样保留，禁止新增、改名、合并或拆分任务。' +
    'evidence 必须返回数组，且每一条都要自带 source、title、summary（禁止只给第一条填 title/source，其余条目同样必填）。' +
    'source 必须是真实来源文案（如 简历、AI面试、项目经历、JD、绩效、LinkedIn），禁止用「分析依据」「分析」这类空泛标签；title 为该条证据短标题；summary 为具体摘要。' +
    '证据充分/多来源用 high，部分依据用 medium，依据不足用 low。' +
    'aiSuggest 含 shortTerm、longTerm、matchPosition；match_rate 为 0-1 小数。' +
    '结论必须能从 CONTEXT 推断；没有证据时用保守估计并在 summary 说明依据不足。不要编造具体公司名或证书编号。' +
    languageInstruction(outputLanguage);

  const promptContext = Object.assign({}, context, { outputLanguage });

  if (provider === 'runner') {
    const configId = fastify.config.LLM_TALENT_INSIGHT_CONFIG_ID || fastify.config.LLM_ASSESSMENT_PROFILE_CONFIG_ID || 'talent-saas-talent-insight-fill';
    const completionData = await requestCompletion(fastify, {
      configId,
      promptData: {
        INSTRUCTION: instruction,
        SCHEMA: JSON.stringify(schema),
        CONTEXT: JSON.stringify(promptContext),
        DRAFT: JSON.stringify(draft || {})
      }
    });
    const raw = unwrapCompletionData(completionData);
    if (!raw) {
      throw new Error('LLM Runner 未返回有效 JSON 数据');
    }
    return raw;
  }

  return requestAzureChatJson(fastify, {
    system: `${instruction}\nSCHEMA=${JSON.stringify(schema)}`,
    user: JSON.stringify({
      CONTEXT: promptContext,
      DRAFT: draft || {}
    }),
    maxTokens: Number(maxTokens) > 0 ? Number(maxTokens) : 8192
  });
};

/**
 * 完善档案生成审核：根据简历解析/员工填写信息填充档案草稿。
 */
const requestAssessmentProfileFill = async (fastify, { schema, context, draft, maxTokens, language }) => {
  const outputLanguage = normalizeOutputLanguage(language || context?.outputLanguage);
  const provider = String(fastify.config.LLM_ASSESSMENT_PROFILE_PROVIDER || fastify.config.LLM_POSITION_ANALYSIS_PROVIDER || 'azure')
    .trim()
    .toLowerCase();
  const instruction =
    '根据 CONTEXT（简历解析、员工填写的完善档案信息）与 DRAFT（当前档案草稿）生成可直接写回员工档案编辑态的 JSON。' +
    '只返回 JSON 对象，不要 markdown。结构必须为 { employee: {...}, profile: {...} }。' +
    'employee 含姓名/联系方式/教育/城市等基础字段；profile 含 skills/intentionPosition/workPreference/options。' +
    '保留 DRAFT 中已有的有效字段，仅补全或修正空缺与明显错误；不要编造无法从 CONTEXT 推断的敏感信息。' +
    languageInstruction(outputLanguage);

  const promptContext = Object.assign({}, context, { outputLanguage });

  if (provider === 'runner') {
    const configId = fastify.config.LLM_ASSESSMENT_PROFILE_CONFIG_ID || 'talent-saas-assessment-profile-fill';
    const completionData = await requestCompletion(fastify, {
      configId,
      promptData: {
        INSTRUCTION: instruction,
        SCHEMA: JSON.stringify(schema),
        CONTEXT: JSON.stringify(promptContext),
        DRAFT: JSON.stringify(draft || {})
      }
    });
    const raw = unwrapCompletionData(completionData);
    if (!raw) {
      throw new Error('LLM Runner 未返回有效 JSON 数据');
    }
    return raw;
  }

  return requestAzureChatJson(fastify, {
    system: `${instruction}\nSCHEMA=${JSON.stringify(schema)}`,
    user: JSON.stringify({
      CONTEXT: promptContext,
      DRAFT: draft || {}
    }),
    maxTokens: Number(maxTokens) > 0 ? Number(maxTokens) : 8192
  });
};

/**
 * 单次只生成某一个阶段（short|mid|long）的 items。
 * 返回 { employees: [{ employeeId, horizon: { key, title?, target?, items } }] }
 */
const requestHorizonItemsFill = async (fastify, { horizonKey, context, employees, language }) => {
  const outputLanguage = normalizeOutputLanguage(language || context?.outputLanguage || context?.position?.language);
  const meta = getHorizonMeta(horizonKey, outputLanguage);
  const system =
    `只为发展计划的「${meta.label}」（key=${meta.key}，period=${meta.period}）生成 items。` +
    '返回 JSON：{ employees: [{ employeeId, horizon: { key, title, target, items: [{ tag, title, meta }] } }] }。' +
    '每位员工必须有 2～3 条 items；tag≤8 字符；title/meta 非空。不要返回其它阶段。不要 markdown。' +
    languageInstruction(outputLanguage);

  const user = JSON.stringify({
    HORIZON: meta,
    OUTPUT_LANGUAGE: outputLanguage,
    CONTEXT: {
      position: context?.position
        ? {
            id: context.position.id,
            name: context.position.name,
            skill: context.position.skill,
            language: context.position.language
          }
        : null
    },
    EMPLOYEES: (employees || []).map(item => ({
      employeeId: item.employeeId,
      employeeName: item.employeeName,
      summary: item.summary,
      priorityGaps: item.priorityGaps,
      developmentPlan: {
        subtitle: item.developmentPlan?.subtitle,
        horizon: (item.developmentPlan?.horizons || []).find(h => h && h.key === meta.key) || (item.developmentPlan?.horizons || [])[['short', 'mid', 'long'].indexOf(horizonKey)] || null
      }
    }))
  });

  const provider = String(fastify.config.LLM_POSITION_ANALYSIS_PROVIDER || 'azure')
    .trim()
    .toLowerCase();
  if (provider === 'runner') {
    const configId = fastify.config.LLM_POSITION_ANALYSIS_CONFIG_ID || 'talent-saas-position-analysis-fill';
    const completionData = await requestCompletion(fastify, {
      configId,
      promptData: {
        STEP: 'person-horizon',
        INSTRUCTION: system,
        CONTEXT: user,
        DRAFT: '{}'
      }
    });
    const raw = unwrapCompletionData(completionData);
    if (!raw) {
      throw new Error('LLM Runner 未返回阶段 items');
    }
    return raw;
  }

  return requestAzureChatJson(fastify, {
    system,
    user,
    maxTokens: 4096
  });
};

/** 将单次阶段 items 合并进 employees[].developmentPlan.horizons */
const mergeHorizonItemsIntoEmployees = (employees, horizonKey, chunk, language) => {
  const meta = getHorizonMeta(horizonKey, language);
  const list = Array.isArray(employees) ? employees : [];
  const chunkEmployees = Array.isArray(chunk?.employees) ? chunk.employees : [];
  const keyIndex = ['short', 'mid', 'long'].indexOf(horizonKey);

  return list.map((emp, index) => {
    const hit = chunkEmployees.find(item => String(item.employeeId) === String(emp.employeeId)) || chunkEmployees[index] || null;
    const horizonPatch = hit?.horizon && typeof hit.horizon === 'object' ? hit.horizon : null;
    const items = Array.isArray(horizonPatch?.items) ? horizonPatch.items : Array.isArray(hit?.items) ? hit.items : null;
    if (!items || items.length === 0) {
      return emp;
    }

    const plan = emp.developmentPlan && typeof emp.developmentPlan === 'object' ? emp.developmentPlan : { subtitle: '', horizons: [] };
    const horizons = Array.isArray(plan.horizons) ? plan.horizons.slice() : [];
    while (horizons.length < 3) {
      horizons.push(null);
    }
    let idx = horizons.findIndex(h => h && (h.key === meta.key || h.key === horizonKey));
    if (idx < 0) {
      idx = keyIndex >= 0 ? keyIndex : 0;
    }
    const current = horizons[idx] && typeof horizons[idx] === 'object' ? horizons[idx] : {};
    horizons[idx] = Object.assign({}, current, {
      key: current.key || meta.key || horizonKey,
      label: current.label || meta.label || '',
      period: current.period || meta.period || '',
      tone: current.tone || meta.tone,
      title: (typeof horizonPatch?.title === 'string' && horizonPatch.title) || current.title || '',
      target: (typeof horizonPatch?.target === 'string' && horizonPatch.target) || current.target || '',
      items
    });

    return Object.assign({}, emp, {
      developmentPlan: Object.assign({}, plan, { horizons })
    });
  });
};

/**
 * person 步：基础填充后，对 short/mid/long 并行（或按需）分次生成 items 并合并。
 * alwaysKeys 默认三阶段都补，已有 ≥2 条的阶段会跳过。
 */
const fillPersonDevelopmentPlanByHorizons = async (fastify, { context, employees, alwaysKeys = ['short', 'mid', 'long'], language }) => {
  const outputLanguage = normalizeOutputLanguage(language || context?.outputLanguage || context?.position?.language);
  let list = Array.isArray(employees) ? employees.slice() : [];
  if (list.length === 0) {
    return list;
  }

  const keys = alwaysKeys.filter(Boolean);
  const jobs = keys
    .map(key => {
      const need = list.filter(emp => {
        const horizons = emp?.developmentPlan?.horizons || [];
        const h = horizons.find(item => item?.key === key) || horizons[['short', 'mid', 'long'].indexOf(key)];
        return !h || !Array.isArray(h.items) || h.items.filter(row => row && (row.title || row.name)).length < 2;
      });
      if (need.length === 0) {
        return null;
      }
      return { key, need };
    })
    .filter(Boolean);

  if (jobs.length === 0) {
    return list;
  }

  const results = await Promise.all(
    jobs.map(async ({ key, need }) => {
      try {
        const data = await requestHorizonItemsFill(fastify, {
          horizonKey: key,
          context,
          employees: need,
          language: outputLanguage
        });
        return { key, data };
      } catch (e) {
        fastify.log?.warn?.({ err: e, key }, 'requestHorizonItemsFill failed');
        return { key, data: null };
      }
    })
  );

  results.forEach(({ key, data }) => {
    if (data) {
      list = mergeHorizonItemsIntoEmployees(list, key, data, outputLanguage);
    }
  });

  return list;
};

/** 单份 plan 补全：按缺失阶段分次调用后合并 */
const repairDevelopmentPlanItems = async (fastify, plan, contextHint) => {
  if (!plan || typeof plan !== 'object') {
    return null;
  }
  const stub = {
    employeeId: 'self',
    employeeName: contextHint?.employeeName || '',
    summary: contextHint?.summary || '',
    priorityGaps: contextHint?.priorityGaps || [],
    developmentPlan: plan
  };
  const [merged] = await fillPersonDevelopmentPlanByHorizons(fastify, {
    context: contextHint,
    employees: [stub],
    alwaysKeys: ['short', 'mid', 'long'],
    language: contextHint?.outputLanguage || contextHint?.position?.language
  });
  return merged?.developmentPlan || plan;
};

module.exports = {
  requestCompletion,
  requestBailianResponsesJson,
  requestAzureChatJson,
  requestPositionAnalysisFill,
  requestAssessmentProfileFill,
  requestTalentInsightFill,
  requestHorizonItemsFill,
  mergeHorizonItemsIntoEmployees,
  fillPersonDevelopmentPlanByHorizons,
  repairDevelopmentPlanItems,
  normalizeOutputLanguage,
  getHorizonMeta,
  HORIZON_META_ZH,
  HORIZON_META_EN,
  unwrapCompletionData,
  parseJsonLoose
};
