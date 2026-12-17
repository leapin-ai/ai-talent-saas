const fp = require('fastify-plugin');
const pick = require('lodash/pick');
const { getApiBase, openApiRequest, createSignedHeaders } = require('../utils/aiInterviewOpenApi');
const { assertInviteExpiresWithinProject } = require('../utils/invite-expires');
const { parsePerformanceExcel } = require('../utils/parse-performance-excel');
const { buildPerformanceTemplate, buildOrgPathMap } = require('../utils/build-performance-template');
const SCENE = 'talentReview';
const PROJECT_FETCH_LIMIT = 200;
// 与 OpenAPI MANUAL_ROLES 对齐：独立 hr，不把原下级改名为 HR。报告契约仍只有 superior/peer/hr 槽，本仓不编造下级槽或覆盖下级数据。
const MANUAL_ROLES = ['superior', 'peer', 'subordinate', 'hr'];

const toIdString = value => (value == null || value === '' ? '' : String(value));

/** OpenAPI batch-add 用 libphonenumber 校验；非法号码宁可不传（有邮箱时仍可通过 emailOrPhone），避免整批失败 */
const normalizeSyncEmail = email => {
  if (email == null) {
    return undefined;
  }
  const value = String(email).trim().toLowerCase();
  if (!value || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return undefined;
  }
  return value;
};

/** 与前端 FormInfo PhoneNumber(format="string") / flowup 入库一致：`+86 13800138000`（区号与国内号之间有空格） */
const normalizeSyncPhone = phone => {
  if (phone == null) {
    return undefined;
  }
  const raw = String(phone).trim();
  if (!raw) {
    return undefined;
  }
  // 已是 PhoneNumber 字符串：保留「+区号 国内号」
  const spaced = raw.match(/^\+(\d+)\s+(\d+)$/);
  if (spaced) {
    const digits = `${spaced[1]}${spaced[2]}`;
    if (/^1\d{3}555\d{4}$/.test(digits)) {
      return undefined;
    }
    return `+${spaced[1]} ${spaced[2]}`;
  }
  const digits = raw.replace(/\D/g, '');
  if (!digits) {
    return undefined;
  }
  // NANP 虚构 555：OpenAPI libphonenumber 必拒
  if (/^1\d{3}555\d{4}$/.test(digits)) {
    return undefined;
  }
  // 已带 86 的大陆号（有无 +、有无空格）→ +86 国内号
  if (/^86\d{11}$/.test(digits)) {
    return `+86 ${digits.slice(2)}`;
  }
  // 无 + 的纯国内 11 位才补 +86；勿把 +1… 等国际号误判成大陆号
  if (!raw.startsWith('+') && /^1\d{10}$/.test(digits)) {
    return `+86 ${digits}`;
  }
  // 其他国际号：压成 +digits
  if (raw.startsWith('+') && digits.length >= 10 && digits.length <= 15) {
    return `+${digits}`;
  }
  return undefined;
};

module.exports = fp(async (fastify, options) => {
  const { services } = fastify[options.name];
  const models = fastify[options.name].models;
  const tenantModels = fastify.tenant.models;

  const request = async (tenantId, pathname, requestOptions) => {
    const credentials = await services.talentReviewSetting.getCredentials(tenantId);
    return openApiRequest(credentials, pathname, requestOptions);
  };

  /** 优先取客户默认数字人；列表已按 isDefault 前置 */
  const defaultDigitalId = async tenantId => {
    const digitals = await request(tenantId, 'client/digital/list', { query: { perPage: 100, currentPage: 1 } });
    const rows = digitals?.pageData || [];
    const preferred = rows.find(row => row.isDefault) || rows[0];
    return preferred?.digitalId || preferred?.digital?.id;
  };

  const fetchDashboard = async (tenantId, query) => {
    try {
      return await request(tenantId, 'statistics/talent-review-dashboard', { query });
    } catch (e) {
      fastify.log.warn(`talent-review-dashboard failed: ${e.message}`);
      return null;
    }
  };

  /** 列表进度：邀请数 / 已提交 取 inviteStats，已评估取报告数 */
  const projectList = async ({ tenantId }) => {
    const { pageData = [], totalCount = 0 } =
      (await request(tenantId, 'project/list', {
        query: { perPage: PROJECT_FETCH_LIMIT, currentPage: 1, filter: { scene: SCENE } }
      })) || {};
    const projectIds = pageData.map(item => item.id).filter(Boolean);
    const dashboard = projectIds.length ? await fetchDashboard(tenantId, { projectIds: projectIds.join(',') }) : null;
    const dashboardProjects = new Map((dashboard?.projects || []).map(item => [String(item.projectId), item]));
    const inviteStats = new Map((dashboard?.inviteStats?.byProject || []).map(item => [String(item.projectId), item]));
    return {
      totalCount,
      memberTotal: dashboard?.inventoryScale?.memberTotal ?? null,
      pageData: pageData.map(item => {
        const stat = dashboardProjects.get(String(item.id)) || {};
        const invite = inviteStats.get(String(item.id)) || {};
        return Object.assign({}, item, {
          progress: {
            members: stat.memberCount ?? 0,
            invited: invite.total ?? 0,
            submitted: invite.used ?? 0,
            evaluated: stat.reportCount ?? 0
          }
        });
      })
    };
  };

  const projectDetail = ({ tenantId, id }) => request(tenantId, 'project/detail', { query: { id } });

  const projectStatus = ({ tenantId, id, status }) => request(tenantId, 'client/project/status', { method: 'POST', body: { id, status } });

  /** AI 面试 project-question/create 按 questionIds 全量同步（多删少补），可用于创建与编辑 */
  const syncQuestions = async ({ tenantId, projectId, questions = [], setting = {} }) => {
    const questionGroups = {};
    const questionIds = [];
    questions.forEach(item => {
      if (!item?.questionDigitalId) {
        return;
      }
      const id = String(item.questionDigitalId);
      if (questionIds.includes(id)) {
        return;
      }
      questionIds.push(id);
      if (Array.isArray(item.dimensionTypes) && item.dimensionTypes.length) {
        questionGroups[id] = { projectDimension: item.dimensionTypes };
      }
    });
    if (!questionIds.length) {
      return;
    }
    await request(tenantId, 'client/project-question/create', {
      method: 'POST',
      body: {
        projectId,
        questionIds,
        questionGroups,
        dimensions: setting.dimensions,
        dimensionWeight: setting.dimensionWeight,
        nineSquareGrid: setting.nineSquareGrid,
        enableManualScore: setting.enableManualScore,
        scoreSourceWeight: setting.scoreSourceWeight,
        manualRoleWeight: setting.manualRoleWeight
      }
    });
  };

  /**
   * 与 AI 面试 CreateFromModel 相同的三步：建项目（closed）→ 关联题目 → 开启
   * questions: [{ questionDigitalId, dimensionTypes }]
   */
  const projectCreate = async ({ tenantId, data }) => {
    const { questions = [], setting = {}, ...projectData } = data;
    const digitalId = data.digitalId || (await defaultDigitalId(tenantId));
    if (!digitalId) {
      throw new Error('AI 面试客户下没有可用的数字人');
    }
    const project = await request(tenantId, 'client/project/create', {
      method: 'POST',
      body: Object.assign({}, projectData, {
        scene: SCENE,
        digitalId,
        status: 'closed',
        setting
      })
    });
    await syncQuestions({ tenantId, projectId: project.id, questions, setting });
    await projectStatus({ tenantId, id: project.id, status: 'open' });
    return project;
  };

  /** 「盘点信息」与「评估设置」可改的 setting 字段；其余（对象信息、盘点维度）仅客户端创建的项目可改 */
  const ADMIN_EDITABLE_SETTING = ['owner', 'options', 'enableManualScore', 'scoreSourceWeight', 'manualRoleWeight', 'nineSquareGrid'];

  /** 仅草稿（closed）可编辑；admin 创建的项目只改盘点信息与评估设置，不改对象信息、维度与题目 */
  const projectSave = async ({ tenantId, data }) => {
    const { id, questions, questionModelId, setting = {} } = data;
    const project = await projectDetail({ tenantId, id });
    if (!project) {
      throw new Error('项目不存在');
    }
    if (project.status !== 'closed') {
      throw new Error('仅草稿项目可以编辑');
    }
    const editable = project.sourceType === 'client';
    const nextSetting = editable ? Object.assign({}, setting) : pick(setting, ADMIN_EDITABLE_SETTING);
    // options 与已有合并，避免整对象覆盖冲掉其它扩展字段
    nextSetting.options = Object.assign({}, project.setting?.options || {}, setting.options || {});
    const body = Object.assign(pick(data, ['name', 'language', 'description', 'startTime', 'endTime']), { id, setting: nextSetting });
    if (editable && questionModelId) {
      body.questionModelId = questionModelId;
    }
    const result = await request(tenantId, 'client/project/save', { method: 'POST', body });
    if (editable && Array.isArray(questions)) {
      await syncQuestions({ tenantId, projectId: id, questions, setting: nextSetting });
    }
    // 与 projectCreate 一致：草稿保存完成后开启，列表才从「草稿」变为「进行中」
    await projectStatus({ tenantId, id, status: 'open' });
    return result;
  };

  const projectOrg = ({ tenantId, id }) => request(tenantId, 'project/org', { query: { id } });

  const projectReport = ({ tenantId, id, locale }) =>
    request(tenantId, 'statistics/talent-review-dashboard', {
      query: { projectIds: id, focusProjectId: id, locale }
    });

  const modelList = ({ tenantId, perPage = 100, currentPage = 1, filter = {} }) =>
    request(tenantId, 'client/question-model/list', {
      query: { perPage, currentPage, filter: Object.assign({ type: SCENE }, filter) }
    });

  const modelDetail = ({ tenantId, id }) => request(tenantId, 'client/question-model/detail', { query: { id } });

  /** 客户已分配数字人列表（选题前先选数字人；含 isDefault） */
  const digitalList = async ({ tenantId }) => {
    const result = await request(tenantId, 'client/digital/list', { query: { perPage: 100, currentPage: 1 } });
    return {
      pageData: (result?.pageData || [])
        .map(row => {
          const id = row.digitalId || row.digital?.id;
          if (!id) {
            return null;
          }
          return {
            id: String(id),
            name: row.digital?.name || row.name || String(id),
            language: row.digital?.language || row.language || null,
            cover: row.digital?.cover || row.cover || null,
            isDefault: !!row.isDefault
          };
        })
        .filter(Boolean)
    };
  };

  /** 选题：必须先传 digitalId，只返回该数字人已转换的题目 */
  const modelQuestions = async ({ tenantId, questionModelId, language, digitalId }) => {
    if (!digitalId) {
      throw Object.assign(new Error('请先选择数字人'), { statusCode: 400 });
    }
    const result = await request(tenantId, 'client/question-model/digital-list', {
      query: {
        questionModelId,
        perPage: 200,
        currentPage: 1,
        filter: Object.assign({ scene: SCENE, digitalId: String(digitalId) }, language ? { language } : {})
      }
    });
    return {
      digitalId: String(digitalId),
      pageData: (result?.pageData || []).map(item => {
        const digitals = item.questionDigitals || [];
        const matched = digitals.find(d => String(d.digitalId || d.digital?.id || '') === String(digitalId));
        return {
          id: item.id,
          title: item.title,
          answerType: item.answerType,
          language: item.language,
          groups: item.groups || [],
          questionDigitalId: matched?.id || digitals[0]?.id || null
        };
      })
    };
  };

  /** 本租户组织树 + 在职员工；与负责人选人共用 employee.orgSelectSource */
  const orgSource = async ({ tenantId }) => services.employee.orgSelectSource({ tenantId });

  const buildOrgPath = (orgMap, orgId, fallback) => {
    const names = [];
    const seen = new Set();
    let current = orgMap.get(orgId);
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      names.unshift(String(current.name || '').replace(/\//g, '-'));
      current = current.parentId ? orgMap.get(current.parentId) : null;
    }
    return names.filter(Boolean).join('/') || fallback;
  };

  const listMembers = orgData => (orgData?.pageData || []).filter(item => item.nodeType === 'member');

  const findMember = (members, employee) =>
    members.find(member => {
      if (member.employeeNo && String(member.employeeNo) === employee.id) {
        return true;
      }
      if (employee.email && member.email && String(member.email).toLowerCase() === String(employee.email).toLowerCase()) {
        return true;
      }
      return !!(employee.phone && member.phone && String(member.phone) === String(employee.phone));
    });

  const syncOrgMembers = async ({ tenantId, id, employeeIds = [], evaluators = {} }) => {
    const source = await orgSource({ tenantId });
    const employeeMap = new Map(source.employees.map(item => [item.id, item]));
    const orgMap = new Map(source.orgs.map(item => [item.id, item]));
    const tenant = await tenantModels.tenant.findByPk(tenantId, { attributes: ['name'] });
    const fallbackPath = tenant?.name || 'Organization';

    const participantIds = [...new Set(employeeIds.map(String))].filter(item => employeeMap.has(item));
    if (!participantIds.length) {
      throw new Error('请选择参与人');
    }
    const evaluatorIds = new Set();
    participantIds.forEach(employeeId => {
      Object.values(evaluators[employeeId] || {}).forEach(value => {
        if (value && employeeMap.has(String(value))) {
          evaluatorIds.add(String(value));
        }
      });
    });
    const syncIds = [...new Set([...participantIds, ...evaluatorIds])];

    let orgData = await projectOrg({ tenantId, id });
    let members = listMembers(orgData);
    const leaderPaths = new Set();
    const items = syncIds
      .map(employeeId => employeeMap.get(employeeId))
      .filter(employee => !findMember(members, employee))
      .map(employee => {
        const org = employee.orgId ? orgMap.get(employee.orgId) : null;
        const orgPath = buildOrgPath(orgMap, employee.orgId, fallbackPath);
        const isLeader = !!(org && employee.tenantUserId && org.leaderUserId === employee.tenantUserId && !leaderPaths.has(orgPath));
        if (isLeader) {
          leaderPaths.add(orgPath);
        }
        return {
          orgPath,
          name: employee.name,
          employeeNo: employee.id,
          email: normalizeSyncEmail(employee.email),
          phone: normalizeSyncPhone(employee.phone),
          position: employee.position || undefined,
          isLeader
        };
      });
    if (items.length) {
      await request(tenantId, 'project/org/batch-add', { method: 'POST', body: { id, items } });
      orgData = await projectOrg({ tenantId, id });
      members = listMembers(orgData);
    }

    const memberIdOf = employeeId => {
      const member = findMember(members, employeeMap.get(employeeId));
      return member ? toIdString(member.memberId) : '';
    };
    return { participantIds, members, memberIdOf };
  };

  const buildScoreItems = ({ participantIds, memberIdOf, evaluators, preview, result }) => {
    const scoreItems = [];
    (preview?.items || []).forEach(previewItem => {
      const rateeMemberId = toIdString(previewItem.memberId);
      const employeeId = participantIds.find(item => memberIdOf(item) === rateeMemberId);
      const chosen = evaluators[employeeId] || {};
      const required = previewItem.requiredRoles || [];
      const selections = {};
      const selfRoles = [];
      const roles = [...new Set([...required, ...['superior', 'peer', 'hr'].filter(role => chosen[role])])];
      roles.forEach(role => {
        const memberId = chosen[role] ? memberIdOf(String(chosen[role])) : '';
        if (memberId && memberId === rateeMemberId) {
          selfRoles.push(role);
          return;
        }
        if (memberId) {
          selections[role] = memberId;
        } else if (role === 'superior' && required.includes('superior') && previewItem.defaultSuperiorId) {
          const fallback = toIdString(previewItem.defaultSuperiorId);
          if (fallback && fallback !== rateeMemberId) {
            selections[role] = fallback;
          }
        }
      });
      if (selfRoles.length) {
        result.errors.push({
          memberId: previewItem.memberId,
          name: previewItem.ratee?.name,
          missing: selfRoles,
          reason: 'scorerCannotBeSelf'
        });
        return;
      }
      const missing = required.filter(role => !selections[role]);
      if (missing.length) {
        result.errors.push({ memberId: previewItem.memberId, name: previewItem.ratee?.name, missing });
        return;
      }
      if (Object.keys(selections).length) {
        scoreItems.push({ memberId: rateeMemberId, selections });
      }
    });
    (preview?.errors || []).forEach(item => result.errors.push(item));
    return scoreItems;
  };

  /** 合并 flowup save/send-batch 的部分失败，避免前端误以为全部成功 */
  const mergeScoreBatchResult = (result, batchResult, successKey) => {
    const succeeded = Array.isArray(batchResult?.results) ? batchResult.results.length : 0;
    result[successKey] = succeeded;
    (batchResult?.errors || []).forEach(item => {
      result.errors.push({
        memberId: item.memberId,
        name: item.name,
        message: item.message,
        reason: 'batchFailed'
      });
    });
  };

  /**
   * 仅保存评价人配置：同步组织人员后调用 OpenAPI manual-score-invite-save-batch，不发送参与人/评估邀请。
   * evaluators: { [employeeId]: { superior, peer, hr } }，值为员工 id，服务端映射为组织 memberId。
   */
  const saveEvaluators = async ({ tenantId, id, employeeIds = [], evaluators = {} }) => {
    const project = await projectDetail({ tenantId, id });
    const { participantIds, memberIdOf } = await syncOrgMembers({ tenantId, id, employeeIds, evaluators });
    const result = { saved: 0, errors: [] };
    if (!project?.setting?.enableManualScore) {
      return result;
    }
    const memberIds = participantIds.map(memberIdOf).filter(Boolean);
    const preview = await request(tenantId, 'project/manual-score-invite-preview-batch', { method: 'POST', body: { memberIds } });
    const scoreItems = buildScoreItems({ participantIds, memberIdOf, evaluators, preview, result });
    if (scoreItems.length) {
      const batchResult = await request(tenantId, 'project/manual-score-invite-save-batch', {
        method: 'POST',
        body: { items: scoreItems, scoredRolePolicy: 'ignore' }
      });
      mergeScoreBatchResult(result, batchResult, 'saved');
    }
    return result;
  };

  /** 项目已到开始时间（无 startTime 视为已开始） */
  const hasProjectStarted = project => {
    if (!project?.startTime) return true;
    const start = new Date(project.startTime).getTime();
    return !Number.isNaN(start) && Date.now() >= start;
  };

  /**
   * 发送邀请：把选中员工与评估人同步进盘点组织 → 邀请参与人 → 按需发送/保存人工评估邀请
   * - 已开始：立即 batch-invite（发通知）+ send-batch
   * - 未开始：仍落库 batch-invite（flowup 延后到 startTime 发通知）+ save-batch；到点后由 flowup 补发评估邀请
   * evaluators: { [employeeId]: { superior, peer, hr } }，值为员工 id
   */
  const invite = async ({ tenantId, id, employeeIds = [], evaluators = {}, expires, needNotice = true, contact, contactDetails }) => {
    const project = await projectDetail({ tenantId, id });
    assertInviteExpiresWithinProject({ expires, project });

    const contactName = contact == null ? undefined : String(contact).trim();
    const contactInfo = contactDetails == null ? undefined : String(contactDetails).trim();
    if (contactName !== undefined || contactInfo !== undefined) {
      await request(tenantId, 'client/project/save', {
        method: 'POST',
        body: {
          id,
          setting: {
            contact: contactName || '',
            contactDetails: contactInfo || ''
          }
        }
      });
    }

    const started = hasProjectStarted(project);
    const { participantIds, memberIdOf } = await syncOrgMembers({ tenantId, id, employeeIds, evaluators });
    const memberIds = participantIds.map(memberIdOf).filter(Boolean);
    await request(tenantId, 'project/org/batch-invite', {
      method: 'POST',
      body: Object.assign({ id, memberIds, needNotice }, expires ? { expires } : {})
    });

    const result = {
      invited: memberIds.length,
      scoreInvited: 0,
      errors: [],
      deferred: !started,
      scheduledAt: !started && project.startTime ? project.startTime : null
    };
    if (!project?.setting?.enableManualScore) {
      return result;
    }
    const preview = await request(tenantId, 'project/manual-score-invite-preview-batch', { method: 'POST', body: { memberIds } });
    const scoreItems = buildScoreItems({ participantIds, memberIdOf, evaluators, preview, result });
    if (scoreItems.length) {
      // 未开始只保存评价人；到点随参与人首封邀请一并补发
      const scoreApi = started ? 'project/manual-score-invite-send-batch' : 'project/manual-score-invite-save-batch';
      const batchResult = await request(tenantId, scoreApi, {
        method: 'POST',
        body: { items: scoreItems, scoredRolePolicy: 'ignore' }
      });
      mergeScoreBatchResult(result, batchResult, 'scoreInvited');
    }
    return result;
  };

  const resolveMemberIds = ({ memberId, memberIds }) => {
    const ids = Array.isArray(memberIds) ? memberIds : memberId != null && memberId !== '' ? [memberId] : [];
    return [...new Set(ids.map(item => String(item)).filter(Boolean))];
  };

  const resendMember = async ({ tenantId, id, memberId, memberIds, expires }) => {
    const project = await projectDetail({ tenantId, id });
    assertInviteExpiresWithinProject({ expires, project });
    const ids = resolveMemberIds({ memberId, memberIds });
    if (!ids.length) {
      throw Object.assign(new Error('请选择参与人'), { statusCode: 400 });
    }
    return request(tenantId, 'project/org/batch-invite', {
      method: 'POST',
      body: Object.assign({ id, memberIds: ids, needNotice: true }, expires ? { expires } : {})
    });
  };

  /** 未开始项目可删除参与人（转 open-api org/batch-remove） */
  const removeMember = async ({ tenantId, id, memberId, memberIds }) => {
    const project = await projectDetail({ tenantId, id });
    const start = project?.startTime ? new Date(project.startTime).getTime() : NaN;
    const notStarted = !Number.isNaN(start) && Date.now() < start;
    if (!notStarted) {
      throw Object.assign(new Error('仅未开始的项目可删除参与人'), { statusCode: 400 });
    }
    const ids = resolveMemberIds({ memberId, memberIds });
    if (!ids.length) {
      throw Object.assign(new Error('请选择参与人'), { statusCode: 400 });
    }
    return request(tenantId, 'project/org/batch-remove', {
      method: 'POST',
      body: { id, memberIds: ids }
    });
  };

  /** 个人报告：面试详情 + flowup 远程组件地址（remote-module-config.json 在 AI 面试前端站点根下） */
  const interviewReport = async ({ tenantId, id }) => {
    const credentials = await services.talentReviewSetting.getCredentials(tenantId);
    const interview = await openApiRequest(credentials, 'project/interview-detail', { query: { id } });
    const remote = await services.talentReviewSetting.getRemote({ origin: credentials.origin });
    return { interview, remote, apiHost: getApiBase(credentials.apiUrl) };
  };

  /** 项目盘点报告页：项目详情 + 远程组件地址（前端嵌入 InventoryOverview） */
  const projectReportView = async ({ tenantId, id }) => {
    const credentials = await services.talentReviewSetting.getCredentials(tenantId);
    const project = await projectDetail({ tenantId, id });
    const remote = await services.talentReviewSetting.getRemote({ origin: credentials.origin });
    return { project, remote, apiHost: getApiBase(credentials.apiUrl) };
  };

  /** 嵌入组件请求签名转发：仅允许 open-api/client/*（与 micro-hire 一致） */
  const AI_INTERVIEW_PROXY_PATHS = [/^open-api\/client\/[a-z0-9-]+(\/[a-z0-9-]+)*$/i];
  const proxyAiInterviewRequest = async ({ tenantId, path, search, method, body }) => {
    if (!AI_INTERVIEW_PROXY_PATHS.some(pattern => pattern.test(path || ''))) {
      const error = new Error('AI interview proxy path is not allowed');
      error.statusCode = 403;
      throw error;
    }
    const credentials = await services.talentReviewSetting.getCredentials(tenantId);
    const apiBase = getApiBase(credentials.apiUrl).replace(/\/+$/, '');
    const url = new URL(`${apiBase}/${String(path || '').replace(/^\/+/, '')}`);
    url.search = search || '';
    let response;
    try {
      response = await fetch(url.toString(), {
        method,
        headers: createSignedHeaders(credentials),
        body: method === 'GET' || body == null ? undefined : JSON.stringify(body)
      });
    } catch (e) {
      const error = new Error(e.message || 'AI interview open-api proxy failed');
      error.statusCode = 500;
      throw error;
    }
    const text = await response.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch (e) {
      data = null;
    }
    // 宿主 ajax 遇到 401 会跳登录；AI 面试侧鉴权失败不能当成宿主登录失效
    if (response.status === 401 || [401, 510].includes(data?.code)) {
      return { status: 403, text: JSON.stringify({ code: 403, msg: data?.msg || data?.message || 'AI interview open-api unauthorized' }) };
    }
    return { status: response.status, text };
  };

  const resendEvaluator = ({ tenantId, memberId, role }) => {
    if (!MANUAL_ROLES.includes(role)) {
      throw new Error('评估角色不正确');
    }
    return request(tenantId, 'project/manual-score-invite-resend', { method: 'POST', body: { memberId, role } });
  };

  /** saas 解析 Excel，再把 rows 交给 flowup performance-import */
  const resolvePerformanceRows = ({ file, scoreScale }) => {
    const contentBase64 = file?.contentBase64;
    if (!contentBase64) {
      throw Object.assign(new Error('请上传绩效 Excel 文件'), { statusCode: 400 });
    }
    try {
      return parsePerformanceExcel(contentBase64, scoreScale);
    } catch (e) {
      throw Object.assign(e, { statusCode: e.statusCode || 400 });
    }
  };

  /** 只保留已邀请参与人（有 invite）的行；评估人/无关工号忽略（不转发 flowup、不新建） */
  const keepParticipantPerformanceRows = async ({ tenantId, id, rows }) => {
    const orgData = await projectOrg({ tenantId, id });
    const participantNos = new Set(
      listMembers(orgData)
        .filter(item => item.invite)
        .map(item => (item.employeeNo == null ? '' : String(item.employeeNo).trim()))
        .filter(Boolean)
    );
    const kept = [];
    let skippedCount = 0;
    for (const row of rows || []) {
      const employeeNo = row?.employeeNo == null ? '' : String(row.employeeNo).trim();
      if (employeeNo && participantNos.has(employeeNo)) {
        kept.push(row);
      } else {
        skippedCount += 1;
      }
    }
    return { rows: kept, skippedCount };
  };

  const performanceUpload = async ({ tenantId, id, file, scoreScale }) => {
    const parsed = resolvePerformanceRows({ file, scoreScale });
    const { rows } = await keepParticipantPerformanceRows({ tenantId, id, rows: parsed.rows });
    if (!rows.length) {
      throw Object.assign(new Error('Excel 中没有匹配参与人的绩效数据'), { statusCode: 400 });
    }
    return request(tenantId, 'project/performance-import', {
      method: 'POST',
      body: { id, rows, scoreScale: parsed.scoreScale }
    });
  };

  const performanceUploadPreview = async ({ tenantId, id, file, scoreScale }) => {
    const parsed = resolvePerformanceRows({ file, scoreScale });
    // 创建项目尚未有 id：仅返回本地解析结果供前端预览（尚无参与人可对齐）
    if (!id) {
      return {
        rows: parsed.rows,
        scoreScale: parsed.scoreScale,
        totalCount: parsed.rows.length
      };
    }
    const { rows, skippedCount } = await keepParticipantPerformanceRows({ tenantId, id, rows: parsed.rows });
    if (!rows.length) {
      return {
        rows: [],
        scoreScale: parsed.scoreScale,
        totalCount: 0,
        memberCount: 0,
        skippedCount,
        newMemberCount: 0
      };
    }
    const preview = await request(tenantId, 'project/performance-import-preview', {
      method: 'POST',
      body: { id, rows, scoreScale: parsed.scoreScale }
    });
    return Object.assign({}, preview, {
      rows,
      scoreScale: parsed.scoreScale,
      totalCount: preview?.totalCount ?? rows.length,
      memberCount: preview?.memberCount ?? rows.length,
      skippedCount,
      newMemberCount: 0
    });
  };

  /** 有 id：按盘点组织已添加成员预填行；无 id：空白可填行模版（不依赖 flowup 文件流） */
  const exportPerformanceTemplate = async ({ tenantId, id, scoreScale, locale }) => {
    let scale = scoreScale;
    let lang = locale;
    let members = [];
    let getPath = () => '';

    if (id) {
      const [project, orgData] = await Promise.all([projectDetail({ tenantId, id }), projectOrg({ tenantId, id })]);
      if (project?.setting?.enablePerformance === false) {
        throw Object.assign(new Error('项目未开启绩效'), { statusCode: 400 });
      }
      if (scale == null || String(scale).trim() === '') {
        scale = project?.setting?.scoreScale || '100';
      }
      if (!lang) {
        lang = project?.language;
      }
      const pageData = orgData?.pageData || [];
      const orgs = pageData.filter(item => item.nodeType === 'org');
      getPath = buildOrgPathMap(orgs);
      // 与参与人列表一致：仅已邀请的盘点对象；评估人会 batch-add 进组织但无 invite
      members = pageData
        .filter(item => item.nodeType === 'member' && item.invite)
        .map(item => ({
          employeeNo: item.employeeNo || '',
          name: item.name || '',
          organizationId: item.organizationId,
          position: item.position || '',
          tenure: item.tenure || item.companyTenure || ''
        }));
    }

    return buildPerformanceTemplate({ scale, locale: lang, members, getPath });
  };

  const performanceList = ({ tenantId, id }) => request(tenantId, 'project/performance-list', { query: { id } });

  /** 单人修改绩效总分（转 open-api performance-save） */
  const performanceSave = async ({ tenantId, id, memberId, totalScore, scoreScale }) => {
    const project = await projectDetail({ tenantId, id });
    if (project?.setting?.enablePerformance === false) {
      throw Object.assign(new Error('项目未开启绩效'), { statusCode: 400 });
    }
    return request(tenantId, 'project/performance-save', {
      method: 'POST',
      body: Object.assign(
        { id, memberId: String(memberId), totalScore },
        scoreScale != null && scoreScale !== '' ? { scoreScale: String(scoreScale) } : {}
      )
    });
  };

  Object.assign(fastify[options.name].services, {
    talentReview: {
      projectList,
      projectDetail,
      projectCreate,
      projectSave,
      projectStatus,
      projectOrg,
      projectReport,
      projectReportView,
      proxyAiInterviewRequest,
      modelList,
      modelDetail,
      modelQuestions,
      digitalList,
      orgSource,
      invite,
      saveEvaluators,
      performanceUpload,
      performanceUploadPreview,
      exportPerformanceTemplate,
      performanceList,
      performanceSave,
      resendMember,
      resendEvaluator,
      removeMember,
      interviewReport
    }
  });
});
