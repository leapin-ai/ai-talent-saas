const { countRoleAiMix, toAiMix } = require('../../utils/role-ai-mix');
const { isReadinessPublishedQuery, readinessPublishedIdWhere, readinessPublishedPositionIds, notListPublishedWhere } = require('../../utils/readiness-published-positions');
const { normalizeAiEfficiencyGain } = require('./constants');

/** 总览 KPI / 人员就绪汇总 / AI Mix */
module.exports = ({ models, services, Op, fastify }) => {
  const scopeWhere = tenantId => ({
    tenantId,
    status: { [Op.ne]: 'closed' }
  });

  const overviewScope = async (tenantId, readinessPublished) => {
    if (!isReadinessPublishedQuery(readinessPublished)) {
      return scopeWhere(tenantId);
    }
    return {
      tenantId,
      id: await readinessPublishedIdWhere(models, Op, tenantId)
    };
  };

  const workforceSummary = async (authenticatePayload, { readinessPublished } = {}) => {
    const { tenantId } = authenticatePayload;
    const base = await overviewScope(tenantId, readinessPublished);
    const notCompletedWhere = {
      [Op.or]: [{ assessmentStatus: null }, { assessmentStatus: { [Op.ne]: 'completed' } }]
    };
    const unpublishedWhere = notListPublishedWhere(Op);
    // 列表预览卡：高 / 中 / 低（仅已完成分析）+ 未发布（列表状态不是已发布）
    const sampleQuery = extra =>
      models.position.findAll({
        where: Object.assign({}, base, extra),
        attributes: ['id', 'name'],
        order: [['updatedAt', 'DESC']],
        limit: 3
      });
    const [highRows, mediumRows, lowRows, unpublishedRows, high, medium, low, unpublished, assessmentsRemaining, roleCount, mediumHighImpact] = await Promise.all([
      sampleQuery({ assessmentStatus: 'completed', changeMagnitude: 'high' }),
      sampleQuery({ assessmentStatus: 'completed', changeMagnitude: 'medium' }),
      sampleQuery({ assessmentStatus: 'completed', changeMagnitude: 'low' }),
      sampleQuery(unpublishedWhere),
      models.position.count({ where: Object.assign({}, base, { assessmentStatus: 'completed', changeMagnitude: 'high' }) }),
      models.position.count({ where: Object.assign({}, base, { assessmentStatus: 'completed', changeMagnitude: 'medium' }) }),
      models.position.count({ where: Object.assign({}, base, { assessmentStatus: 'completed', changeMagnitude: 'low' }) }),
      models.position.count({ where: Object.assign({}, base, unpublishedWhere) }),
      models.position.count({ where: Object.assign({}, base, notCompletedWhere) }),
      // 总览「全部岗位数」：readinessPublished 时与列表「状态=已发布」相同；否则为全部非关闭岗位
      models.position.count({ where: base }),
      // 总览「中高 AI 影响」：readiness 评估已完成且 magnitude 为中/高；已发布口径由 base.id 决定
      models.position.count({
        where: Object.assign({}, base, {
          assessmentStatus: 'completed',
          changeMagnitude: { [Op.in]: ['high', 'medium'] }
        })
      })
    ]);
    const namesOf = rows => (rows || []).map(item => item.name).filter(Boolean);
    return {
      // 总览 KPI（对齐设计稿 future-workforce）
      roleCount,
      rolesInScope: roleCount,
      rolesRequiringChange: mediumHighImpact,
      highChangeRoles: high,
      assessmentsRemaining,
      // 列表预览卡
      high,
      medium,
      low,
      unpublished,
      samples: {
        high: namesOf(highRows),
        medium: namesOf(mediumRows),
        low: namesOf(lowRows),
        unpublished: namesOf(unpublishedRows)
      },
      sampleNames: namesOf(highRows)
    };
  };

  const resolveEmployeePositionId = position => {
    if (position == null || position === '') {
      return null;
    }
    if (typeof position === 'string' || typeof position === 'number') {
      return String(position);
    }
    if (typeof position === 'object' && position.id != null && position.id !== '') {
      return String(position.id);
    }
    return null;
  };

  const normalizePeopleReadiness = value => {
    if (value == null || value === '') {
      return null;
    }
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return null;
    }
    return Math.min(100, Math.max(0, Math.round(num)));
  };

  const resolvePeopleAssessmentStatus = (assessment, now = Date.now()) => {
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
    if (assessmentDone || interviewDone) {
      return 'assessed';
    }
    const updatedAt = assessment.updatedAt ? new Date(assessment.updatedAt).getTime() : NaN;
    if (Number.isFinite(updatedAt) || assessment.id) {
      return 'assessed';
    }
    return 'never';
  };

  const resolvePeopleInviteStatus = (inviteStatus, optionsStatus) => {
    if (inviteStatus === 'done' || optionsStatus === 'done') {
      return 'assessed';
    }
    if (['invited', 'opened', 'filling', 'interviewing'].includes(inviteStatus) || optionsStatus === 'inProgress') {
      return 'inProgress';
    }
    return null;
  };

  /** 人员就绪度：对齐构成（0–59 / 60–79 / 80–100）+ 按进度（已评估 / 进行中 / 未开始） */
  const workforcePeopleSummary = async (authenticatePayload, { readinessPublished } = {}) => {
    const { tenantId } = authenticatePayload;
    const employees = await models.employee.findAll({
      where: { tenantId },
      attributes: ['id', 'tenantUserId', 'options', 'status']
    });

    const employeeIds = employees.map(item => item.id).filter(Boolean);
    const tenantUserIds = [...new Set(employees.map(item => item.tenantUserId).filter(Boolean))];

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

    const analysisReadinessMap = new Map();
    if (employeeIds.length && models.positionEmployeeSkillAnalysis) {
      const analyses = await models.positionEmployeeSkillAnalysis.findAll({
        where: {
          tenantId,
          employeeId: { [Op.in]: employeeIds }
        },
        attributes: ['employeeId', 'readiness', 'updatedAt'],
        order: [
          ['updatedAt', 'DESC'],
          ['id', 'DESC']
        ]
      });
      analyses.forEach(row => {
        const key = String(row.employeeId);
        if (!analysisReadinessMap.has(key)) {
          analysisReadinessMap.set(key, row.readiness);
        }
      });
    }

    const inviteStatusMap = new Map();
    if (employeeIds.length && models.talentCollectInvite) {
      const invites = await models.talentCollectInvite.findAll({
        where: {
          tenantId,
          employeeId: { [Op.in]: employeeIds },
          inviteType: 'employee'
        },
        attributes: ['employeeId', 'status', 'updatedAt'],
        order: [
          ['updatedAt', 'DESC'],
          ['id', 'DESC']
        ]
      });
      invites.forEach(invite => {
        const key = String(invite.employeeId);
        if (!inviteStatusMap.has(key)) {
          inviteStatusMap.set(key, invite.status);
        }
      });
    }

    const positionIds = [
      ...new Set(
        employees
          .map(item => {
            const plain = item.toJSON ? item.toJSON() : item;
            const options = plain.options && typeof plain.options === 'object' ? plain.options : {};
            return resolveEmployeePositionId(options.position);
          })
          .filter(Boolean)
      )
    ];
    // 对齐度仍要求岗位 readiness 已评估完成。readinessPublished 时，人只计入列表「状态=已发布」的岗位
    const publishedIdSet = isReadinessPublishedQuery(readinessPublished) ? new Set(await readinessPublishedPositionIds(models, Op, tenantId)) : null;
    const positionMetaMap = new Map();
    if (positionIds.length) {
      const positions = await models.position.findAll({
        where: {
          tenantId,
          id: { [Op.in]: positionIds }
        },
        attributes: ['id', 'assessmentStatus', 'status']
      });
      positions.forEach(position => {
        positionMetaMap.set(String(position.id), {
          assessed: position.assessmentStatus === 'completed',
          published: position.status === 'published'
        });
      });
    }
    const publishedOnly = publishedIdSet != null;

    const now = Date.now();
    const alignmentBuckets = {
      priority: { key: 'priority', min: 0, max: 59, n: 0 },
      building: { key: 'building', min: 60, max: 79, n: 0 },
      strong: { key: 'strong', min: 80, max: 100, n: 0 }
    };
    const progressCounts = { assessed: 0, in_progress: 0, not_started: 0 };
    // 总览「人才就绪度」分子：与人员就绪度列表「已就绪」相同
    let readyCount = 0;
    let readinessSum = 0;
    let readinessCount = 0;
    let scopedTotal = 0;

    employees.forEach(item => {
      const plain = item.toJSON ? item.toJSON() : item;
      const options = plain.options && typeof plain.options === 'object' ? plain.options : {};
      const positionId = resolveEmployeePositionId(options.position);
      const meta = positionId ? positionMetaMap.get(String(positionId)) : null;
      const positionPublished = !!(meta && meta.published);

      let lastAssessment = resolvePeopleAssessmentStatus(plain.tenantUserId ? assessmentMap.get(plain.tenantUserId) : null, now);
      if (lastAssessment === 'never') {
        const fromInvite = resolvePeopleInviteStatus(inviteStatusMap.get(String(plain.id)), options.talentCollectAssessment?.status);
        if (fromInvite) {
          lastAssessment = fromInvite;
        }
      }

      const hasAnalysis = analysisReadinessMap.has(String(plain.id));
      const fromAnalysis = hasAnalysis ? normalizePeopleReadiness(analysisReadinessMap.get(String(plain.id))) : null;
      if ((lastAssessment === 'never' || lastAssessment === 'inProgress') && hasAnalysis) {
        lastAssessment = 'assessed';
      }
      const fromOptions = lastAssessment === 'never' || lastAssessment === 'inProgress' ? null : normalizePeopleReadiness(options.readiness);
      const readiness = fromAnalysis != null ? fromAnalysis : fromOptions;
      if (lastAssessment === 'assessed' && positionPublished) {
        readyCount += 1;
      }
      if (publishedOnly && (!positionId || !publishedIdSet.has(String(positionId)))) {
        return;
      }
      scopedTotal += 1;
      const readinessPublishedFlag = meta ? meta.assessed === true : false;
      const showAlignment = readinessPublishedFlag && (lastAssessment === 'assessed' || lastAssessment === 'outdated') && readiness != null;

      if (showAlignment) {
        progressCounts.assessed += 1;
        readinessSum += readiness;
        readinessCount += 1;
        if (readiness >= 80) {
          alignmentBuckets.strong.n += 1;
        } else if (readiness >= 60) {
          alignmentBuckets.building.n += 1;
        } else {
          alignmentBuckets.priority.n += 1;
        }
      } else if (lastAssessment === 'inProgress') {
        progressCounts.in_progress += 1;
      } else {
        progressCounts.not_started += 1;
      }
    });

    const scoredTotal = readinessCount;
    const total = publishedOnly ? scopedTotal : employees.length;
    const progressTotal = Math.max(total, 1);
    const alignment = ['priority', 'building', 'strong'].map(key => {
      const bucket = alignmentBuckets[key];
      return {
        key: bucket.key,
        min: bucket.min,
        max: bucket.max,
        n: bucket.n,
        pct: scoredTotal ? Math.round((bucket.n / scoredTotal) * 100) : 0
      };
    });
    const progress = [
      {
        key: 'assessed',
        n: progressCounts.assessed,
        pct: Math.round((progressCounts.assessed / progressTotal) * 100)
      },
      {
        key: 'in_progress',
        n: progressCounts.in_progress,
        pct: Math.round((progressCounts.in_progress / progressTotal) * 100)
      },
      {
        key: 'not_started',
        n: progressCounts.not_started,
        pct: Math.round((progressCounts.not_started / progressTotal) * 100)
      }
    ];

    return {
      total,
      scored: scoredTotal,
      avgAlignment: scoredTotal ? Math.round(readinessSum / scoredTotal) : null,
      alignment,
      progress,
      peopleAssessed: {
        assessed: readyCount,
        total: employees.length
      }
    };
  };

  const toIdList = value => (Array.isArray(value) ? value : value == null || value === '' ? [] : String(value).split(',')).map(item => String(item).trim()).filter(Boolean);

  const expandOrgSubtree = async (tenantId, orgIds) => {
    const orgs = await fastify.tenant.services.org.list({ tenantId });
    const childrenMap = new Map();
    orgs.forEach(org => {
      const parentKey = org.parentId == null ? '' : String(org.parentId);
      childrenMap.set(parentKey, (childrenMap.get(parentKey) || []).concat(String(org.id)));
    });
    const scope = new Set();
    const stack = [...orgIds];
    while (stack.length) {
      const id = stack.pop();
      if (scope.has(id)) {
        continue;
      }
      scope.add(id);
      stack.push(...(childrenMap.get(id) || []));
    }
    return [...scope];
  };

  const countEmployeesByPosition = async (tenantId, positionIds) => {
    const map = new Map();
    if (!positionIds.length) {
      return map;
    }
    const [rows] = await fastify.sequelize.instance.query(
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
      { replacements: { tenantId, positionIds } }
    );
    (rows || []).forEach(row => {
      if (row.position_id) {
        map.set(String(row.position_id), Number(row.employee_count) || 0);
      }
    });
    return map;
  };

  // 任务 AI 构成与详情/列表共用：position.skill.aiExposure → high/medium/low（缺省计 unassessed）
  // 计数供提示文案；占比一律用 aiMix（toAiMix），前端不再自算
  // 默认按 readiness 评估完成并排除已关闭。readinessPublished 时只保留列表「状态=已发布」的岗位
  const workforceAiMix = async (authenticatePayload, { tenantOrgIds, assessmentStatus, readinessPublished } = {}) => {
    const { tenantId } = authenticatePayload;
    const assessmentList = toIdList(assessmentStatus);
    const where = {
      tenantId,
      assessmentStatus: { [Op.in]: assessmentList.length ? assessmentList : ['completed'] }
    };
    if (isReadinessPublishedQuery(readinessPublished)) {
      where.id = await readinessPublishedIdWhere(models, Op, tenantId);
    } else {
      where.status = { [Op.ne]: 'closed' };
    }
    const orgIds = toIdList(tenantOrgIds);
    if (orgIds.length) {
      where.tenantOrgId = { [Op.in]: await expandOrgSubtree(tenantId, orgIds) };
    }
    const positions = await models.position.findAll({
      where,
      attributes: ['id', 'name', 'skill', 'outlook', 'verdict'],
      order: [['createdAt', 'DESC']]
    });
    const positionIds = positions.map(item => String(item.id));
    const employeeCountMap = await countEmployeesByPosition(tenantId, positionIds);

    const emptyMix = () => ({ automated: 0, augmented: 0, humanLed: 0, unassessed: 0 });
    const mix = emptyMix();
    let weightedGain = 0;
    let gainWeight = 0;
    const roles = positions.map(position => {
      const skills = Array.isArray(position.skill) ? position.skill : [];
      const counted = countRoleAiMix(skills);
      mix.automated += counted.automated;
      mix.augmented += counted.augmented;
      mix.humanLed += counted.humanLed;
      mix.unassessed += counted.unassessed;
      const aiEfficiencyGain = normalizeAiEfficiencyGain(position.outlook?.aiEfficiencyGain ?? position.verdict?.aiEfficiencyGain);
      const employeeCount = employeeCountMap.get(String(position.id)) || 0;
      if (aiEfficiencyGain != null) {
        // 无在岗员工的岗位按 1 人计，避免被完全忽略
        const weight = Math.max(employeeCount, 1);
        weightedGain += aiEfficiencyGain * weight;
        gainWeight += weight;
      }
      return {
        id: position.id,
        name: position.name,
        total: counted.total,
        employeeCount,
        aiEfficiencyGain,
        automated: counted.automated,
        augmented: counted.augmented,
        humanLed: counted.humanLed,
        unassessed: counted.unassessed,
        aiMix: toAiMix(counted)
      };
    });

    return {
      positionCount: positions.length,
      taskCount: roles.reduce((sum, item) => sum + item.total, 0),
      mix,
      aiMix: toAiMix(mix),
      roles,
      capacity: {
        percent: gainWeight ? Math.round(weightedGain / gainWeight) : null,
        roleCount: roles.filter(item => item.aiEfficiencyGain != null).length
      }
    };
  };

  return {
    workforceSummary,
    workforcePeopleSummary,
    workforceAiMix
  };
};
