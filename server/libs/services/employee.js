const fp = require('fastify-plugin');
const omit = require('lodash/omit');
const get = require('lodash/get');
const { UNGROUPED_ORG_ID, buildPositionOrgMap, resolveDepartmentOrgId, collectOrgSubtreeIds, assignEmployeeOrgId } = require('../utils/employee-department');
const { buildEmployeeImportTemplate, parseEmployeeExcel } = require('../utils/parse-employee-excel');
const { buildOrgNameMap, buildPositionNameMap, resolveImportRefs } = require('../utils/employee-import-refs');
const {
  matchEmployeeToTenantUser,
  hasContact,
  normalizeEmail,
  normalizePhone,
  normalizeName
} = require('../utils/employee-user-match');
const { resolveEnsureOutcome } = require('../utils/employee-ensure-outcome');
const { resolveOrgLeaderEmployees, climbOrgLeaderEmployees, buildLeaderLookupMaps } = require('../utils/resolve-org-leader-employees');
const { explicitParticipatingManager, positionManagerFromOptions } = require('../utils/position-manager');
const { latestTimestamp, sortPeopleReadinessList } = require('../utils/people-readiness-list-sort');

/**
 * 获取员工所属组织 ID 列表
 */
const getEmployeeOrgIds = employee => {
  if (!employee || !Array.isArray(employee.tenantOrgIds)) {
    return [];
  }
  return [...new Set(employee.tenantOrgIds.filter(id => id != null && id !== '').map(String))];
};

/** 表单单选部门可能提交 string，统一成 id 数组 */
const normalizeTenantOrgIds = value => {
  if (value == null || value === '') {
    return [];
  }
  if (Array.isArray(value)) {
    return [
      ...new Set(
        value
          .filter(id => id != null && id !== '')
          .map(id => (typeof id === 'object' ? String(id.id || id.value || '') : String(id)))
          .filter(Boolean)
      )
    ];
  }
  if (typeof value === 'object') {
    const id = value.id || value.value;
    return id != null && id !== '' ? [String(id)] : [];
  }
  return [String(value)];
};

module.exports = fp(async (fastify, options) => {
  const { models, services } = fastify[options.name];
  const tenantServices = fastify.tenant.services;
  const tenantModels = fastify.tenant.models;
  const { Op } = fastify.sequelize.Sequelize;

  // Performance 相关方法
  const createPerformance = async (authenticatePayload, { employeeId, date, score, evaluatorName, comment }) => {
    const { tenantId } = authenticatePayload;

    const employee = await models.employee.findByPk(employeeId);
    if (!employee || employee.tenantId !== tenantId) {
      throw new Error('未找到员工');
    }

    if (!date || !score || !evaluatorName) {
      throw new Error('评价日期、分数和评价人不能为空');
    }

    return await models.performance.create({
      employeeId,
      tenantId,
      date,
      score,
      evaluatorName,
      comment
    });
  };

  const performanceList = async (authenticatePayload, { employeeId, perPage = 20, currentPage = 1 }) => {
    const { tenantId } = authenticatePayload;

    const employee = await models.employee.findByPk(employeeId);
    if (!employee || employee.tenantId !== tenantId) {
      throw new Error('未找到员工');
    }

    const { count, rows } = await models.performance.findAndCountAll({
      where: { employeeId, tenantId },
      offset: perPage * (currentPage - 1),
      limit: perPage,
      order: [['date', 'DESC']]
    });

    return {
      pageData: rows,
      totalCount: count
    };
  };

  const performanceDetail = async (authenticatePayload, { id }) => {
    const { tenantId } = authenticatePayload;
    const performance = await models.performance.findByPk(id);

    if (!performance || performance.tenantId !== tenantId) {
      throw new Error('未找到绩效评价');
    }

    return performance;
  };

  const savePerformance = async (authenticatePayload, { id, ...data }) => {
    const performance = await performanceDetail(authenticatePayload, { id });
    await performance.update(omit(data, ['tenantId', 'employeeId']));
    return performance;
  };

  const removePerformance = async (authenticatePayload, { id }) => {
    const performance = await performanceDetail(authenticatePayload, { id });
    await performance.destroy();
  };

  const create = async (authenticatePayload, { name, phone, email, tenantOrgIds, ...data }) => {
    const { tenantId } = authenticatePayload;

    if (!name) {
      throw new Error('姓名不能为空');
    }

    if (!(email || phone)) {
      throw new Error('手机号或邮箱不能同时为空');
    }

    if (email && (await models.employee.count({ where: { email, tenantId } })) > 0) {
      throw new Error('邮箱不能重复');
    }

    if (phone && (await models.employee.count({ where: { phone, tenantId } })) > 0) {
      throw new Error('手机号不能重复');
    }

    return await models.employee.create(
      Object.assign({}, data, {
        tenantId,
        name,
        phone: phone || '',
        email: email || '',
        status: data.status || 'ACTIVE',
        options: data.options || {},
        resumes: data.resumes || [],
        tenantOrgIds: normalizeTenantOrgIds(tenantOrgIds)
      })
    );
  };

  const detail = async (authenticatePayload, { id }) => {
    const { tenantId } = authenticatePayload;
    const employee = await models.employee.findByPk(id, {
      include: [models.profile, models.performance]
    });
    if (!employee) {
      throw new Error('未找到员工');
    }
    if (employee.tenantId !== tenantId) {
      throw new Error('未找到员工');
    }

    const aiSuggest = await models.aiSuggest.findOne({
      where: {
        tenantId,
        employeeId: employee.id
      }
    });

    const normalizePositionRef = item => {
      if (item == null || item === '') return null;
      if (typeof item === 'object') {
        return item.id || item.name || item.value || null;
      }
      return item;
    };
    const intentionRefs = (get(employee, 'profile.intentionPosition') || []).map(normalizePositionRef).filter(Boolean);
    const currentPositionRef = normalizePositionRef(get(employee, 'options.position'));
    const positionEnums = await services.position.enums(authenticatePayload, {
      ids: [currentPositionRef, ...intentionRefs].filter(Boolean),
      names: [
        ...intentionRefs,
        ...(get(employee, 'profile.promotionHistory') || []).map(({ occupation }) => occupation),
        get(aiSuggest, 'shortTerm.target_position'),
        get(aiSuggest, 'longTerm.target_position'),
        get(aiSuggest, 'matchPosition.target_position')
      ].filter(item => !!item)
    });

    const employeeOrgIds = getEmployeeOrgIds(employee);
    const positionOrgIds = positionEnums.map(item => item.tenantOrgId).filter(id => id != null && id !== '');
    const orgEnums = await fastify.tenant.services.org.enums(authenticatePayload, {
      ids: [...new Set([...employeeOrgIds, ...positionOrgIds.map(String)])]
    });

    employee.setDataValue('aiSuggest', aiSuggest);
    employee.setDataValue('positionEnums', positionEnums);
    employee.setDataValue('orgEnums', orgEnums);

    return employee;
  };

  const myDetail = async authenticatePayload => {
    const { tenantId, id: tenantUserId } = authenticatePayload;
    if (!tenantUserId) {
      return null;
    }
    const employee = await models.employee.findOne({
      where: { tenantUserId, tenantId },
      attributes: ['id']
    });
    if (!employee) {
      return null;
    }
    return detail(authenticatePayload, { id: employee.id });
  };

  const save = async (authenticatePayload, { id, name, phone, email, ...data }) => {
    const employee = await detail(authenticatePayload, { id });
    const { tenantId } = authenticatePayload;

    if (!(data.email || data.phone || email || phone)) {
      throw new Error('手机号或邮箱不能同时为空');
    }

    const updateEmail = data.email !== undefined ? data.email : email;
    const updatePhone = data.phone !== undefined ? data.phone : phone;

    if (updateEmail && (await models.employee.count({ where: { email: updateEmail, tenantId, id: { [Op.not]: employee.id } } })) > 0) {
      throw new Error('邮箱不能重复');
    }

    if (updatePhone && (await models.employee.count({ where: { phone: updatePhone, tenantId, id: { [Op.not]: employee.id } } })) > 0) {
      throw new Error('手机号不能重复');
    }

    const patch = Object.assign({}, omit(data, ['tenantId', 'createdAt', 'updatedAt']), name && { name }, updateEmail && { email: updateEmail }, updatePhone && { phone: updatePhone });
    if (Object.prototype.hasOwnProperty.call(patch, 'tenantOrgIds')) {
      patch.tenantOrgIds = normalizeTenantOrgIds(patch.tenantOrgIds);
    }
    await employee.update(patch);
    return employee;
  };

  const remove = async (authenticatePayload, { id }) => {
    const employee = await detail(authenticatePayload, { id });
    await employee.destroy();
  };

  const setStatus = async (authenticatePayload, { id, status }) => {
    const employee = await detail(authenticatePayload, { id });
    const validStatuses = ['ACTIVE', 'RESIGN', 'STOP_SALARY', 'RETIRE', 'INTERN', 'PRE_EMPLOYEE'];
    if (!validStatuses.includes(status)) {
      throw new Error('状态值无效');
    }

    if (status === 'RESIGN') {
      await employee.update({ status, terminationDate: new Date() });
    } else {
      await employee.update({ status });
    }
    return employee;
  };

  const resolvePositionId = value => {
    if (value == null || value === '') {
      return null;
    }
    const id = typeof value === 'object' ? value.id : value;
    if (id == null || id === '') {
      return null;
    }
    const str = String(id);
    return /^\d+$/.test(str) ? str : null;
  };

  const yearsInRole = hireDate => {
    if (!hireDate) {
      return null;
    }
    const start = new Date(hireDate);
    if (Number.isNaN(start.getTime())) {
      return null;
    }
    const years = (Date.now() - start.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
    if (years < 0) {
      return 0;
    }
    return Math.max(0, Math.floor(years));
  };

  const normalizeReadiness = value => {
    if (value == null || value === '') {
      return null;
    }
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return null;
    }
    return Math.min(100, Math.max(0, Math.round(num)));
  };

  const resolveAssessmentStatus = (assessment, now = Date.now()) => {
    if (!assessment) {
      return 'never';
    }
    const status = assessment.status || '';
    const interviewStatus = assessment.interviewData?.interviewStatus;
    const interviewDone = ['completed', 'ended', 'done', 'submitted'].includes(String(interviewStatus || '').toLowerCase());
    const assessmentDone = ['submitted', 'approved', 'generating', 'closed'].includes(status);
    if (!assessmentDone && !interviewDone && ['pending', 'interviewing'].includes(status)) {
      return 'inProgress';
    }
    // 完成过一次评估后永久视为已评估（不再按时间降级为需复评/未评估）
    if (assessmentDone || interviewDone) {
      return 'assessed';
    }
    // 有 assessment 记录但状态不明时，仍按已评估展示（兼容历史数据）
    const updatedAt = assessment.updatedAt ? new Date(assessment.updatedAt).getTime() : NaN;
    if (Number.isFinite(updatedAt) || assessment.id) {
      return 'assessed';
    }
    return 'never';
  };

  const resolveCollectInviteAssessmentStatus = (inviteStatus, optionsStatus) => {
    if (inviteStatus === 'done' || optionsStatus === 'done') {
      return 'assessed';
    }
    // invited：就绪度已发出但未打开短链，租户端仍应显示「进行中」
    if (['invited', 'opened', 'filling', 'interviewing'].includes(inviteStatus) || optionsStatus === 'inProgress') {
      return 'inProgress';
    }
    return null;
  };

  const enrichTalentRows = async (authenticatePayload, rows, { positionId } = {}) => {
    const { tenantId } = authenticatePayload;
    const tenantUserIds = [...new Set(rows.map(item => item.tenantUserId).filter(Boolean))];
    const assessmentMap = new Map();
    if (tenantUserIds.length) {
      const assessments = await models.assessment.findAll({
        where: {
          tenantId,
          tenantUserId: { [Op.in]: tenantUserIds }
        }
      });
      assessments.forEach(row => {
        assessmentMap.set(row.tenantUserId, row);
      });
    }

    const employeeIds = [...new Set(rows.map(item => item.id).filter(Boolean))];

    const collectInviteStatusMap = new Map();
    if (employeeIds.length && models.talentCollectInvite) {
      const inviteWhere = {
        tenantId,
        employeeId: { [Op.in]: employeeIds },
        inviteType: 'employee'
      };
      if (positionId) {
        inviteWhere.positionId = positionId;
      }
      const invites = await models.talentCollectInvite.findAll({
        where: inviteWhere,
        attributes: ['employeeId', 'status', 'updatedAt'],
        order: [
          ['updatedAt', 'DESC'],
          ['id', 'DESC']
        ]
      });
      invites.forEach(invite => {
        const key = String(invite.employeeId);
        if (!collectInviteStatusMap.has(key)) {
          collectInviteStatusMap.set(key, invite.status);
        }
      });
    }

    // withTalentAnalysis + positionId 时带上完整分析，供岗位详情「人才行动」与列表对齐率同源
    const analysisMap = new Map();
    const analysisTouchedAt = new Map();
    if (employeeIds.length && models.positionEmployeeSkillAnalysis) {
      const analysisWhere = {
        tenantId,
        employeeId: { [Op.in]: employeeIds }
      };
      if (positionId) {
        analysisWhere.positionId = positionId;
      }
      const analyses = await models.positionEmployeeSkillAnalysis.findAll({
        where: analysisWhere,
        attributes: ['employeeId', 'readiness', 'summary', 'priorityGaps', 'keySkillGaps', 'developmentPlan', 'updatedAt'],
        order: [
          ['updatedAt', 'DESC'],
          ['id', 'DESC']
        ]
      });
      analyses.forEach(row => {
        const key = String(row.employeeId);
        if (!analysisMap.has(key)) {
          analysisTouchedAt.set(key, row.updatedAt);
          analysisMap.set(key, {
            readiness: row.readiness,
            summary: row.summary || '',
            priorityGaps: row.priorityGaps || [],
            keySkillGaps: row.keySkillGaps || [],
            developmentPlan: row.developmentPlan || null
          });
        }
      });
    }
    const analysisReadinessMap = new Map([...analysisMap.entries()].map(([key, value]) => [key, value.readiness]));

    const positionIds = [...new Set(rows.map(item => resolvePositionId(get(item, 'options.position'))).filter(Boolean))];
    const positionStatusMap = new Map();
    if (positionIds.length) {
      const positions = await models.position.findAll({
        where: {
          tenantId,
          id: { [Op.in]: positionIds }
        },
        attributes: ['id', 'status']
      });
      positions.forEach(position => {
        positionStatusMap.set(String(position.id), position.status);
      });
    }

    const now = Date.now();
    return rows.map(row => {
      const plain = row.toJSON ? row.toJSON() : row;
      const options = plain.options && typeof plain.options === 'object' ? plain.options : {};
      const assessment = plain.tenantUserId ? assessmentMap.get(plain.tenantUserId) : null;
      let lastAssessment = resolveAssessmentStatus(assessment, now);
      if (lastAssessment === 'never') {
        const inviteStatus = collectInviteStatusMap.get(String(plain.id));
        const optionsStatus = options.talentCollectAssessment?.status;
        const fromInvite = resolveCollectInviteAssessmentStatus(inviteStatus, optionsStatus);
        if (fromInvite) {
          lastAssessment = fromInvite;
        }
      }
      // 该岗位已有就绪度分析记录 → 视为完成过评估
      const skillAnalysis = analysisMap.get(String(plain.id)) || null;
      const fromAnalysis = skillAnalysis ? normalizeReadiness(skillAnalysis.readiness) : analysisReadinessMap.has(String(plain.id)) ? normalizeReadiness(analysisReadinessMap.get(String(plain.id))) : null;
      if ((lastAssessment === 'never' || lastAssessment === 'inProgress') && (skillAnalysis || analysisReadinessMap.has(String(plain.id)))) {
        lastAssessment = 'assessed';
      }
      const fromOptions = lastAssessment === 'never' || lastAssessment === 'inProgress' ? null : normalizeReadiness(options.readiness);
      const readiness = fromAnalysis != null ? fromAnalysis : fromOptions;
      const rowPositionId = resolvePositionId(options.position);
      const positionPublished = rowPositionId ? positionStatusMap.get(String(rowPositionId)) === 'published' : false;
      return Object.assign({}, plain, {
        site: plain.city || options.site || '',
        inRoleYears: yearsInRole(plain.hireDate),
        lastAssessment,
        readiness,
        positionPublished,
        readinessSortAt: latestTimestamp(plain.updatedAt, assessment && assessment.updatedAt, analysisTouchedAt.get(String(plain.id))),
        ...(skillAnalysis && positionId ? { skillAnalysis } : {})
      });
    });
  };

  /**
   * 列表附加汇报对象（组织负责人上卷，跳过本人）；返回新数组（plain 对象）。
   */
  const attachOrgLeaderManagers = async (tenantId, rows) => {
    if (!rows?.length) {
      return rows || [];
    }
    const list = rows.map(row => (row && typeof row.toJSON === 'function' ? row.toJSON() : row));
    const positionIds = [...new Set(list.map(item => resolvePositionId(get(item, 'options.position'))).filter(Boolean))];
    const positions = positionIds.length
      ? await models.position.findAll({
          where: { tenantId, id: { [Op.in]: positionIds } },
          attributes: ['id', 'tenantOrgId']
        })
      : [];
    const positionOrgMap = buildPositionOrgMap(positions);

    const orgById = new Map();
    if (tenantModels?.org) {
      const orgs = await tenantModels.org.findAll({
        where: { tenantId },
        attributes: ['id', 'parentId', 'leaderUserId', 'options']
      });
      orgs.forEach(org => {
        const plain = org.toJSON ? org.toJSON() : org;
        orgById.set(String(plain.id), {
          id: String(plain.id),
          parentId: plain.parentId != null && plain.parentId !== '' ? String(plain.parentId) : null,
          leaderUserId: plain.leaderUserId != null && plain.leaderUserId !== '' ? String(plain.leaderUserId) : null,
          options: plain.options && typeof plain.options === 'object' ? plain.options : {}
        });
      });
    }

    const activeEmployeesForLeader = await models.employee.findAll({
      where: {
        tenantId,
        status: { [Op.notIn]: ['RESIGN', 'RETIRE'] }
      },
      attributes: ['id', 'name', 'nameEn', 'tenantUserId', 'options']
    });
    const leaderLookup = buildLeaderLookupMaps(activeEmployeesForLeader.map(item => (item.toJSON ? item.toJSON() : item)));

    return list.map(plain => {
      const options = plain.options && typeof plain.options === 'object' ? plain.options : {};
      const departmentOrgId = resolveDepartmentOrgId(plain, positionOrgMap);
      let managerName = '';
      let managerEmployeeId = null;
      if (departmentOrgId) {
        const climbed = climbOrgLeaderEmployees({
          orgId: departmentOrgId,
          orgById,
          ctx: leaderLookup,
          skipEmployeeId: plain.id
        });
        if (climbed.employee) {
          managerName = climbed.employee.name || climbed.employee.nameEn || '';
          managerEmployeeId = climbed.employee.id != null ? String(climbed.employee.id) : null;
        }
      }
      if (!managerName) {
        managerName = options.managerName || options.manager || '';
      }
      return Object.assign({}, plain, {
        managerName: managerName || '',
        managerEmployeeId
      });
    });
  };

  const summarizeTalentMetrics = list => {
    const metrics = { total: list.length, assessed: 0, outdated: 0, never: 0, inProgress: 0, teamReadiness: null };
    let readinessSum = 0;
    let readinessCount = 0;
    list.forEach(item => {
      if (item.lastAssessment === 'assessed') {
        metrics.assessed += 1;
        if (item.readiness != null && item.readiness !== '') {
          readinessSum += Number(item.readiness);
          readinessCount += 1;
        }
      } else if (item.lastAssessment === 'outdated') {
        metrics.outdated += 1;
      } else if (item.lastAssessment === 'inProgress') {
        metrics.inProgress += 1;
      } else {
        metrics.never += 1;
      }
    });
    metrics.teamReadiness = readinessCount ? Math.round(readinessSum / readinessCount) : null;
    return metrics;
  };

  /** 岗位人才分析经理条：组织树 leader → 员工档案；参与态看该人经理邀请/就绪度答卷 */
  const resolvePositionRoleManager = async (authenticatePayload, positionId) => {
    const { tenantId } = authenticatePayload;
    const pid = positionId != null && positionId !== '' ? String(positionId) : null;
    if (!tenantId || !pid || !models.position) {
      return null;
    }
    const position = await models.position.findOne({
      where: { tenantId, id: pid },
      attributes: ['id', 'tenantOrgId', 'options']
    });
    if (!position) {
      return null;
    }

    const orgById = new Map();
    if (tenantModels?.org) {
      const orgs = await tenantModels.org.findAll({
        where: { tenantId },
        attributes: ['id', 'parentId', 'leaderUserId', 'options']
      });
      orgs.forEach(org => {
        const plain = org.toJSON ? org.toJSON() : org;
        orgById.set(String(plain.id), {
          id: String(plain.id),
          parentId: plain.parentId != null && plain.parentId !== '' ? String(plain.parentId) : null,
          leaderUserId: plain.leaderUserId != null && plain.leaderUserId !== '' ? String(plain.leaderUserId) : null,
          options: plain.options && typeof plain.options === 'object' ? plain.options : {}
        });
      });
    }

    const activeEmployees = await models.employee.findAll({
      where: { tenantId, status: { [Op.notIn]: ['RESIGN', 'RETIRE'] } },
      attributes: ['id', 'name', 'nameEn', 'email', 'tenantUserId', 'options']
    });
    const employeeRows = activeEmployees.map(item => (item.toJSON ? item.toJSON() : item));
    const participatingManager = explicitParticipatingManager(position.options, employeeRows);
    if (participatingManager) {
      return participatingManager;
    }
    const leaderLookup = buildLeaderLookupMaps(employeeRows);
    let name = '';
    let employeeId = null;
    let email = null;
    if (position.tenantOrgId != null && position.tenantOrgId !== '') {
      const climbed = climbOrgLeaderEmployees({
        orgId: String(position.tenantOrgId),
        orgById,
        ctx: leaderLookup,
        skipEmployeeId: null
      });
      if (climbed.employee) {
        name = climbed.employee.name || climbed.employee.nameEn || '';
        employeeId = climbed.employee.id != null ? String(climbed.employee.id) : null;
        email = climbed.employee.email || null;
      }
    }
    if (!name) {
      const stored = positionManagerFromOptions(position.options);
      name = stored.name;
      if (stored.employeeId) {
        employeeId = stored.employeeId;
      }
      if (stored.email) {
        email = stored.email;
      }
    }
    if (!name) {
      return null;
    }

    let participated = false;
    const identityOr = [];
    if (employeeId) {
      identityOr.push({ employeeId });
    }
    if (email) {
      identityOr.push({ email });
    }

    if (models.talentCollectInvite && identityOr.length) {
      const invite = await models.talentCollectInvite.findOne({
        where: {
          tenantId,
          positionId: pid,
          inviteType: 'manager',
          status: { [Op.in]: ['done', 'ended'] },
          [Op.or]: identityOr
        },
        attributes: ['id']
      });
      participated = !!invite;
    }

    if (!participated && models.readinessRun && models.readinessInvite) {
      const run = await models.readinessRun.findOne({
        where: { tenantId, positionId: pid },
        order: [
          ['createdAt', 'DESC'],
          ['id', 'DESC']
        ],
        attributes: ['id']
      });
      if (run) {
        const inviteWhere = {
          runId: String(run.id),
          kind: 'manager',
          isCurrent: true,
          status: 'answered'
        };
        if (email || name) {
          const readinessOr = [];
          if (email) {
            readinessOr.push({ email });
          }
          if (name) {
            readinessOr.push({ name });
          }
          inviteWhere[Op.or] = readinessOr;
        }
        const readinessInvite = await models.readinessInvite.findOne({
          where: inviteWhere,
          attributes: ['id']
        });
        participated = !!readinessInvite;
      }
    }

    return {
      name,
      employeeId,
      status: participated ? 'done' : 'pending'
    };
  };

  const buildTalentMetrics = async (authenticatePayload, list, positionId) => {
    const metrics = summarizeTalentMetrics(list);
    if (!positionId) {
      return metrics;
    }
    metrics.roleManager = await resolvePositionRoleManager(authenticatePayload, positionId);
    return metrics;
  };

  // 与 summarizeTalentMetrics 口径一致：非 assessed/outdated 都计入 never（含 inProgress）
  const TALENT_STATUS_FILTER = {
    assessed: status => status === 'assessed',
    outdated: status => status === 'outdated',
    never: status => status !== 'assessed' && status !== 'outdated'
  };

  // 与 PeopleReadinessCells.resolveListProgress 口径一致
  const LIST_PROGRESS_FILTER = {
    ready: item => item.lastAssessment === 'assessed' && item.positionPublished !== false,
    submitted: item => item.lastAssessment === 'assessed' && item.positionPublished === false,
    updating: item => item.lastAssessment === 'outdated',
    in_progress: item => item.lastAssessment === 'inProgress',
    not_started: item => !item.lastAssessment || item.lastAssessment === 'never'
  };

  const EMPLOYEE_STATUS = new Set(['ACTIVE', 'RESIGN', 'STOP_SALARY', 'RETIRE', 'INTERN', 'PRE_EMPLOYEE']);

  const buildPositionWhere = positionId => {
    const sequelize = fastify.sequelize.instance;
    // options.position 可能是 string id，也可能是 { id, name }
    return sequelize.where(sequelize.literal(`CASE WHEN jsonb_typeof("options"->'position') = 'string' THEN "options"->>'position' ELSE COALESCE("options"->'position'->>'id', '') END`), positionId);
  };

  const buildTenantOrgWhere = async (tenantId, orgId) => {
    // TenantUserSelect 公司根节点 id 为 root，表示不按部门过滤
    if (orgId == null || orgId === '' || String(orgId) === 'root') {
      return null;
    }
    const sequelize = fastify.sequelize.instance;
    const orgs = tenantModels?.org ? await tenantModels.org.findAll({ where: { tenantId }, attributes: ['id', 'parentId'] }) : [];
    const orgIdList = [...collectOrgSubtreeIds(orgs, orgId)];
    if (!orgIdList.length) {
      return null;
    }
    const escaped = orgIdList.map(id => sequelize.escape(id)).join(', ');
    const orParts = [sequelize.where(sequelize.literal(`EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE("tenant_org_ids", '[]'::jsonb)) AS org_id WHERE org_id IN (${escaped}))`), true)];
    if (models.position) {
      const positions = await models.position.findAll({
        where: { tenantId, tenantOrgId: { [Op.in]: orgIdList } },
        attributes: ['id']
      });
      const posIds = positions.map(item => String(item.id)).filter(Boolean);
      if (posIds.length) {
        orParts.push(sequelize.where(sequelize.literal(`CASE WHEN jsonb_typeof("options"->'position') = 'string' THEN "options"->>'position' ELSE COALESCE("options"->'position'->>'id', '') END`), { [Op.in]: posIds }));
      }
    }
    return { [Op.or]: orParts };
  };

  const attachResolvedDepartment = async (tenantId, rows) => {
    if (!rows?.length) {
      return rows;
    }
    const positionIds = [...new Set(rows.map(item => resolvePositionId(get(item, 'options.position'))).filter(Boolean))];
    const positions = positionIds.length
      ? await models.position.findAll({
          where: { tenantId, id: { [Op.in]: positionIds } },
          attributes: ['id', 'tenantOrgId']
        })
      : [];
    const positionOrgMap = buildPositionOrgMap(positions);
    rows.forEach(row => {
      const plain = row.toJSON ? row.toJSON() : row;
      const departmentOrgId = resolveDepartmentOrgId(plain, positionOrgMap);
      const tenantOrg = departmentOrgId ? { id: departmentOrgId } : null;
      if (row && typeof row.setDataValue === 'function') {
        row.setDataValue('tenantOrg', tenantOrg);
        row.setDataValue('departmentOrgId', departmentOrgId);
      } else if (plain && typeof plain === 'object') {
        plain.tenantOrg = tenantOrg;
        plain.departmentOrgId = departmentOrgId;
      }
    });
    return rows;
  };

  const list = async (authenticatePayload, { filter = {}, perPage = 20, currentPage = 1, positionId: positionIdParam, sort } = {}) => {
    const { tenantId } = authenticatePayload;
    const andConditions = [{ tenantId }];

    ['status', 'gender', 'degree', 'collegeType', 'marital'].forEach(name => {
      const value = filter[name];
      if (value == null || value === '') {
        return;
      }
      // UserSelect 等组件可能带上 status=0（用户状态），不能落到员工 ENUM
      if (name === 'status' && !EMPLOYEE_STATUS.has(String(value))) {
        return;
      }
      andConditions.push({ [name]: value });
    });

    if (filter['ids'] && filter['ids'].length > 0) {
      andConditions.push({
        id: {
          [Op.in]: filter['ids']
        }
      });
    }

    if (filter['id']) {
      andConditions.push({ id: filter['id'] });
    }

    const positionId = resolvePositionId(filter.position || positionIdParam);
    if (positionId) {
      // 岗位详情「人员」：options.position 归属 ∪ 本岗位就绪度分析 ∪ 本岗位采集邀请
      const linkedIds = new Set();
      if (models.positionEmployeeSkillAnalysis) {
        const analysisRows = await models.positionEmployeeSkillAnalysis.findAll({
          where: { tenantId, positionId: String(positionId) },
          attributes: ['employeeId']
        });
        analysisRows.forEach(row => {
          if (row.employeeId) {
            linkedIds.add(String(row.employeeId));
          }
        });
      }
      if (models.talentCollectInvite) {
        const inviteRows = await models.talentCollectInvite.findAll({
          where: {
            tenantId,
            positionId: String(positionId),
            inviteType: 'employee',
            employeeId: { [Op.ne]: null },
            status: { [Op.notIn]: ['canceled'] }
          },
          attributes: ['employeeId']
        });
        inviteRows.forEach(row => {
          if (row.employeeId) {
            linkedIds.add(String(row.employeeId));
          }
        });
      }
      const extras = [...linkedIds];
      if (extras.length) {
        andConditions.push({
          [Op.or]: [buildPositionWhere(positionId), { id: { [Op.in]: extras } }]
        });
      } else {
        andConditions.push(buildPositionWhere(positionId));
      }
    }

    const tenantOrgId = filter.tenantOrgId || filter.department;
    if (tenantOrgId != null && tenantOrgId !== '') {
      const orgWhere = await buildTenantOrgWhere(tenantId, tenantOrgId);
      if (orgWhere) {
        andConditions.push(orgWhere);
      }
    }

    if (filter['keyword']) {
      const keyword = String(filter['keyword']).trim();
      if (keyword) {
        andConditions.push({
          [Op.or]: [
            { name: { [Op.like]: `%${keyword}%` } },
            { nameEn: { [Op.like]: `%${keyword}%` } },
            { email: { [Op.like]: `%${keyword}%` } },
            { phone: { [Op.like]: `%${keyword}%` } },
            { city: { [Op.like]: `%${keyword}%` } },
            { college: { [Op.like]: `%${keyword}%` } }
          ]
        });
      }
    }

    const lastAssessmentFilter = filter.lastAssessment || filter.assessmentStatus;
    if (lastAssessmentFilter === 'never') {
      // 从未评估：无 assessment 记录（含未绑定 tenantUserId）
      const assessedRows = await models.assessment.findAll({
        where: { tenantId },
        attributes: ['tenantUserId']
      });
      const assessedUserIds = [
        ...new Set(
          assessedRows
            .map(row => row.tenantUserId)
            .filter(id => id != null && id !== '')
            .map(String)
        )
      ];
      if (assessedUserIds.length) {
        andConditions.push({
          [Op.or]: [{ tenantUserId: null }, { tenantUserId: { [Op.notIn]: assessedUserIds } }]
        });
      }
      // 排除本岗位已打开短链/面试中/已完成的采集邀请员工
      if (positionId && models.talentCollectInvite) {
        const activeInvites = await models.talentCollectInvite.findAll({
          where: {
            tenantId,
            positionId,
            inviteType: 'employee',
            status: { [Op.in]: ['opened', 'filling', 'interviewing', 'done'] },
            employeeId: { [Op.ne]: null }
          },
          attributes: ['employeeId']
        });
        const excludeEmployeeIds = [...new Set(activeInvites.map(item => item.employeeId).filter(Boolean))];
        if (excludeEmployeeIds.length) {
          andConditions.push({
            id: { [Op.notIn]: excludeEmployeeIds }
          });
        }
      }
    }

    const whereQuery = { [Op.and]: andConditions };
    const peopleReadinessList = filter.withTalentAnalysis === true || filter.withTalentAnalysis === 'true';
    const withTalentAnalysis = peopleReadinessList || !!positionId;
    const order = [
      ['createdAt', 'DESC'],
      ['id', 'DESC']
    ];
    const matchTalentStatus = TALENT_STATUS_FILTER[filter.talentStatus];
    const matchListProgress = LIST_PROGRESS_FILTER[filter.listProgress || filter.progress];
    const needsEnrichedFilter = (matchTalentStatus && positionId) || !!matchListProgress;

    let pageData;
    let count;
    let talentMetrics;
    // 人员就绪度列表按 Progress 状态 + 更新时间排默认页，状态是计算字段，需先全量再分页
    if (needsEnrichedFilter || peopleReadinessList) {
      const allRows = await models.employee.findAll({ where: whereQuery, order });
      const enrichedAll = await enrichTalentRows(authenticatePayload, allRows, { positionId });
      if (positionId) {
        talentMetrics = await buildTalentMetrics(authenticatePayload, enrichedAll, positionId);
      }
      let matched = enrichedAll;
      if (matchTalentStatus && positionId) {
        matched = matched.filter(item => matchTalentStatus(item.lastAssessment));
      }
      if (matchListProgress) {
        matched = matched.filter(item => matchListProgress(item));
      }
      if (peopleReadinessList) {
        matched = sortPeopleReadinessList(matched, sort);
      }
      count = matched.length;
      pageData = matched.slice(perPage * (currentPage - 1), perPage * currentPage);
    } else {
      const result = await models.employee.findAndCountAll({
        where: whereQuery,
        offset: perPage * (currentPage - 1),
        limit: perPage,
        order
      });
      count = result.count;
      pageData = withTalentAnalysis ? await enrichTalentRows(authenticatePayload, result.rows, { positionId }) : result.rows;
    }

    await attachResolvedDepartment(tenantId, pageData);
    pageData = await attachOrgLeaderManagers(tenantId, pageData);
    if (peopleReadinessList && Array.isArray(pageData)) {
      pageData.forEach(row => {
        if (!row) {
          return;
        }
        const touchedAt = Number(row.readinessSortAt) || 0;
        row.readinessUpdatedAt = touchedAt ? new Date(touchedAt).toISOString() : null;
        delete row.readinessSortAt;
      });
    }

    const positionEnums = await services.position.enums(authenticatePayload, {
      ids: pageData.map(item => get(item, 'options.position')).filter(item => !!item)
    });

    const allOrgIds = [
      ...new Set([
        ...pageData.flatMap(employee => getEmployeeOrgIds(employee)),
        ...positionEnums
          .map(item => item.tenantOrgId)
          .filter(id => id != null && id !== '')
          .map(String)
      ])
    ];
    const orgEnums = await fastify.tenant.services.org.enums(authenticatePayload, {
      ids: allOrgIds
    });

    const result = {
      orgEnums,
      positionEnums,
      pageData,
      totalCount: count
    };

    if (talentMetrics) {
      result.talentMetrics = talentMetrics;
    } else if (withTalentAnalysis && positionId) {
      const allRows = await models.employee.findAll({
        where: whereQuery,
        attributes: ['id', 'tenantUserId', 'hireDate', 'city', 'options', 'name', 'nameEn', 'avatar']
      });
      const enrichedAll = await enrichTalentRows(authenticatePayload, allRows, { positionId });
      result.talentMetrics = await buildTalentMetrics(authenticatePayload, enrichedAll, positionId);
    }

    return result;
  };

  const recommend = async (authenticatePayload, { perPage = 4 }) => {
    const { tenantId } = authenticatePayload;
    const whereQuery = {
      tenantId
    };

    const employeeList = await models.employee.findAll({
      include: [models.profile],
      where: whereQuery,
      order: fastify.sequelize.instance.random(),
      limit: perPage
    });

    const positionEnums = await services.position.enums(authenticatePayload, {
      ids: employeeList.map(item => get(item, 'options.position')).filter(item => !!item)
    });

    return {
      list: employeeList,
      positionEnums
    };
  };

  const search = async (authenticatePayload, props) => {
    const { tenantId } = authenticatePayload;
    const resData = await fastify.task.services.executor({
      type: 'search',
      task: {
        input: {
          ...props,
          tenantId
        }
      }
    });

    const employeeList = await models.employee.findAll({
      include: [models.profile],
      where: {
        tenantId,
        id: {
          [Op.in]: resData.pageData.map(item => item.id)
        }
      }
    });

    const positionEnums =
      employeeList.length > 0
        ? await services.position.enums(authenticatePayload, {
            ids: employeeList.map(item => get(item, 'options.position')).filter(item => !!item)
          })
        : [];

    const employeeMap = new Map(employeeList.map(item => [item.id, item]));

    return {
      pageData: resData.pageData
        .map(item => {
          const employee = employeeMap.get(item.id);
          if (!employee) {
            return null;
          }

          const employeeData = employee.toJSON();

          if (item.highlight) {
            employeeData.highlight = item.highlight;
          }

          return employeeData;
        })
        .filter(item => !!item),
      positionEnums,
      totalCount: resData.totalCount
    };
  };

  const saveProfile = async (authenticatePayload, { id, ...profileData }) => {
    const employee = await detail(authenticatePayload, { id });
    const { tenantId } = authenticatePayload;

    let profile = await models.profile.findOne({
      where: { employeeId: employee.id, tenantId }
    });

    if (!profile) {
      profile = await models.profile.create({
        employeeId: employee.id,
        tenantId,
        ...profileData
      });
    } else {
      await profile.update(profileData);
    }

    return profile;
  };

  const saveAiSuggest = async (authenticatePayload, { id, shortTerm, longTerm, matchPosition } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!id) {
      throw new Error('员工ID不能为空');
    }
    const employee = await models.employee.findByPk(id);
    if (!employee || String(employee.tenantId) !== String(tenantId)) {
      throw new Error('未找到员工');
    }

    const normalizeTerm = value => {
      if (!value || typeof value !== 'object') {
        return null;
      }
      const trainingFocus = Array.isArray(value.training_focus)
        ? value.training_focus.map(item => (typeof item === 'string' ? item : item?.name || '')).filter(Boolean)
        : Array.isArray(value.trainings)
          ? value.trainings.map(item => item?.name || item).filter(Boolean)
          : [];
      const developmentPoints = Array.isArray(value.development_points)
        ? value.development_points.map(item => (typeof item === 'string' ? item : item?.name || '')).filter(Boolean)
        : Array.isArray(value.paths)
          ? value.paths.map(item => (typeof item === 'string' ? item : '')).filter(Boolean)
          : [];
      const skillGap = Array.isArray(value.skill_gap)
        ? value.skill_gap.map(item => {
            if (typeof item === 'string') {
              return { name: item, level: 'medium' };
            }
            return {
              name: item?.name || item?.title || '',
              level: item?.level || 'medium'
            };
          })
        : [];
      return {
        target_position: typeof value.target_position === 'string' ? value.target_position : value.position || '',
        development_points: developmentPoints,
        training_focus: trainingFocus,
        skill_gap: skillGap
      };
    };

    const normalizeMatch = value => {
      if (!value || typeof value !== 'object') {
        return null;
      }
      const matchRateRaw = value.match_rate != null ? Number(value.match_rate) : value.matchRate != null ? Number(value.matchRate) / 100 : 0;
      const matchRate = Number.isFinite(matchRateRaw) ? (matchRateRaw > 1 ? matchRateRaw / 100 : matchRateRaw) : 0;
      return {
        target_position: typeof value.target_position === 'string' ? value.target_position : value.position || '',
        match_rate: Math.min(1, Math.max(0, matchRate)),
        skill_match: Array.isArray(value.skill_match)
          ? value.skill_match.map(item => (typeof item === 'string' ? item : item?.name || '')).filter(Boolean)
          : Array.isArray(value.skills)
            ? value.skills.map(item => (typeof item === 'string' ? item : item?.name || '')).filter(Boolean)
            : [],
        skill_gap: Array.isArray(value.skill_gap)
          ? value.skill_gap.map(item => {
              if (typeof item === 'string') {
                return { name: item };
              }
              return { name: item?.name || item?.title || '' };
            })
          : Array.isArray(value.gaps)
            ? value.gaps.map(item => {
                if (typeof item === 'string') {
                  return { name: item };
                }
                return { name: item?.name || item?.title || '' };
              })
            : []
      };
    };

    const payload = {
      shortTerm: shortTerm !== undefined ? normalizeTerm(shortTerm) : undefined,
      longTerm: longTerm !== undefined ? normalizeTerm(longTerm) : undefined,
      matchPosition: matchPosition !== undefined ? normalizeMatch(matchPosition) : undefined
    };

    let row = await models.aiSuggest.findOne({
      where: { tenantId, employeeId: employee.id }
    });
    if (!row) {
      row = await models.aiSuggest.create({
        tenantId,
        employeeId: employee.id,
        shortTerm: payload.shortTerm || null,
        longTerm: payload.longTerm || null,
        matchPosition: payload.matchPosition || null
      });
    } else {
      const next = {};
      if (payload.shortTerm !== undefined) {
        next.shortTerm = payload.shortTerm;
      }
      if (payload.longTerm !== undefined) {
        next.longTerm = payload.longTerm;
      }
      if (payload.matchPosition !== undefined) {
        next.matchPosition = payload.matchPosition;
      }
      await row.update(next);
    }

    return {
      id: row.id,
      shortTerm: row.shortTerm || null,
      longTerm: row.longTerm || null,
      matchPosition: row.matchPosition || null
    };
  };

  const linkTenantUser = async (authenticatePayload, { id, tenantUserId }) => {
    const { tenantId } = authenticatePayload;
    const employee = await models.employee.findByPk(id);
    if (!employee || employee.tenantId !== tenantId) {
      throw new Error('未找到员工');
    }

    if (employee.tenantUserId) {
      throw new Error('该员工档案已关联用户');
    }

    const existingEmployee = await models.employee.findOne({
      where: { tenantUserId, tenantId }
    });
    if (existingEmployee) {
      throw new Error('该用户已关联其他员工');
    }

    await employee.update({ tenantUserId });
    return employee;
  };

  const unlinkTenantUser = async (authenticatePayload, { id }) => {
    const { tenantId } = authenticatePayload;
    const employee = await models.employee.findByPk(id);
    if (!employee || employee.tenantId !== tenantId) {
      throw new Error('未找到员工');
    }

    await employee.update({ tenantUserId: null });
    return employee;
  };

  /**
   * 为租户用户确保员工档案（新建，不复用 ensureEmployeeForInvite）。
   * @returns {{ status: string, employee?: object, conflicts?: object[] }}
   */
  const ensureEmployeeForTenantUser = async ({ tenantId }, tenantUser, { createIfMissing = true } = {}) => {
    if (!tenantUser || tenantUser.id == null) {
      return { status: resolveEnsureOutcome({ invalidUser: true }) };
    }
    const userId = String(tenantUser.id);
    const closedUser = !!(tenantUser.status && String(tenantUser.status) !== 'open');
    const noContact = !hasContact(tenantUser);
    const early = resolveEnsureOutcome({ closedUser, noContact });
    if (early === 'skipped_closed_user' || early === 'skipped_no_contact') {
      return { status: early };
    }

    const already = await models.employee.findOne({
      where: { tenantId, tenantUserId: userId }
    });
    if (already) {
      return { status: resolveEnsureOutcome({ alreadyLinked: true }), employee: already };
    }

    const candidates = await models.employee.findAll({
      where: {
        tenantId,
        tenantUserId: null,
        status: { [Op.notIn]: ['RESIGN', 'RETIRE'] }
      }
    });
    const matched = candidates.filter(row => matchEmployeeToTenantUser(row, tenantUser));
    const matchStatus = resolveEnsureOutcome({ matchCount: matched.length, createIfMissing });
    if (matchStatus === 'linked') {
      const employee = matched[0];
      await employee.update({
        tenantUserId: userId,
        ...(normalizePhone(tenantUser.phone) ? { phone: normalizePhone(tenantUser.phone) } : {}),
        ...(normalizeEmail(tenantUser.email) ? { email: normalizeEmail(tenantUser.email) } : {})
      });
      return { status: 'linked', employee };
    }
    if (matchStatus === 'conflict') {
      return {
        status: 'conflict',
        conflicts: matched.map(item => ({ id: String(item.id), name: item.name }))
      };
    }
    if (matchStatus === 'unmatched') {
      return { status: 'unmatched' };
    }

    try {
      const employee = await create(
        { tenantId },
        {
          name: normalizeName(tenantUser.name) || tenantUser.name || '未命名',
          email: normalizeEmail(tenantUser.email) || undefined,
          phone: normalizePhone(tenantUser.phone) || undefined,
          avatar: tenantUser.avatar || undefined,
          gender: tenantUser.gender || undefined,
          tenantOrgIds: tenantUser.tenantOrgIds || [],
          tenantUserId: userId,
          options: { source: 'tenant-user-sync' }
        }
      );
      return { status: 'created', employee };
    } catch (err) {
      if (err && /unique|重复|SequelizeUniqueConstraint/i.test(String(err.message || err))) {
        return { status: 'conflict', error: String(err.message || err) };
      }
      throw err;
    }
  };

  const isSyncEmployeeOnUserCreateEnabled = async tenantId => {
    try {
      const setting = await tenantModels?.setting?.findOne?.({ where: { tenantId } });
      const opts = setting?.options || setting?.get?.('options') || {};
      if (opts && Object.prototype.hasOwnProperty.call(opts, 'syncEmployeeOnUserCreate')) {
        return opts.syncEmployeeOnUserCreate !== false;
      }
    } catch (_) {
      // ignore
    }
    return true;
  };

  const normalizeTenantUserIds = value => {
    if (value == null || value === '') {
      return [];
    }
    const list = Array.isArray(value) ? value : [value];
    return [
      ...new Set(
        list
          .map(item => (item != null && typeof item === 'object' ? item.id ?? item.value : item))
          .filter(id => id != null && id !== '')
          .map(String)
      )
    ];
  };

  /**
   * @param {string} tenantId
   * @param {{ tenantUserIds?: string[] }} [options] 传入则只处理选中用户；全量时跳过已关联以加速
   */
  const reconcileEmployeesForTenant = async (tenantId, { tenantUserIds } = {}) => {
    if (!(await isSyncEmployeeOnUserCreateEnabled(tenantId))) {
      return { skipped: true, reason: 'sync_disabled', results: [] };
    }
    const tenantUserModel = tenantModels?.tenantUser || tenantModels?.user;
    if (!tenantUserModel) {
      return { skipped: true, reason: 'no_tenant_user_model', results: [] };
    }
    const selectedIds = normalizeTenantUserIds(tenantUserIds);
    const where = { tenantId, status: 'open' };
    if (selectedIds.length) {
      where.id = { [Op.in]: selectedIds };
    }
    const users = await tenantUserModel.findAll({ where });
    const linkedIds = new Set(
      (
        await models.employee.findAll({
          where: { tenantId, tenantUserId: { [Op.ne]: null } },
          attributes: ['tenantUserId']
        })
      )
        .map(row => (row.tenantUserId != null ? String(row.tenantUserId) : ''))
        .filter(Boolean)
    );
    const results = [];
    for (const user of users) {
      const id = String(user.id);
      // 全量同步跳过已关联；选中同步仍跑 ensure（返回 already_linked 便于核对）
      if (!selectedIds.length && linkedIds.has(id)) {
        continue;
      }
      try {
        const outcome = await ensureEmployeeForTenantUser({ tenantId }, user.toJSON ? user.toJSON() : user, {
          createIfMissing: true
        });
        results.push({
          tenantUserId: id,
          status: outcome.status,
          employeeId: outcome.employee?.id != null ? String(outcome.employee.id) : undefined,
          conflicts: outcome.conflicts
        });
        if (outcome.employee?.id && (outcome.status === 'created' || outcome.status === 'linked')) {
          linkedIds.add(id);
        }
      } catch (err) {
        results.push({ tenantUserId: id, status: 'error', error: String(err.message || err) });
      }
    }
    return { skipped: false, results, selected: selectedIds.length > 0 };
  };

  /** 批量：仅配对已有未关联员工；createIfMissing 需调用方鉴权 create */
  const autoLinkByContactAndName = async (authenticatePayload, { createIfMissing = false, tenantUserIds } = {}) => {
    const { tenantId } = authenticatePayload;
    const tenantUserModel = tenantModels?.tenantUser || tenantModels?.user;
    if (!tenantUserModel) {
      return { results: [] };
    }
    const selectedIds = normalizeTenantUserIds(tenantUserIds);
    const where = { tenantId, status: 'open' };
    if (selectedIds.length) {
      where.id = { [Op.in]: selectedIds };
    }
    const users = await tenantUserModel.findAll({ where });
    const results = [];
    for (const user of users) {
      const plain = user.toJSON ? user.toJSON() : user;
      const outcome = await ensureEmployeeForTenantUser({ tenantId }, plain, { createIfMissing });
      results.push({
        tenantUserId: String(plain.id),
        name: plain.name,
        status: outcome.status,
        employeeId: outcome.employee?.id != null ? String(outcome.employee.id) : undefined,
        conflicts: outcome.conflicts
      });
    }
    return { results };
  };

  const enhanceUserList = async (userList, tenantId) => {
    const ids = [
      ...new Set(
        userList.pageData
          .map(item => item.options?.position)
          .filter(item => item != null && item !== '')
          .map(item => (typeof item === 'object' && item.id != null ? item.id : item))
      )
    ];
    let positionList = [];
    if (ids.length) {
      positionList = (
        await services.position.list(
          { tenantId },
          {
            filter: { ids },
            perPage: Math.max(ids.length, 1),
            currentPage: 1
          }
        )
      ).pageData;
    }

    const tenantUserIds = userList.pageData.map(item => item.id).filter(Boolean);
    const employeeList = tenantUserIds.length
      ? await models.employee.findAll({
          where: { tenantUserId: { [Op.in]: tenantUserIds }, tenantId },
          attributes: ['id', 'name', 'tenantUserId']
        })
      : [];
    const employeeMap = new Map(employeeList.map(e => [e.tenantUserId, e]));

    const enhancedPageData = userList.pageData.map(item => {
      const employee = employeeMap.get(item.id);
      return Object.assign({}, item.toJSON ? item.toJSON() : item, {
        employee: employee || null
      });
    });

    return Object.assign({}, userList, {
      pageData: enhancedPageData,
      positionList
    });
  };

  const userList = async (authenticatePayload, props) => {
    const { tenantId } = authenticatePayload;
    const userList = await tenantServices.user.list(Object.assign({}, props, { tenantId }));
    return enhanceUserList(userList, tenantId);
  };

  const adminUserList = async ({ tenantId }, props) => {
    const userList = await tenantServices.user.list(Object.assign({}, props, { tenantId }));
    return enhanceUserList(userList, tenantId);
  };

  const pickPositionName = position => {
    if (!position) {
      return '';
    }
    if (typeof position === 'string') {
      return position;
    }
    return position.label || position.name || '';
  };

  /**
   * 邀请选人 / 负责人选人共用：本租户组织树 + 在职雇员（部门：岗位优先，且须落在组织树，否则 orgId 为空→未分配）。
   */
  const orgSelectSource = async ({ tenantId }) => {
    const orgs = tenantModels?.org
      ? await tenantModels.org.findAll({
          where: { tenantId },
          attributes: ['id', 'name', 'parentId', 'leaderUserId', 'options']
        })
      : [];
    const employees = await models.employee.findAll({
      where: { tenantId },
      attributes: ['id', 'name', 'email', 'phone', 'status', 'tenantOrgIds', 'tenantUserId', 'options']
    });
    const employeeList = employees
      .filter(item => !['RESIGN', 'RETIRE'].includes(item.status))
      .map(item => (item.toJSON ? item.toJSON() : item));
    const leaderLookup = buildLeaderLookupMaps(employeeList);
    const orgList = orgs.map(org => {
      const plain = org.toJSON ? org.toJSON() : org;
      const options = plain.options && typeof plain.options === 'object' ? plain.options : {};
      const leaderPositionId =
        options.leaderPositionId != null && options.leaderPositionId !== '' ? String(options.leaderPositionId) : null;
      const resolved = resolveOrgLeaderEmployees(
        {
          id: plain.id,
          leaderUserId: plain.leaderUserId,
          options,
          leaderPositionId
        },
        leaderLookup
      );
      return {
        id: String(plain.id),
        name: plain.name,
        parentId: plain.parentId != null && plain.parentId !== '' ? String(plain.parentId) : null,
        leaderUserId: plain.leaderUserId != null && plain.leaderUserId !== '' ? String(plain.leaderUserId) : null,
        leaderPositionId,
        leaderEmployeeIds: resolved.employees.map(emp => String(emp.id)),
        leaderResolveStatus: resolved.status,
        leaderCandidates: resolved.employees.map(emp => ({ id: String(emp.id), name: emp.name || '' }))
      };
    });
    const positionIds = [...new Set(employeeList.map(item => resolvePositionId(get(item, 'options.position'))).filter(Boolean))];
    const positions = positionIds.length
      ? await models.position.findAll({
          where: { tenantId, id: { [Op.in]: positionIds } },
          attributes: ['id', 'name', 'tenantOrgId']
        })
      : [];
    const positionOrgMap = buildPositionOrgMap(positions);
    const positionNameById = new Map(positions.map(item => [String(item.id), item.name || '']));
    return {
      orgs: orgList,
      employees: employeeList.map(plain => {
        const positionId = resolvePositionId(get(plain, 'options.position'));
        const positionName = (positionId && positionNameById.get(String(positionId))) || pickPositionName(plain.options?.position);
        return {
          id: String(plain.id),
          name: plain.name,
          email: plain.email,
          phone: plain.phone,
          tenantOrgIds: plain.tenantOrgIds,
          orgId: assignEmployeeOrgId(plain, { orgs: orgList, positionOrgMap }),
          tenantUserId: plain.tenantUserId != null && plain.tenantUserId !== '' ? String(plain.tenantUserId) : null,
          position: positionName || '',
          positionId: positionId || null
        };
      })
    };
  };

  /**
   * 组织选雇员（盘点负责人等）：与邀请 orgSelectSource 同一雇员集与部门口径，不含租户用户。
   */
  const selectPeople = async (authenticatePayload, { filter = {}, perPage = 20, currentPage = 1 } = {}) => {
    const { tenantId } = authenticatePayload;
    const rawOrgId = filter.tenantOrgId != null && filter.tenantOrgId !== '' ? String(filter.tenantOrgId) : null;
    const orgId = rawOrgId && rawOrgId !== 'root' ? rawOrgId : null;
    const keyword = filter.keyword != null ? String(filter.keyword).trim().toLowerCase() : '';

    const { orgs: orgList, employees } = await orgSelectSource({ tenantId });
    const subtreeIds = orgId && orgId !== UNGROUPED_ORG_ID ? collectOrgSubtreeIds(orgList, orgId) : null;

    const matchOrg = departmentOrgId => {
      if (!orgId) {
        return true;
      }
      if (orgId === UNGROUPED_ORG_ID) {
        return !departmentOrgId;
      }
      return !!(departmentOrgId && subtreeIds && subtreeIds.has(String(departmentOrgId)));
    };

    const matchKeyword = item => {
      if (!keyword) {
        return true;
      }
      return [item.name, item.email, item.phone].some(value => value && String(value).toLowerCase().includes(keyword));
    };

    const pageData = employees
      .filter(emp => matchOrg(emp.orgId) && matchKeyword(emp))
      .map(emp => ({
        id: emp.id,
        name: emp.name,
        email: emp.email,
        phone: emp.phone,
        tenantOrgIds: emp.tenantOrgIds,
        tenantOrg: { id: emp.orgId || UNGROUPED_ORG_ID },
        kind: 'employee'
      }))
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh'));

    const totalCount = pageData.length;
    const start = Math.max(0, (Number(currentPage) - 1) * Number(perPage));
    return {
      pageData: pageData.slice(start, start + Number(perPage)),
      totalCount
    };
  };

  /**
   * 员工档案页：根据关联 AI 面试（问卷+作答/转写）、简历解析、填写信息生成就绪度/成长/匹配并落库。
   */
  const generateTalentInsight = async (authenticatePayload, { id, positionId, language, persist = true }) => {
    const { tenantId } = authenticatePayload;
    if (!id) {
      throw new Error('员工ID不能为空');
    }
    const employeeRow = await models.employee.findByPk(id, { include: [models.profile] });
    if (!employeeRow || String(employeeRow.tenantId) !== String(tenantId)) {
      throw new Error('未找到员工');
    }
    const employee = employeeRow.get({ plain: true });
    const { extractInterviewSignals, runTalentInsightFill } = require('../utils/talent-insight');

    let assessment = null;
    if (employee.tenantUserId && models.assessment) {
      assessment = await models.assessment.findOne({
        where: { tenantId, tenantUserId: employee.tenantUserId },
        order: [['updatedAt', 'DESC']]
      });
    }
    if (!assessment && models.talentCollectInvite) {
      const invite = await models.talentCollectInvite.findOne({
        where: { tenantId, employeeId: String(employee.id) },
        order: [['updatedAt', 'DESC']]
      });
      if (invite?.assessmentId && models.assessment) {
        assessment = await models.assessment.findByPk(invite.assessmentId);
      }
    }

    let interview = null;
    let interviewError = null;
    let interviewId = assessment?.clientUserId || assessment?.interviewData?.interviewId || null;
    if (!interviewId && models.talentCollectInvite) {
      const invite = await models.talentCollectInvite.findOne({
        where: { tenantId, employeeId: String(employee.id) },
        order: [['updatedAt', 'DESC']]
      });
      interviewId = invite?.clientUserId || invite?.interviewId || null;
    }

    if (interviewId && services.aiInterview?.getInterviewDetail) {
      try {
        interview = await services.aiInterview.getInterviewDetail({ tenantId, id: String(interviewId) });
      } catch (error) {
        interviewError = error?.message || '拉取面试详情失败';
      }
    } else if (!interviewId) {
      interviewError = '未找到关联的 AI 面试记录';
    }

    const profileData = assessment?.profileData || {};
    let resumeParsed = profileData.resumeParsed || null;
    if (!resumeParsed) {
      try {
        const resumes = Array.isArray(profileData.resumes) ? profileData.resumes : [];
        const fileId = resumes[0]?.id || resumes[0]?.ossId || resumes[0]?.fileId;
        if (fileId) {
          const file = await fastify.fileManager.services.getFileInstance({ id: fileId });
          const hash = file?.hash;
          if (hash) {
            const cached = await models.resume.findOne({ where: { fileMD5: hash } });
            resumeParsed = cached ? cached.get({ plain: true }) : null;
          }
        }
      } catch (e) {
        resumeParsed = null;
      }
    }
    const { resumes: _r, resumeParsed: _rp, ...submittedInfo } = profileData;

    const positionRef = positionId || employee.options?.position;
    const resolvedPositionId = typeof positionRef === 'object' && positionRef ? positionRef.id || positionRef.value : positionRef;
    let position = null;
    if (resolvedPositionId) {
      try {
        const pos = await services.position.detail(authenticatePayload, { id: String(resolvedPositionId) });
        const plain = pos.get ? pos.get({ plain: true }) : pos;
        position = {
          id: plain.id,
          name: plain.name,
          description: plain.description,
          requirement: plain.requirement,
          developmentGoal: plain.developmentGoal,
          skill: plain.skill,
          language: plain.language
        };
      } catch (e) {
        position = { id: String(resolvedPositionId) };
      }
    }

    const interviewSignals = extractInterviewSignals(interview);
    if (!interview && !resumeParsed && Object.keys(submittedInfo || {}).length === 0 && !employee.profile) {
      throw new Error('缺少可用的面试、简历或填写信息，无法生成洞察');
    }

    const filled = await runTalentInsightFill(fastify, {
      language: language || 'zh-CN',
      context: {
        employee: {
          id: employee.id,
          name: employee.name,
          phone: employee.phone,
          email: employee.email
        },
        position,
        interviewSignals,
        interviewError,
        resumeParsed,
        submittedInfo: Object.keys(submittedInfo || {}).length ? submittedInfo : { profile: employee.profile || null },
        profile: employee.profile || null
      },
      draft: {
        readiness: null,
        aiSuggest: null
      }
    });

    let persisted = null;
    let aiSuggestSaved = null;
    if (persist !== false) {
      aiSuggestSaved = await saveAiSuggest(authenticatePayload, {
        id: employee.id,
        shortTerm: filled.aiSuggest.shortTerm,
        longTerm: filled.aiSuggest.longTerm,
        matchPosition: filled.aiSuggest.matchPosition
      });
      if (position?.id) {
        persisted = await services.position.skillAnalysisSave(authenticatePayload, {
          positionId: String(position.id),
          employeeId: String(employee.id),
          readiness: filled.readiness.readiness,
          summary: filled.readiness.summary,
          metrics: filled.readiness.metrics,
          skills: filled.readiness.skills,
          priorityGaps: filled.readiness.priorityGaps,
          keySkillGaps: filled.readiness.keySkillGaps,
          developmentPlan: filled.readiness.developmentPlan
        });
      }
    }

    return {
      language: filled.language,
      readiness: filled.readiness,
      aiSuggest: filled.aiSuggest,
      persisted,
      aiSuggestSaved,
      signals: {
        hasInterview: !!interview,
        interviewError,
        questionnaireAnswered: !!(interviewSignals.questionnaireAnswers && Object.keys(interviewSignals.questionnaireAnswers).length),
        answerCount: interviewSignals.answers.length,
        hasResumeParsed: !!resumeParsed,
        hasSubmittedInfo: Object.keys(submittedInfo || {}).length > 0
      }
    };
  };

  const importTemplate = async ({ locale } = {}) => {
    const { buffer, filename } = buildEmployeeImportTemplate(locale);
    return {
      filename,
      contentBase64: buffer.toString('base64')
    };
  };

  const loadOrgNameMap = async tenantId => {
    if (!tenantModels?.org) {
      return new Map();
    }
    const orgs = await tenantModels.org.findAll({
      where: { tenantId },
      attributes: ['id', 'name', 'parentId', 'status']
    });
    return buildOrgNameMap(orgs);
  };

  const loadPositionNameMap = async tenantId => {
    const positions = await models.position.findAll({
      where: { tenantId },
      attributes: ['id', 'name', 'tenantOrgId', 'status']
    });
    return buildPositionNameMap(positions);
  };

  const enrichImportRows = async (authenticatePayload, rows) => {
    const { tenantId } = authenticatePayload;
    const [orgNameMap, positionNameMap] = await Promise.all([loadOrgNameMap(tenantId), loadPositionNameMap(tenantId)]);

    const emails = rows.map(row => row.email).filter(Boolean);
    const phones = rows.map(row => row.phone).filter(Boolean);
    let existing = [];
    if (emails.length || phones.length) {
      existing = await models.employee.findAll({
        where: {
          tenantId,
          [Op.or]: [
            emails.length ? { email: { [Op.in]: emails } } : null,
            phones.length ? { phone: { [Op.in]: phones } } : null
          ].filter(Boolean)
        },
        attributes: ['id', 'email', 'phone']
      });
    }
    const existingEmailSet = new Set(existing.map(item => item.email).filter(Boolean));
    const existingPhoneSet = new Set(existing.map(item => item.phone).filter(Boolean));

    const seenEmail = new Set();
    const seenPhone = new Set();

    return rows.map(row => {
      const errors = [];
      if (row.error) {
        errors.push(row.error);
      }
      // 部门/岗位可选：匹配不到或同名歧义时留空，警告写入 preview 不阻断导入
      const refs = resolveImportRefs(row, { orgNameMap, positionNameMap });
      errors.push(...(refs.errors || []));

      if (row.email) {
        if (existingEmailSet.has(row.email)) {
          errors.push('邮箱已存在');
        } else if (seenEmail.has(row.email)) {
          errors.push('文件内邮箱重复');
        } else {
          seenEmail.add(row.email);
        }
      }
      if (row.phone) {
        if (existingPhoneSet.has(row.phone)) {
          errors.push('手机号已存在');
        } else if (seenPhone.has(row.phone)) {
          errors.push('文件内手机号重复');
        } else {
          seenPhone.add(row.phone);
        }
      }

      const warningText = (refs.warnings || []).join('；') || null;
      return Object.assign({}, row, {
        tenantOrgIds: refs.tenantOrgIds,
        positionId: refs.positionId,
        // 未匹配成功的部门/岗位按留空展示与入库；匹配警告单独字段，预览「错误」列一并展示但不阻断
        department: refs.departmentMatched ? String(row.department || '').trim() : '',
        position: refs.positionMatched ? String(row.position || '').trim() : '',
        warning: warningText,
        error: errors.length ? errors.join('；') : null
      });
    });
  };

  const importPreview = async (authenticatePayload, { file }) => {
    const contentBase64 = file?.contentBase64 || file?.content || file;
    const { rows } = parseEmployeeExcel(contentBase64);
    const enriched = await enrichImportRows(authenticatePayload, rows);
    return {
      rows: enriched,
      validCount: enriched.filter(row => !row.error).length,
      errorCount: enriched.filter(row => !!row.error).length
    };
  };

  const importBatch = async (authenticatePayload, { rows }) => {
    if (!Array.isArray(rows) || !rows.length) {
      throw new Error('没有可导入的员工数据');
    }

    const enriched = await enrichImportRows(
      authenticatePayload,
      rows.map((row, index) =>
        Object.assign({}, row, {
          rowNumber: row.rowNumber || index + 1,
          name: row.name != null ? String(row.name).trim() : '',
          nameEn: row.nameEn != null ? String(row.nameEn).trim() : '',
          email: row.email != null ? String(row.email).trim() : '',
          phone: row.phone != null ? String(row.phone).trim() : '',
          department: row.department != null ? String(row.department).trim() : '',
          position: row.position != null ? String(row.position).trim() : '',
          error: row.error || null
        })
      )
    );

    const created = [];
    const errors = [];

    for (const row of enriched) {
      if (row.error) {
        errors.push({
          rowNumber: row.rowNumber,
          name: row.name,
          email: row.email,
          phone: row.phone,
          reason: row.error
        });
        continue;
      }
      try {
        const employee = await create(authenticatePayload, {
          name: row.name,
          nameEn: row.nameEn || '',
          email: row.email || '',
          phone: row.phone || '',
          gender: row.gender || undefined,
          status: row.status || 'ACTIVE',
          hireDate: row.hireDate || undefined,
          tenantOrgIds: row.tenantOrgIds || [],
          // 与表单一致存 { id, name }，列表/详情用 position.id 解析
          options: row.positionId
            ? {
                position: {
                  id: String(row.positionId),
                  name: row.position || undefined
                }
              }
            : {}
        });
        created.push({
          rowNumber: row.rowNumber,
          id: String(employee.id),
          name: employee.name
        });
      } catch (e) {
        errors.push({
          rowNumber: row.rowNumber,
          name: row.name,
          email: row.email,
          phone: row.phone,
          reason: e.message || '创建失败'
        });
      }
    }

    return {
      createdCount: created.length,
      errorCount: errors.length,
      created,
      errors
    };
  };

  Object.assign(fastify[options.name].services, {
    employee: {
      create,
      list,
      detail,
      myDetail,
      save,
      remove,
      setStatus,
      recommend,
      search,
      saveProfile,
      saveAiSuggest,
      generateTalentInsight,
      linkTenantUser,
      unlinkTenantUser,
      ensureEmployeeForTenantUser,
      reconcileEmployeesForTenant,
      autoLinkByContactAndName,
      isSyncEmployeeOnUserCreateEnabled,
      userList,
      adminUserList,
      orgSelectSource,
      selectPeople,
      importTemplate,
      importPreview,
      importBatch
    },
    performance: {
      create: createPerformance,
      list: performanceList,
      detail: performanceDetail,
      save: savePerformance,
      remove: removePerformance
    }
  });
});
