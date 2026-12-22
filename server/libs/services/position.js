const fp = require('fastify-plugin');
const omit = require('lodash/omit');
const { repairDevelopmentPlanItems } = require('../utils/llm-runner');
const { resolveEmployeeTargetTasks, alignSkillsToTargetTasks } = require('../utils/employee-tasks');
const { normalizeKeySkillGaps } = require('../utils/key-skill-gaps');
const { deriveAiMixPercents } = require('../utils/role-ai-mix');
const { climbOrgLeaderEmployees, buildLeaderLookupMaps } = require('../utils/resolve-org-leader-employees');
const { buildPositionListOrder } = require('../utils/position-list-sort');
const { isReadinessPublishedQuery, readinessPublishedIdWhere, notListPublishedWhere } = require('../utils/readiness-published-positions');
const { flipTaskPairs } = require('../utils/role-similarity');
const { normalizeCtaUrl } = require('../utils/readiness-report-map');

module.exports = fp(async (fastify, options) => {
  const { models, services } = fastify[options.name];
  const { Op } = fastify.sequelize.Sequelize;
  const tenantModels = () => fastify.tenant?.models;

  // 组织已删除/关闭时按「未设置部门」处理，不抛错
  const resolveTenantOrgId = async (authenticatePayload, tenantOrgId) => {
    if (tenantOrgId == null || tenantOrgId === '') {
      return null;
    }
    const orgEnums = await fastify.tenant.services.org.enums(authenticatePayload, {
      ids: [tenantOrgId]
    });
    if (!orgEnums.length) {
      return null;
    }
    return tenantOrgId;
  };

  /** 租户内岗位名称唯一（后台 / tenant / readiness 建岗共用）；excludeId 用于编辑时排除自身 */
  const assertUniqueName = async ({ tenantId, name, excludeId }) => {
    const trimmed = String(name || '').trim();
    if (!trimmed) {
      throw new Error('名称不能为空');
    }
    const where = { name: trimmed, tenantId };
    if (excludeId != null && excludeId !== '') {
      where.id = { [Op.not]: String(excludeId) };
    }
    if ((await models.position.count({ where })) > 0) {
      throw new Error('名称不能重复');
    }
    return trimmed;
  };

  const create = async (authenticatePayload, { name, language, locationType, tenantOrgId, ...data }) => {
    const { tenantId } = authenticatePayload;
    const uniqueName = await assertUniqueName({ tenantId, name });

    const resolvedTenantOrgId = await resolveTenantOrgId(authenticatePayload, tenantOrgId);
    if (!resolvedTenantOrgId) {
      throw new Error('组织部门不能为空');
    }

    return await models.position.create(
      Object.assign({}, data, {
        tenantId,
        tenantOrgId: resolvedTenantOrgId,
        name: uniqueName,
        language: language || 'zh-CN',
        locationType: locationType || 'on-site',
        status: data.status || 'draft',
        capacity: data.capacity || '',
        salary: data.salary || {},
        location: data.location || {},
        analysisStatus: 'idle',
        analysisProgress: 0,
        analysisTaskId: null
      })
    );
  };
  const detail = async (authenticatePayload, { id }) => {
    const { tenantId } = authenticatePayload;
    const position = await models.position.findByPk(id);
    if (!position) {
      throw new Error('未找到职位');
    }
    if (position.tenantId !== tenantId) {
      throw new Error('未找到职位');
    }

    const orgEnums = await fastify.tenant.services.org.enums(authenticatePayload, {
      ids: position.tenantOrgId ? [position.tenantOrgId] : []
    });
    // 关联组织已删：对外当作未设置部门
    if (position.tenantOrgId && !orgEnums.length) {
      position.setDataValue('tenantOrgId', null);
    }
    position.setDataValue('orgEnums', orgEnums);
    position.setDataValue('aiMix', deriveAiMix(position.skill));
    try {
      const strategies = await models.positionWorkforceStrategy.findAll({
        where: { tenantId, positionId: position.id },
        order: [['sortOrder', 'ASC']]
      });
      position.setDataValue(
        'workforceStrategy',
        strategies.map(row => (row.toJSON ? row.toJSON() : row))
      );
    } catch (e) {
      position.setDataValue('workforceStrategy', []);
    }

    return position;
  };

  const save = async (authenticatePayload, { id, name, language, locationType, tenantOrgId, ...data }) => {
    const position = await detail(authenticatePayload, { id });
    const { tenantId } = authenticatePayload;

    let resolvedTenantOrgId;
    if (tenantOrgId !== undefined) {
      resolvedTenantOrgId = await resolveTenantOrgId(authenticatePayload, tenantOrgId);
      if (!resolvedTenantOrgId) {
        throw new Error('组织部门不能为空');
      }
    }

    // 仅在本次请求带了 name 时校验重名（避免未传 name 时误查）
    let nextName;
    if (name !== undefined && name !== null) {
      nextName = await assertUniqueName({ tenantId, name, excludeId: position.id });
    }

    // 基础编辑表单不含 skill/verdict/分析态；禁止被请求体里的空值或脏字段覆盖
    const nextData = Object.assign(
      {},
      omit(data, ['tenantId', 'publishAt', 'orgEnums', 'analysisStatus', 'analysisProgress', 'analysisTaskId', 'id', 'createdAt', 'updatedAt', 'deletedAt']),
      nextName !== undefined && { name: nextName },
      language && { language },
      locationType && { locationType },
      tenantOrgId !== undefined && { tenantOrgId: resolvedTenantOrgId }
    );
    if (Object.prototype.hasOwnProperty.call(nextData, 'skill')) {
      if (!Array.isArray(nextData.skill)) {
        delete nextData.skill;
      } else {
        const normalizedSkill = normalizePositionSkills(nextData.skill);
        const existingSkill = Array.isArray(position.skill) ? position.skill : [];
        // 基础编辑未带技能时常见空数组；有存量则跳过，避免把分析生成的 skill 盖掉
        if (normalizedSkill.length === 0 && existingSkill.length > 0) {
          delete nextData.skill;
        } else {
          nextData.skill = normalizedSkill;
          nextData.changeMagnitude = deriveChangeMagnitude(nextData.skill);
        }
      }
    } else if (nextData.changeMagnitude !== undefined) {
      nextData.changeMagnitude = normalizeChangeMagnitude(nextData.changeMagnitude);
    }
    if (Object.prototype.hasOwnProperty.call(nextData, 'verdict')) {
      const emptyVerdict = nextData.verdict == null || typeof nextData.verdict !== 'object' || Array.isArray(nextData.verdict) || Object.keys(nextData.verdict).length === 0;
      const existingVerdict = position.verdict && typeof position.verdict === 'object' && !Array.isArray(position.verdict) ? position.verdict : null;
      if (emptyVerdict && existingVerdict && Object.keys(existingVerdict).length > 0) {
        delete nextData.verdict;
      } else if (emptyVerdict) {
        delete nextData.verdict;
      } else {
        nextData.verdict = normalizePositionVerdict(nextData.verdict);
      }
    }
    // draft 423 评估失败：补充岗位信息保存后回到待启动，并清掉失败中的就绪度流程
    if (position.assessmentStatus === 'error') {
      nextData.assessmentStatus = 'pending';
      const readiness = fastify[options.name].services.readiness;
      if (typeof readiness?.cancelByPosition === 'function') {
        try {
          await readiness.cancelByPosition({ tenantId }, { positionId: String(position.id) });
        } catch (e) {
          fastify.log.warn({ err: e, positionId: position.id }, 'clear failed readiness after position save');
        }
      }
    }
    const prevOrgId = position.tenantOrgId != null && position.tenantOrgId !== '' ? String(position.tenantOrgId) : null;
    await position.update(nextData);
    const nextOrgId =
      nextData.tenantOrgId !== undefined
        ? nextData.tenantOrgId != null && nextData.tenantOrgId !== ''
          ? String(nextData.tenantOrgId)
          : null
        : prevOrgId;
    if (prevOrgId && nextOrgId !== prevOrgId && services.orgLeaderPosition?.clearLeaderPositionRefs) {
      // 岗位迁出原组织树：清掉仍指向本岗的 org.options.leaderPositionId（精确按 positionId）
      await services.orgLeaderPosition.clearLeaderPositionRefs({
        tenantId: authenticatePayload.tenantId,
        positionId: position.id
      });
    }
    return position;
  };

  const remove = async (authenticatePayload, { id }) => {
    const position = await detail(authenticatePayload, { id });
    if (services.orgLeaderPosition?.clearLeaderPositionRefs) {
      await services.orgLeaderPosition.clearLeaderPositionRefs({
        tenantId: authenticatePayload.tenantId,
        positionId: position.id
      });
    }
    await position.destroy();
  };

  const setStatus = async (authenticatePayload, { id, status }, { skipSimilarity = false } = {}) => {
    const position = await detail(authenticatePayload, { id });
    const validStatuses = ['draft', 'published', 'closed'];
    if (!validStatuses.includes(status)) {
      throw new Error('状态值无效');
    }

    if (status === 'published') {
      await position.update({ status, publishAt: new Date() });
      // 列表「发布」才算相似度。就绪度流程的任务发布会自己进入 role_similarity，传入 skipSimilarity
      if (!skipSimilarity && services.readiness?.enqueuePositionSimilarity) {
        try {
          await services.readiness.enqueuePositionSimilarity({
            tenantId: authenticatePayload.tenantId,
            positionId: String(position.id),
            language: position.language
          });
        } catch (error) {
          fastify.log.warn({ err: error, positionId: position.id }, 'publish enqueue role similarity failed');
        }
      }
    } else {
      await position.update({ status });
    }
    return position;
  };

  const list = async (authenticatePayload, { filter = {}, perPage = 20, currentPage = 1, sort } = {}) => {
    const { tenantId } = authenticatePayload;
    const whereQuery = {};

    ['status', 'language', 'locationType', 'tenantOrgId', 'assessmentStatus'].forEach(name => {
      if (filter[name]) {
        whereQuery[name] = filter[name];
      }
    });

    if (isReadinessPublishedQuery(filter.readinessPublished)) {
      whereQuery.id = await readinessPublishedIdWhere(models, Op, tenantId);
    }

    const changeMagnitudeRaw = filter.changeMagnitude;
    const changeMagnitudePick = Array.isArray(changeMagnitudeRaw) ? changeMagnitudeRaw[0] : changeMagnitudeRaw;
    const changeMagnitudeValue = changeMagnitudePick && typeof changeMagnitudePick === 'object' ? changeMagnitudePick.value || changeMagnitudePick.id || null : changeMagnitudePick;
    if (['low', 'medium', 'high'].includes(changeMagnitudeValue)) {
      whereQuery.changeMagnitude = changeMagnitudeValue;
    }

    // 列表状态筛选（与 ListStatusCell 一致）
    // 优先级：error → interviews_in_progress(评估) → completed+published(已发布) → completed(完成) → 未评估
    const listStatusRaw = filter.listStatus;
    const listStatusPick = Array.isArray(listStatusRaw) ? listStatusRaw[0] : listStatusRaw;
    const listStatusValue = listStatusPick && typeof listStatusPick === 'object' ? listStatusPick.value || listStatusPick.id || null : listStatusPick;
    if (listStatusValue === 'publish' || listStatusValue === 'published') {
      whereQuery.status = 'published';
      whereQuery.assessmentStatus = 'completed';
    } else if (listStatusValue === 'complete') {
      whereQuery.assessmentStatus = 'completed';
      whereQuery.status = { [Op.ne]: 'published' };
    } else if (listStatusValue === 'assess' || listStatusValue === 'assessing') {
      whereQuery.assessmentStatus = 'interviews_in_progress';
    } else if (listStatusValue === 'unassessed') {
      whereQuery[Op.and] = [
        ...(whereQuery[Op.and] || []),
        {
          [Op.or]: [{ assessmentStatus: null }, { assessmentStatus: { [Op.notIn]: ['completed', 'interviews_in_progress', 'error'] } }]
        }
      ];
    }

    // 与 workforce.workforceSummary 预览卡口径一致（高/中/低/未发布）
    const kpiWhere = {
      high: { assessmentStatus: 'completed', changeMagnitude: 'high' },
      medium: { assessmentStatus: 'completed', changeMagnitude: 'medium' },
      low: { assessmentStatus: 'completed', changeMagnitude: 'low' },
      unpublished: notListPublishedWhere(Op),
      // 旧 key 兼容
      rolesInScope: {},
      rolesRequiringChange: { assessmentStatus: 'completed', changeMagnitude: { [Op.in]: ['medium', 'high'] } },
      highChangeRoles: { assessmentStatus: 'completed', changeMagnitude: 'high' },
      assessmentsRemaining: { [Op.or]: [{ assessmentStatus: null }, { assessmentStatus: { [Op.ne]: 'completed' } }] }
    }[filter.kpi];
    if (kpiWhere) {
      whereQuery[Op.and] = [Object.assign({ status: { [Op.ne]: 'closed' } }, kpiWhere)];
    }

    if (filter['ids'] && filter['ids'].length > 0) {
      whereQuery.id = {
        [Op.in]: filter['ids']
      };
    }

    if (filter['keyword']) {
      whereQuery[Op.or] = [
        {
          name: {
            [Op.like]: `%${filter['keyword']}%`
          }
        },
        {
          description: {
            [Op.like]: `%${filter['keyword']}%`
          }
        }
      ];
    }

    // 与 ListStatusCell 展示态一致：已发布 → 完成 → 评估中 → 失败 → 未评估；同态内按更新时间倒序
    const { Sequelize } = fastify.sequelize;
    const listStatusOrder = Sequelize.literal(`CASE
      WHEN assessment_status = 'completed' AND status = 'published' THEN 0
      WHEN assessment_status = 'completed' THEN 1
      WHEN assessment_status = 'interviews_in_progress' THEN 2
      WHEN assessment_status = 'error' THEN 3
      ELSE 4
    END`);
    const requestedOrder = buildPositionListOrder(sort, sql => Sequelize.literal(sql));
    const order =
      requestedOrder.kind === 'default'
        ? [
            [listStatusOrder, 'ASC'],
            ['updatedAt', 'DESC'],
            ['id', 'DESC']
          ]
        : requestedOrder.order;
    const { count, rows } = await models.position.findAndCountAll({
      where: Object.assign({}, whereQuery, {
        tenantId
      }),
      offset: perPage * (currentPage - 1),
      limit: perPage,
      order
    });

    const allOrgIds = [...new Set(rows.map(item => item.tenantOrgId).filter(id => id != null && id !== ''))];
    const orgEnums =
      allOrgIds.length > 0
        ? await fastify.tenant.services.org.enums(authenticatePayload, {
            ids: allOrgIds
          })
        : [];
    const validOrgIdSet = new Set(orgEnums.map(item => String(item.value)));

    const positionIds = rows.map(item => String(item.id));
    const employeeCountMap = new Map();
    if (positionIds.length > 0) {
      const sequelize = fastify.sequelize.instance;
      const [countRows] = await sequelize.query(
        `
        SELECT CASE
                 WHEN jsonb_typeof("options"->'position') = 'string' THEN "options"->>'position'
                 ELSE COALESCE("options"->'position'->>'id', '')
               END AS position_id,
               COUNT(*)::int AS employee_count
        FROM t_employee
        WHERE deleted_at IS NULL
          AND tenant_id = :tenantId
          AND CASE
                WHEN jsonb_typeof("options"->'position') = 'string' THEN "options"->>'position'
                ELSE COALESCE("options"->'position'->>'id', '')
              END IN (:positionIds)
        GROUP BY 1
        `,
        {
          replacements: {
            tenantId,
            positionIds
          }
        }
      );
      (countRows || []).forEach(row => {
        if (row.position_id) {
          employeeCountMap.set(String(row.position_id), Number(row.employee_count) || 0);
        }
      });
    }

    // 与详情 RoleInsights teamReadiness 同口径：已有就绪度分析记录的员工 readiness 平均值（四舍五入到整数）
    const readinessAvgMap = new Map();
    if (positionIds.length > 0 && models.positionEmployeeSkillAnalysis) {
      const analyses = await models.positionEmployeeSkillAnalysis.findAll({
        where: { tenantId, positionId: { [Op.in]: positionIds } },
        attributes: ['positionId', 'readiness'],
        raw: true
      });
      const buckets = new Map();
      analyses.forEach(row => {
        if (row.readiness == null || row.readiness === '') {
          return;
        }
        const num = Number(row.readiness);
        if (!Number.isFinite(num)) {
          return;
        }
        const key = String(row.positionId);
        const cur = buckets.get(key) || { sum: 0, count: 0 };
        cur.sum += Math.min(100, Math.max(0, Math.round(num)));
        cur.count += 1;
        buckets.set(key, cur);
      });
      buckets.forEach((cur, key) => {
        if (cur.count) {
          readinessAvgMap.set(key, Math.round(cur.sum / cur.count));
        }
      });
    }

    const orgById = new Map();
    const orgModel = tenantModels()?.org;
    if (orgModel) {
      const orgs = await orgModel.findAll({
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
      attributes: ['id', 'name', 'nameEn', 'tenantUserId', 'options']
    });
    const leaderLookup = buildLeaderLookupMaps(activeEmployees.map(item => (item.toJSON ? item.toJSON() : item)));

    const pageData = rows.map(row => {
      const plain = row.toJSON ? row.toJSON() : row;
      const tenantOrgId = plain.tenantOrgId != null && plain.tenantOrgId !== '' && validOrgIdSet.has(String(plain.tenantOrgId)) ? plain.tenantOrgId : null;
      const hasResults = plain.assessmentStatus === 'completed';
      const timeReleased = hasResults ? normalizeAiEfficiencyGain(plain.outlook?.aiEfficiencyGain ?? plain.verdict?.aiEfficiencyGain) : null;
      const readiness = readinessAvgMap.has(String(plain.id)) ? readinessAvgMap.get(String(plain.id)) : null;
      const impactScore = hasResults
        ? normalizeImpactScore(plain.outlook?.impactScore ?? plain.outlook?.impact_score ?? plain.verdict?.impactScore ?? plain.verdict?.impact_score)
        : null;
      let leaderName = '';
      let leaderEmployeeId = null;
      if (tenantOrgId) {
        const climbed = climbOrgLeaderEmployees({
          orgId: String(tenantOrgId),
          orgById,
          ctx: leaderLookup,
          skipEmployeeId: null
        });
        if (climbed.employee) {
          leaderName = climbed.employee.name || climbed.employee.nameEn || '';
          leaderEmployeeId = climbed.employee.id != null ? String(climbed.employee.id) : null;
        }
      }
      if (!leaderName) {
        const options = plain.options && typeof plain.options === 'object' ? plain.options : {};
        leaderName = options.managerName || options.manager || '';
      }
      return Object.assign({}, plain, {
        tenantOrgId,
        employeeCount: employeeCountMap.get(String(plain.id)) || 0,
        changeMagnitude: CHANGE_MAGNITUDE_VALUES.includes(plain.changeMagnitude) ? plain.changeMagnitude : deriveChangeMagnitude(plain.skill),
        aiMix: hasResults ? deriveAiMix(plain.skill) : null,
        timeReleased,
        readiness,
        impactScore,
        leaderName: leaderName || '',
        leaderEmployeeId
      });
    });

    return {
      orgEnums,
      pageData,
      totalCount: count
    };
  };

  const isPositionBigintId = value => /^\d+$/.test(value);

  const enums = async (authenticatePayload, { ids, names }) => {
    const { tenantId } = authenticatePayload;
    const idList = [];
    const nameList = (names || []).map(item => (item == null || item === '' ? null : String(typeof item === 'object' ? item.name || item.description : item))).filter(Boolean);
    (ids || [])
      .map(item => (item == null || item === '' ? null : String(typeof item === 'object' ? item.id || item.value : item)))
      .filter(Boolean)
      .forEach(value => {
        if (isPositionBigintId(value)) {
          idList.push(value);
        } else {
          // options.position / intentionPosition 可能存岗位名，不能放进 bigint id IN
          nameList.push(value);
        }
      });
    const uniqueIds = [...new Set(idList)];
    const uniqueNames = [...new Set(nameList)];
    if (!uniqueIds.length && !uniqueNames.length) {
      return [];
    }
    const orConditions = [];
    if (uniqueIds.length) {
      orConditions.push({ id: { [Op.in]: uniqueIds } });
    }
    if (uniqueNames.length) {
      orConditions.push({ name: { [Op.in]: uniqueNames } });
    }
    const whereQuery = {
      tenantId,
      ...(orConditions.length === 1 ? orConditions[0] : { [Op.or]: orConditions })
    };
    const positions = await models.position.findAll({
      where: whereQuery
    });

    return positions.map(item => {
      return {
        value: item.id != null ? String(item.id) : item.id,
        description: item.name,
        tenantOrgId: item.tenantOrgId || null
      };
    });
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

  const normalizeSkillConfidence = value => {
    const key = String(value || '')
      .trim()
      .toLowerCase();
    return key === 'high' || key === 'medium' || key === 'low' ? key : null;
  };

  const SOURCE_INFER_RULES = [
    { match: /简历|cv|resume/i, source: '简历' },
    { match: /linkedin/i, source: 'LinkedIn' },
    { match: /ai\s*面试|面试|interview/i, source: 'AI面试' },
    { match: /项目经历|项目/i, source: '项目经历' },
    { match: /\bjd\b|职位描述|岗位描述/i, source: 'JD' },
    { match: /绩效|performance/i, source: '绩效' },
    { match: /证书|认证|certification/i, source: '证书' },
    { match: /档案|profile/i, source: '档案' }
  ];

  const inferEvidenceSourceLabel = text => {
    const s = String(text || '');
    for (const rule of SOURCE_INFER_RULES) {
      if (rule.match.test(s)) {
        return rule.source;
      }
    }
    return '';
  };

  /** 统一成 [{ source, title, summary }]，每条都补齐 source/title */
  const normalizeSkillEvidenceValue = evidence => {
    const finalize = (summary, source, title) => {
      const text = String(summary || '').trim();
      if (!text) {
        return null;
      }
      let src = String(source || '').trim();
      if (!src || src === 'analysis' || src === 'skill' || src === '分析' || src === '分析依据') {
        src = inferEvidenceSourceLabel(text);
      }
      let ttl = String(title || '').trim();
      if (!ttl) {
        ttl = src || text.slice(0, 40);
      }
      return {
        source: src.slice(0, 64),
        title: ttl.slice(0, 200),
        summary: text.slice(0, 2000)
      };
    };
    const fromOne = item => {
      if (typeof item === 'string') {
        return finalize(item, '', '');
      }
      if (!item || typeof item !== 'object') {
        return null;
      }
      return finalize(item.summary || item.text || item.content || item.description || '', item.source || item.sourceType || item.sourceLabel || item.origin || '', item.title || '');
    };
    if (typeof evidence === 'string') {
      const text = evidence.trim();
      if (!text) {
        return undefined;
      }
      const lines = text
        .split(/\n+/)
        .map(line => line.trim())
        .filter(Boolean);
      if (lines.length > 1) {
        const list = lines.map(line => finalize(line, '', '')).filter(Boolean);
        return list.length ? list : undefined;
      }
      const one = finalize(text, '', '');
      return one ? [one] : undefined;
    }
    if (Array.isArray(evidence)) {
      const list = evidence.map(fromOne).filter(Boolean);
      return list.length ? list : undefined;
    }
    if (evidence && typeof evidence === 'object') {
      const one = fromOne(evidence);
      return one ? [one] : undefined;
    }
    return undefined;
  };

  const normalizeSkillRows = skills => {
    if (!Array.isArray(skills)) {
      return [];
    }
    const allowedStatus = new Set(['critical', 'gap', 'onTarget', 'above', 'unknown']);
    return skills
      .map(item => {
        if (!item || typeof item !== 'object') {
          return null;
        }
        const name = (typeof item.name === 'string' && item.name.trim()) || (typeof item.title === 'string' && item.title.trim()) || '';
        if (!name) {
          return null;
        }
        const current = Number(item.current);
        const required = Number(item.required);
        const rawStatus = typeof item.status === 'string' ? item.status.trim() : '';
        const status = rawStatus ? (allowedStatus.has(rawStatus) ? rawStatus : 'unknown') : undefined;
        const confidence = normalizeSkillConfidence(item.confidence);
        const evidence = normalizeSkillEvidenceValue(item.evidence);
        return {
          id: typeof item.id === 'string' && item.id ? item.id : undefined,
          name: name.slice(0, 200),
          current: Number.isFinite(current) ? Math.min(5, Math.max(0, Math.round(current))) : 0,
          required: Number.isFinite(required) ? Math.min(5, Math.max(0, Math.round(required))) : 0,
          ...(status ? { status } : {}),
          ...(confidence ? { confidence } : {}),
          ...(evidence !== undefined ? { evidence } : {})
        };
      })
      .filter(Boolean);
  };

  const normalizePriorityGaps = gaps => {
    if (!Array.isArray(gaps)) {
      return [];
    }
    return gaps
      .map((item, index) => {
        if (!item || typeof item !== 'object') {
          return null;
        }
        const title = typeof item.title === 'string' ? item.title.trim() : '';
        if (!title) {
          return null;
        }
        const rank = Number(item.rank);
        const current = Number(item.current);
        const required = Number(item.required);
        return {
          rank: Number.isFinite(rank) ? Math.round(rank) : index + 1,
          title: title.slice(0, 200),
          description: typeof item.description === 'string' ? item.description : '',
          ...(Number.isFinite(current) ? { current: Math.min(5, Math.max(0, Math.round(current))) } : {}),
          ...(Number.isFinite(required) ? { required: Math.min(5, Math.max(0, Math.round(required))) } : {})
        };
      })
      .filter(Boolean);
  };

  const normalizeRecommendedActions = list =>
    (Array.isArray(list) ? list : [])
      .map((item, index) => {
        if (!item || typeof item !== 'object') {
          return null;
        }
        const title = typeof item.title === 'string' ? item.title.trim() : typeof item.name === 'string' ? item.name.trim() : '';
        if (!title) {
          return null;
        }
        const rank = Number(item.rank);
        const summary =
          typeof item.summary === 'string'
            ? item.summary.trim()
            : typeof item.description === 'string'
              ? item.description.trim()
              : typeof item.detail === 'string'
                ? item.detail.trim()
                : '';
        const cta = typeof item.cta === 'string' ? item.cta.trim() : typeof item.action === 'string' ? item.action.trim() : '';
        const ctaUrl = normalizeCtaUrl(item.ctaUrl ?? item.cta_url);
        return {
          rank: Number.isFinite(rank) ? Math.round(rank) : index + 1,
          type: String(item.type || '')
            .trim()
            .toLowerCase()
            .slice(0, 40),
          title: title.slice(0, 200),
          summary: summary.slice(0, 1000),
          cta: cta.slice(0, 200),
          ...(ctaUrl ? { ctaUrl } : {})
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 12);

  const normalizeDevelopmentPlan = plan => {
    if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
      return null;
    }
    const recommendedActions = normalizeRecommendedActions(plan.recommendedActions || plan.recommended_actions);
    const horizons = Array.isArray(plan.horizons) ? plan.horizons : [];
    const normalizedHorizons = horizons
      .map((item, index) => {
        if (!item || typeof item !== 'object') {
          return null;
        }
        const rawItems = Array.isArray(item.items) ? item.items : Array.isArray(item.actions) ? item.actions : Array.isArray(item.tasks) ? item.tasks : [];
        const items = rawItems
          .map(row => {
            if (!row || typeof row !== 'object') {
              return null;
            }
            const titleRaw = (typeof row.title === 'string' && row.title) || (typeof row.name === 'string' && row.name) || (typeof row.content === 'string' && row.content) || (typeof row.text === 'string' && row.text) || '';
            const title = titleRaw.trim();
            if (!title) {
              return null;
            }
            const tagRaw = typeof row.tag === 'string' ? row.tag : typeof row.label === 'string' ? row.label : '';
            const metaRaw = typeof row.meta === 'string' ? row.meta : typeof row.description === 'string' ? row.description : typeof row.detail === 'string' ? row.detail : '';
            return {
              tag: tagRaw.trim().slice(0, 8),
              title: title.slice(0, 200),
              meta: metaRaw.trim().slice(0, 120)
            };
          })
          .filter(Boolean);
        return {
          key: typeof item.key === 'string' ? item.key : String(index + 1),
          label: typeof item.label === 'string' ? item.label.slice(0, 40) : '',
          period: typeof item.period === 'string' ? item.period.slice(0, 40) : '',
          title: typeof item.title === 'string' ? item.title.slice(0, 80) : '',
          tone: typeof item.tone === 'string' ? item.tone.slice(0, 20) : undefined,
          items,
          target: typeof item.target === 'string' ? item.target.slice(0, 120) : ''
        };
      })
      .filter(Boolean);

    // 允许仅有 recommendedActions（行动计划）而无 horizons
    if (normalizedHorizons.length === 0 && !recommendedActions.length) {
      return null;
    }

    return {
      subtitle: typeof plan.subtitle === 'string' ? plan.subtitle.slice(0, 80) : '',
      horizons: normalizedHorizons,
      ...(recommendedActions.length ? { recommendedActions } : {})
    };
  };

  const fillEmptyHorizonItems = plan => {
    const normalized = normalizeDevelopmentPlan(plan);
    if (!normalized) {
      return null;
    }
    if (!normalized.horizons.length) {
      return normalized;
    }
    const horizons = normalized.horizons.map(horizon => {
      if (Array.isArray(horizon.items) && horizon.items.length >= 2) {
        return horizon;
      }
      const focus = horizon.title || horizon.label || '阶段目标';
      return Object.assign({}, horizon, {
        items: [
          {
            tag: 'focus',
            title: `落实：${focus}`.slice(0, 200),
            meta: (horizon.target || '对照阶段目标推进并复盘').slice(0, 120)
          },
          {
            tag: 'practice',
            title: `专项练习：${focus}`.slice(0, 200),
            meta: '通过实际任务练习并记录卡点与改进'.slice(0, 120)
          }
        ]
      });
    });
    return Object.assign({}, normalized, { horizons });
  };

  const ensureDevelopmentPlan = async (plan, contextHint) => {
    let normalized = normalizeDevelopmentPlan(plan);
    if (!normalized) {
      return null;
    }
    if (!normalized.horizons.length) {
      return normalized;
    }
    const incomplete = normalized.horizons.some(h => !h.items || h.items.length < 2);
    if (incomplete) {
      const repaired = await repairDevelopmentPlanItems(fastify, normalized, contextHint);
      normalized = normalizeDevelopmentPlan(Object.assign({}, repaired || {}, { recommendedActions: normalized.recommendedActions })) || normalized;
    }
    return fillEmptyHorizonItems(normalized);
  };
  const normalizeMetrics = metrics => {
    if (!metrics || typeof metrics !== 'object') {
      return {};
    }
    const criticalGaps = Number(metrics.criticalGaps);
    const atOrAbove = Number(metrics.atOrAbove);
    const monthsToClose = Number(metrics.monthsToClose);
    return {
      criticalGaps: Number.isFinite(criticalGaps) ? Math.max(0, Math.round(criticalGaps)) : 0,
      atOrAbove: Number.isFinite(atOrAbove) ? Math.max(0, Math.round(atOrAbove)) : 0,
      monthsToClose: Number.isFinite(monthsToClose) ? Math.max(0, Math.round(monthsToClose)) : null
    };
  };

  const normalizePositionSkillItem = raw => {
    if (!raw || typeof raw !== 'object') {
      return null;
    }
    const originValues = ['existing', 'new'];
    const changeValues = ['must_build', 'ai_emerging', 'new', 'enhanced', 'stable', 'declining'];
    const levelValues = ['high', 'medium', 'low'];
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name) {
      return null;
    }
    const clampImportance = value => {
      const num = Number(value);
      if (!Number.isFinite(num)) {
        return 1;
      }
      return Math.min(5, Math.max(1, Math.round(num)));
    };
    const normalizeContentItem = raw => {
      if (!raw || typeof raw !== 'object') {
        return null;
      }
      const title = typeof raw.title === 'string' ? raw.title.trim() : '';
      const description =
        typeof raw.description === 'string' ? raw.description.trim() : typeof raw.desc === 'string' ? raw.desc.trim() : typeof raw.text === 'string' ? raw.text.trim() : typeof raw.content === 'string' ? raw.content.trim() : '';
      const source = typeof raw.source === 'string' ? raw.source.trim() : '';
      if (!title && !description && !source) {
        return null;
      }
      return {
        title: title.slice(0, 200),
        description: description.slice(0, 2000),
        source: source.slice(0, 200)
      };
    };
    const normalizeContentItems = value => {
      if (typeof value === 'string') {
        const text = value.trim();
        return text ? [{ title: '', description: text.slice(0, 2000), source: '' }] : [];
      }
      if (Array.isArray(value)) {
        return value.map(normalizeContentItem).filter(Boolean);
      }
      if (value && typeof value === 'object') {
        if (Array.isArray(value.items)) {
          return normalizeContentItems(value.items);
        }
        if (typeof value.text === 'string' || typeof value.desc === 'string' || typeof value.content === 'string' || typeof value.source === 'string' || typeof value.title === 'string' || typeof value.description === 'string') {
          const legacy = normalizeContentItem(value);
          return legacy ? [legacy] : [];
        }
      }
      return [];
    };
    const normalizeLegacyContentBlock = (value, defaultTitle) => {
      const items = normalizeContentItems(value);
      if (!items.length && typeof value === 'string' && value.trim()) {
        return [{ title: defaultTitle, description: value.trim().slice(0, 2000), source: '' }];
      }
      return items.map(item => ({
        ...item,
        title: item.title || defaultTitle
      }));
    };
    const normalizeSkillContentItems = raw => {
      if (!raw || typeof raw !== 'object') {
        return [];
      }
      const merged = [...normalizeContentItems(raw.contentItems), ...normalizeLegacyContentBlock(raw.jd, '职位描述 / 胜任力'), ...normalizeLegacyContentBlock(raw.shockReport, '冲击报告')];
      const seen = new Set();
      return merged.filter(item => {
        const key = `${item.title}\0${item.description}\0${item.source}`;
        if (seen.has(key)) {
          return false;
        }
        seen.add(key);
        return true;
      });
    };
    const changeFromRaw = changeValues.includes(raw.change) ? raw.change : null;
    const importanceNow = clampImportance(raw.importanceNow);
    const importanceYear = clampImportance(raw.importanceYear);
    const origin = originValues.includes(raw.origin) ? raw.origin : 'existing';
    let change = changeFromRaw;
    if (!change) {
      if (importanceYear <= importanceNow - 1) {
        change = 'declining';
      } else if (importanceYear >= importanceNow + 2 && origin === 'new') {
        change = 'ai_emerging';
      } else if (importanceYear >= importanceNow + 1) {
        change = origin === 'new' ? 'new' : 'enhanced';
      } else {
        change = 'stable';
      }
    }
    const readActivityText = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
    const activity = raw.activity && typeof raw.activity === 'object' && !Array.isArray(raw.activity) ? raw.activity : null;
    const groupedText = readActivityText(raw.activityGroup || activity?.activityGroup, 200);
    const groupedMatch = groupedText.match(/^([A-Za-z]?\d{1,3})\s*[·.\-–—:]?\s*(.*)$/);
    const groupedCode = groupedMatch && groupedMatch[1] ? groupedMatch[1].toUpperCase().slice(0, 32) : '';
    const groupedTitle = groupedMatch && groupedMatch[1] ? readActivityText(groupedMatch[2], 160) : groupedText.slice(0, 160);
    const activityCode = readActivityText(raw.activityCode, 32) || readActivityText(activity?.activityCode, 32) || readActivityText(activity?.code, 32) || groupedCode;
    const activityTitle = readActivityText(raw.activityTitle, 160) || readActivityText(activity?.activityTitle, 160) || readActivityText(activity?.title, 160) || readActivityText(activity?.content, 160) || groupedTitle;
    const formatActivityGroup = (code, title) => {
      const c = String(code || '')
        .trim()
        .slice(0, 32);
      const t = String(title || '')
        .trim()
        .slice(0, 160);
      if (c && t) {
        return `${c} · ${t}`.slice(0, 200);
      }
      return (c || t).slice(0, 200);
    };
    const clampTaskAxis = value => {
      if (value == null || value === '') {
        return null;
      }
      const num = Number(value);
      if (!Number.isFinite(num)) {
        return null;
      }
      return Math.min(100, Math.max(0, num));
    };
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : `skill-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      name: name.slice(0, 200),
      activityCode,
      activityTitle,
      activityGroup: formatActivityGroup(activityCode, activityTitle),
      origin,
      importanceNow,
      importanceYear,
      value: clampTaskAxis(raw.value),
      investment: clampTaskAxis(raw.investment),
      change,
      aiExposure: levelValues.includes(raw.aiExposure) ? raw.aiExposure : 'medium',
      confidence: levelValues.includes(raw.confidence) ? raw.confidence : 'medium',
      contentItems: normalizeSkillContentItems(raw)
    };
  };

  const normalizePositionSkills = skill => {
    if (!Array.isArray(skill)) {
      return [];
    }
    return skill.map(normalizePositionSkillItem).filter(Boolean);
  };

  const WORKFORCE_STRATEGY_ACTIONS = ['BUILD', 'MOVE', 'BUY', 'AUGMENT'];

  const normalizeWorkforceStrategyCards = list => {
    if (!Array.isArray(list)) {
      return [];
    }
    return list
      .map(item => {
        if (!item || typeof item !== 'object') {
          return null;
        }
        const action = String(item.action || item.type || '')
          .trim()
          .toUpperCase();
        if (!WORKFORCE_STRATEGY_ACTIONS.includes(action)) {
          return null;
        }
        const title = typeof item.title === 'string' ? item.title.trim() : '';
        const detail = typeof item.detail === 'string' ? item.detail.trim() : typeof item.description === 'string' ? item.description.trim() : '';
        if (!title && !detail) {
          return null;
        }
        return {
          action,
          title: title || action,
          detail
        };
      })
      .filter(Boolean);
  };

  const CHANGE_MAGNITUDE_VALUES = ['low', 'medium', 'high'];

  const normalizeChangeMagnitude = value => (CHANGE_MAGNITUDE_VALUES.includes(value) ? value : 'low');

  /** 由岗位 skill[].change 汇总出列表用的 Low/Medium/High */
  const deriveChangeMagnitude = skill => {
    const list = normalizePositionSkills(skill);
    if (list.length === 0) {
      return 'low';
    }
    let mustBuild = 0;
    let emergingOrNew = 0;
    let enhanced = 0;
    list.forEach(item => {
      if (item.change === 'must_build') {
        mustBuild += 1;
      } else if (item.change === 'ai_emerging' || item.change === 'new') {
        emergingOrNew += 1;
      } else if (item.change === 'enhanced') {
        enhanced += 1;
      }
    });
    if (mustBuild >= 1 || emergingOrNew >= 2) {
      return 'high';
    }
    if (emergingOrNew >= 1 || enhanced >= 1) {
      return 'medium';
    }
    return 'low';
  };

  /** 列表 / 详情 aiMix：与总览 workforceAiMix 共用 role-ai-mix（缺省不回落 medium） */
  // 不能先过 normalizePositionSkills：它会把缺省 aiExposure 补成 medium，导致 AI 增强偏高
  const deriveAiMix = skill => deriveAiMixPercents(Array.isArray(skill) ? skill : []);

  const normalizeAiEfficiencyGain = value => {
    if (value == null || value === '') {
      return null;
    }
    const num = Number(String(value).trim().replace(/%$/, ''));
    if (!Number.isFinite(num)) {
      return null;
    }
    return Math.max(0, Math.min(100, Math.round(num)));
  };

  const normalizeImpactScore = value => {
    if (value == null || value === '') {
      return null;
    }
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return null;
    }
    return Math.min(100, Math.max(0, Math.round(num * 10) / 10));
  };

  const normalizePositionVerdict = raw => {
    if (!raw || typeof raw !== 'object') {
      return { summary: '', today: '', future: '', futureLabel: '', aiEfficiencyGain: null, impactScore: null };
    }
    return {
      summary: typeof raw.summary === 'string' ? raw.summary : '',
      today: typeof raw.today === 'string' ? raw.today : '',
      future: typeof raw.future === 'string' ? raw.future : '',
      futureLabel: typeof raw.futureLabel === 'string' ? raw.futureLabel : '',
      aiEfficiencyGain: normalizeAiEfficiencyGain(raw.aiEfficiencyGain),
      impactScore: normalizeImpactScore(raw.impactScore ?? raw.impact_score)
    };
  };

  const skillAnalysisDetail = async (authenticatePayload, { positionId, employeeId }) => {
    const { tenantId } = authenticatePayload;
    if (!positionId || !employeeId) {
      throw new Error('岗位与员工不能为空');
    }

    const position = await detail(authenticatePayload, { id: positionId });
    const employee = await models.employee.findByPk(employeeId);
    if (!employee || employee.tenantId !== tenantId) {
      throw new Error('未找到员工');
    }

    const analysis = await models.positionEmployeeSkillAnalysis.findOne({
      where: {
        tenantId,
        positionId: String(positionId),
        employeeId: String(employeeId)
      }
    });

    return {
      position: {
        id: position.id,
        name: position.name
      },
      employee: {
        id: employee.id,
        name: employee.name || employee.nameEn || '',
        nameEn: employee.nameEn || '',
        avatar: employee.avatar || null
      },
      analysis: analysis
        ? {
            id: analysis.id,
            readiness: analysis.readiness,
            summary: analysis.summary || '',
            metrics: analysis.metrics || {},
            skills: analysis.skills || [],
            priorityGaps: analysis.priorityGaps || [],
            keySkillGaps: analysis.keySkillGaps || [],
            developmentPlan: analysis.developmentPlan || null
          }
        : null
    };
  };

  const skillAnalysisSave = async (authenticatePayload, { positionId, employeeId, readiness, summary, metrics, skills, priorityGaps, keySkillGaps, developmentPlan, replaceReadiness = false }) => {
    const { tenantId } = authenticatePayload;
    if (!positionId || !employeeId) {
      throw new Error('岗位与员工不能为空');
    }

    const position = await detail(authenticatePayload, { id: positionId });
    const employee = await models.employee.findByPk(employeeId);
    if (!employee || employee.tenantId !== tenantId) {
      throw new Error('未找到员工');
    }

    // 无岗位归属时补上，租户「人员」Tab 才能列出写回后的就绪度
    const currentPos = (() => {
      const raw = employee.options && typeof employee.options === 'object' ? employee.options.position : null;
      if (raw == null || raw === '') {
        return null;
      }
      if (typeof raw === 'object') {
        return raw.id != null ? String(raw.id) : null;
      }
      return String(raw);
    })();
    if (!currentPos) {
      const nextOptions = Object.assign({}, employee.options || {}, { position: String(positionId) });
      employee.set('options', nextOptions);
      employee.changed('options', true);
      if (position.tenantOrgId) {
        const orgIds = Array.isArray(employee.tenantOrgIds) ? employee.tenantOrgIds.map(String) : [];
        if (!orgIds.includes(String(position.tenantOrgId))) {
          employee.tenantOrgIds = [...orgIds, String(position.tenantOrgId)];
        }
      }
      await employee.save();
    }

    const payload = {
      readiness: normalizeReadiness(readiness),
      summary: typeof summary === 'string' ? summary : '',
      metrics: normalizeMetrics(metrics),
      skills: normalizeSkillRows(skills),
      priorityGaps: normalizePriorityGaps(priorityGaps),
      developmentPlan: await ensureDevelopmentPlan(developmentPlan)
    };
    // 其他编辑入口不带该字段，未传时保留库内已有值
    if (keySkillGaps !== undefined) {
      payload.keySkillGaps = normalizeKeySkillGaps(keySkillGaps);
    }

    let analysis = await models.positionEmployeeSkillAnalysis.findOne({
      where: {
        tenantId,
        positionId: String(positionId),
        employeeId: String(employeeId)
      }
    });

    if (analysis) {
      await analysis.update(payload);
    } else {
      analysis = await models.positionEmployeeSkillAnalysis.create({
        tenantId,
        positionId: String(positionId),
        employeeId: String(employeeId),
        ...payload
      });
    }

    // 同步 skills → employeeTaskReadiness（未来任务就绪表），否则档案页只认 taskReadiness 会空；只写已有岗位任务，不补建
    if (services.workforce?.importSkillReadiness && Array.isArray(payload.skills) && payload.skills.length) {
      try {
        await services.workforce.importSkillReadiness(authenticatePayload, {
          positionId: String(positionId),
          employeeId: String(employeeId),
          skills: payload.skills,
          replace: replaceReadiness === true
        });
      } catch (error) {
        fastify.log.warn({ err: error, positionId, employeeId }, 'skillAnalysisSave importSkillReadiness failed');
      }
    }

    return {
      id: analysis.id,
      readiness: analysis.readiness,
      summary: analysis.summary || '',
      metrics: analysis.metrics || {},
      skills: analysis.skills || [],
      priorityGaps: analysis.priorityGaps || [],
      keySkillGaps: analysis.keySkillGaps || [],
      developmentPlan: analysis.developmentPlan || null
    };
  };

  /** 岗位列表洞察：高变动幅度数量与样例名称（用于 InsightBanner） */
  const insight = async authenticatePayload => {
    const { tenantId } = authenticatePayload;
    const where = {
      tenantId,
      changeMagnitude: 'high'
    };
    const highChangeCount = await models.position.count({ where });
    const samples = await models.position.findAll({
      where,
      attributes: ['id', 'name'],
      order: [['updatedAt', 'DESC']],
      limit: 3
    });
    return {
      highChangeCount,
      sampleNames: samples.map(item => item.name).filter(Boolean)
    };
  };

  /** 岗位相似度无向边（组织重设计 / Role map）；按岗位任一端查出租户内全部关系 */
  const similarityEdges = async (authenticatePayload, { positionId }) => {
    const { tenantId } = authenticatePayload;
    if (!positionId) {
      throw new Error('岗位不能为空');
    }
    const id = String(positionId);
    const position = await detail(authenticatePayload, { id });
    if (!models.positionSimilarityEdge) {
      return { sourcePositionId: id, sourceName: position.name || '', edges: [] };
    }
    const rows = await models.positionSimilarityEdge.findAll({
      where: {
        tenantId,
        overlapRate: { [Op.gt]: 0 },
        [Op.or]: [{ positionIdLow: id }, { positionIdHigh: id }]
      },
      order: [
        ['overlapRate', 'DESC'],
        ['id', 'ASC']
      ]
    });
    const targetIds = [
      ...new Set(
        rows
          .map(row => {
            const low = String(row.positionIdLow);
            const high = String(row.positionIdHigh);
            return low === id ? high : high === id ? low : null;
          })
          .filter(Boolean)
      )
    ];
    const targets = targetIds.length
      ? await models.position.findAll({
          where: { tenantId, id: { [Op.in]: targetIds } },
          attributes: ['id', 'name']
        })
      : [];
    const nameById = new Map(targets.map(item => [String(item.id), item.name || '']));
    return {
      sourcePositionId: id,
      sourceName: position.name || '',
      edges: rows
        .map(row => {
          const low = String(row.positionIdLow);
          const high = String(row.positionIdHigh);
          const peerId = low === id ? high : high === id ? low : null;
          if (!peerId) {
            return null;
          }
          const viewingFromHigh = high === id;
          const rawPairs = Array.isArray(row.taskPairs) ? row.taskPairs : [];
          return {
            target_role_id: peerId,
            target_role_name: nameById.get(peerId) || '',
            overlap_rate: row.overlapRate,
            org_move_action: row.orgMoveAction,
            suggested_org_move: row.suggestedOrgMove || {},
            task_pairs: viewingFromHigh ? flipTaskPairs(rawPairs) : rawPairs,
            facets: row.facets || {},
            computedAt: row.computedAt
          };
        })
        .filter(Boolean)
    };
  };

  Object.assign(fastify[options.name].services, {
    position: {
      create,
      list,
      detail,
      save,
      remove,
      setStatus,
      enums,
      skillAnalysisDetail,
      skillAnalysisSave,
      similarityEdges,
      insight,
      assertUniqueName
    }
  });
});
