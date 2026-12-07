const fp = require('fastify-plugin');
const { normalizeProfileCompletionPercent } = require('../utils/profile-completion');
const { countRoleAiMix } = require('../utils/role-ai-mix');

const CHANGE_TAGS = ['critical_to_build', 'ai_emerging', 'new', 'increasing', 'stable', 'decreasing'];
const ACTIONS = ['BUILD', 'MOVE', 'BUY', 'AUGMENT'];
const READINESS_STATUS = ['critical', 'gap', 'onTarget', 'above', 'unknown'];

const SKILL_CHANGE_TO_TAG = {
  must_build: 'critical_to_build',
  ai_emerging: 'ai_emerging',
  new: 'new',
  enhanced: 'increasing',
  stable: 'stable',
  declining: 'decreasing'
};

const clampInt = (value, min, max, fallback) => {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(num)));
};

const mapSkillChange = change => SKILL_CHANGE_TO_TAG[change] || 'stable';

module.exports = fp(async (fastify, options) => {
  const { models, services } = fastify[options.name];
  const { Op } = fastify.sequelize.Sequelize;

  const scopeWhere = tenantId => ({
    tenantId,
    status: { [Op.ne]: 'closed' }
  });

  const workforceSummary = async authenticatePayload => {
    const { tenantId } = authenticatePayload;
    const base = scopeWhere(tenantId);
    const unpublishedWhere = {
      [Op.or]: [{ assessmentStatus: null }, { assessmentStatus: { [Op.ne]: 'completed' } }]
    };
    // 列表预览卡：高 / 中 / 低（仅已完成分析）+ 未发布（未完成洞察），与设计稿 /role-readiness 一致
    const sampleQuery = extra =>
      models.position.findAll({
        where: Object.assign({}, base, extra),
        attributes: ['id', 'name'],
        order: [['updatedAt', 'DESC']],
        limit: 3
      });
    const [highRows, mediumRows, lowRows, unpublishedRows, high, medium, low, unpublished, roleCount, mediumHighImpact] = await Promise.all([
      sampleQuery({ assessmentStatus: 'completed', changeMagnitude: 'high' }),
      sampleQuery({ assessmentStatus: 'completed', changeMagnitude: 'medium' }),
      sampleQuery({ assessmentStatus: 'completed', changeMagnitude: 'low' }),
      sampleQuery(unpublishedWhere),
      models.position.count({ where: Object.assign({}, base, { assessmentStatus: 'completed', changeMagnitude: 'high' }) }),
      models.position.count({ where: Object.assign({}, base, { assessmentStatus: 'completed', changeMagnitude: 'medium' }) }),
      models.position.count({ where: Object.assign({}, base, { assessmentStatus: 'completed', changeMagnitude: 'low' }) }),
      models.position.count({ where: Object.assign({}, base, unpublishedWhere) }),
      // 总览「全部岗位数」：分析范围内全部非关闭岗位
      models.position.count({ where: base }),
      // 总览「中高 AI 影响」：已发布且 magnitude 为中/高（草稿不计）
      models.position.count({
        where: Object.assign({}, base, {
          status: 'published',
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
      assessmentsRemaining: unpublished,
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
  const workforcePeopleSummary = async authenticatePayload => {
    const { tenantId } = authenticatePayload;
    const employees = await models.employee.findAll({
      where: {
        tenantId,
        status: { [Op.ne]: 'RESIGN' }
      },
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
    const alignmentBuckets = {
      priority: { key: 'priority', min: 0, max: 59, n: 0 },
      building: { key: 'building', min: 60, max: 79, n: 0 },
      strong: { key: 'strong', min: 80, max: 100, n: 0 }
    };
    const progressCounts = { assessed: 0, in_progress: 0, not_started: 0 };
    // 总览「已完成评估」：含跟进评估中（对齐设计 assessed / re_assessing / re_assessed）
    let peopleAssessedCount = 0;
    let readinessSum = 0;
    let readinessCount = 0;

    employees.forEach(item => {
      const plain = item.toJSON ? item.toJSON() : item;
      const options = plain.options && typeof plain.options === 'object' ? plain.options : {};
      const positionId = resolveEmployeePositionId(options.position);
      const published = positionId ? positionStatusMap.get(String(positionId)) === 'published' : false;

      let lastAssessment = resolvePeopleAssessmentStatus(plain.tenantUserId ? assessmentMap.get(plain.tenantUserId) : null, now);
      if (lastAssessment === 'never') {
        const fromInvite = resolvePeopleInviteStatus(inviteStatusMap.get(String(plain.id)), options.talentCollectAssessment?.status);
        if (fromInvite) {
          lastAssessment = fromInvite;
        }
      }

      const fromAnalysis = analysisReadinessMap.has(String(plain.id)) ? normalizePeopleReadiness(analysisReadinessMap.get(String(plain.id))) : null;
      if ((lastAssessment === 'never' || lastAssessment === 'inProgress') && fromAnalysis != null) {
        lastAssessment = 'assessed';
      }
      const fromOptions = lastAssessment === 'never' || lastAssessment === 'inProgress' ? null : normalizePeopleReadiness(options.readiness);
      const readiness = fromAnalysis != null ? fromAnalysis : fromOptions;
      const showAlignment = published && (lastAssessment === 'assessed' || lastAssessment === 'outdated') && readiness != null;

      if (lastAssessment === 'assessed' || lastAssessment === 'outdated' || lastAssessment === 'inProgress') {
        peopleAssessedCount += 1;
      }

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
    const total = employees.length;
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
        assessed: peopleAssessedCount,
        total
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
  const POSITION_STATUS = ['draft', 'published', 'closed'];

  const workforceAiMix = async (authenticatePayload, { tenantOrgIds, status } = {}) => {
    const { tenantId } = authenticatePayload;
    const statusList = toIdList(status).filter(item => POSITION_STATUS.includes(item));
    const where = { tenantId, status: { [Op.in]: statusList.length ? statusList : ['published'] } };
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
        unassessed: counted.unassessed
      };
    });

    return {
      positionCount: positions.length,
      taskCount: roles.reduce((sum, item) => sum + item.total, 0),
      mix,
      roles,
      capacity: {
        percent: gainWeight ? Math.round(weightedGain / gainWeight) : null,
        roleCount: roles.filter(item => item.aiEfficiencyGain != null).length
      }
    };
  };

  const markInterviewsInProgress = async ({ tenantId, positionId }) => {
    if (!positionId) {
      return;
    }
    const position = await models.position.findOne({ where: { id: positionId, tenantId } });
    if (!position || position.assessmentStatus === 'completed') {
      return;
    }
    if (position.assessmentStatus !== 'interviews_in_progress') {
      await position.update({ assessmentStatus: 'interviews_in_progress' });
    }
  };

  const markAnalysisCompleted = async position => {
    if (!position) {
      return;
    }
    if (position.assessmentStatus !== 'completed') {
      await position.update({ assessmentStatus: 'completed' });
    }
  };

  const listTasks = async (authenticatePayload, { positionId, changeTag, activityGroup, confidence } = {}) => {
    const { tenantId } = authenticatePayload;
    const where = { tenantId, positionId };
    if (changeTag && CHANGE_TAGS.includes(changeTag)) {
      where.changeTag = changeTag;
    }
    if (activityGroup) {
      where.activityGroup = activityGroup;
    }
    if (confidence) {
      where.confidence = confidence;
    }
    const rows = await models.positionTask.findAll({
      where,
      order: [
        ['sortOrder', 'ASC'],
        ['id', 'ASC']
      ]
    });
    return { pageData: rows.map(row => (row.toJSON ? row.toJSON() : row)) };
  };

  const replaceTasks = async (authenticatePayload, { positionId, tasks = [], outlook, workforceStrategy, skill } = {}) => {
    const { tenantId } = authenticatePayload;
    const position = await models.position.findOne({ where: { id: positionId, tenantId } });
    if (!position) {
      throw new Error('未找到职位');
    }
    const existing = await models.positionTask.findAll({ where: { tenantId, positionId } });
    const byKey = new Map(existing.map(row => [`${row.activityGroup}::${row.title}`, row]));
    const kept = new Set();
    const list = Array.isArray(tasks) ? tasks : [];
    for (let index = 0; index < list.length; index += 1) {
      const item = list[index] || {};
      const title = String(item.title || '').trim();
      if (!title) {
        continue;
      }
      const activityGroup = String(item.activityGroup || 'A01');
      const baseDetail = item.detail && typeof item.detail === 'object' ? item.detail : {};
      const aiExposure = ['high', 'medium', 'low'].includes(item.aiExposure) ? item.aiExposure : ['high', 'medium', 'low'].includes(baseDetail.aiExposure) ? baseDetail.aiExposure : null;
      const payload = {
        tenantId,
        positionId,
        activityGroup,
        sortOrder: Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : index,
        title,
        description: item.description || '',
        importanceNow: clampInt(item.importanceNow, 1, 5, 1),
        importanceFuture: clampInt(item.importanceFuture, 1, 5, 1),
        changeTag: CHANGE_TAGS.includes(item.changeTag) ? item.changeTag : mapSkillChange(item.change),
        confidence: ['high', 'medium', 'low'].includes(item.confidence) ? item.confidence : 'medium',
        workforceAction: ACTIONS.includes(item.workforceAction) ? item.workforceAction : null,
        detail: aiExposure ? Object.assign({}, baseDetail, { aiExposure }) : baseDetail
      };
      const key = `${activityGroup}::${title}`;
      const found = byKey.get(key);
      if (found) {
        await found.update(payload);
        kept.add(String(found.id));
      } else {
        const created = await models.positionTask.create(payload);
        kept.add(String(created.id));
      }
    }
    for (const row of existing) {
      if (!kept.has(String(row.id))) {
        await row.destroy();
      }
    }
    const positionPatch = {};
    if (outlook && typeof outlook === 'object') {
      positionPatch.outlook = outlook;
    }
    // 列表 deriveAiMix / 洞察回填依赖 position.skill.aiExposure；并刷新列表用 changeMagnitude
    if (Array.isArray(skill)) {
      positionPatch.skill = skill;
      const changes = skill.map(item => String(item?.change || '').toLowerCase());
      const mustBuild = changes.filter(item => item === 'must_build').length;
      const emergingOrNew = changes.filter(item => item === 'ai_emerging' || item === 'new').length;
      const enhanced = changes.filter(item => item === 'enhanced').length;
      if (mustBuild >= 1 || emergingOrNew >= 2) {
        positionPatch.changeMagnitude = 'high';
      } else if (emergingOrNew >= 1 || enhanced >= 1) {
        positionPatch.changeMagnitude = 'medium';
      } else {
        positionPatch.changeMagnitude = 'low';
      }
    }
    if (Object.keys(positionPatch).length) {
      await position.update(positionPatch);
    }
    if (Array.isArray(workforceStrategy)) {
      await models.positionWorkforceStrategy.destroy({ where: { tenantId, positionId } });
      for (let index = 0; index < workforceStrategy.length; index += 1) {
        const card = workforceStrategy[index] || {};
        if (!ACTIONS.includes(card.action)) {
          continue;
        }
        const scoreNum = card.score == null || card.score === '' ? NaN : Number(card.score);
        await models.positionWorkforceStrategy.create({
          tenantId,
          positionId,
          action: card.action,
          title: card.title || card.action,
          detail: card.detail || '',
          peopleCount: card.peopleCount == null ? null : Number(card.peopleCount),
          score: Number.isFinite(scoreNum) ? scoreNum : null,
          sortOrder: index
        });
      }
    }
    return listTasks(authenticatePayload, { positionId });
  };

  const tasksFromSkills = skills => {
    if (!Array.isArray(skills)) {
      return [];
    }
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
    return skills
      .map((skill, index) => {
        const title = (typeof skill?.name === 'string' && skill.name.trim()) || (typeof skill?.title === 'string' && skill.title.trim()) || '';
        if (!title) {
          return null;
        }
        const items = Array.isArray(skill.contentItems) ? skill.contentItems : [];
        const activityGroup = (typeof skill.activityGroup === 'string' && skill.activityGroup.trim()) || formatActivityGroup(skill.activityCode, skill.activityTitle) || 'Imported';
        return {
          activityGroup,
          sortOrder: index,
          title,
          description: items
            .map(item => item?.description)
            .filter(Boolean)
            .join('\n'),
          importanceNow: skill.importanceNow ?? skill.required ?? skill.current ?? 1,
          importanceFuture: skill.importanceYear ?? skill.importanceFuture ?? skill.required ?? 1,
          change: skill.change,
          confidence: skill.confidence,
          detail: {
            aiExposure: ['high', 'medium', 'low'].includes(skill.aiExposure) ? skill.aiExposure : 'medium',
            value: skill.value ?? null,
            investment: skill.investment ?? null,
            contentItems: items
              .map(item => ({
                title: typeof item?.title === 'string' ? item.title.trim() : '',
                description: typeof item?.description === 'string' ? item.description.trim() : typeof item?.desc === 'string' ? item.desc.trim() : '',
                source: typeof item?.source === 'string' ? item.source.trim() : ''
              }))
              .filter(item => item.title || item.description || item.source),
            whyToday: items[0]?.description || '',
            whyFuture: items[1]?.description || '',
            citations: items.map(item => ({ label: item?.source || item?.title || '' })).filter(item => item.label)
          }
        };
      })
      .filter(Boolean);
  };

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

  const outlookFromVerdict = verdict => {
    const data = verdict && typeof verdict === 'object' ? verdict : {};
    const impactRaw = data.impactScore ?? data.impact_score;
    const impactNum = impactRaw == null || impactRaw === '' ? NaN : Number(impactRaw);
    return {
      summary: data.summary || '',
      drivesSuccessNow: data.today ? [data.today] : [],
      howRoleChanging: data.future ? [data.future] : [],
      aiImpact: data.futureLabel || '',
      aiEfficiencyGain: normalizeAiEfficiencyGain(data.aiEfficiencyGain),
      impactScore: Number.isFinite(impactNum) ? Math.min(100, Math.max(0, Math.round(impactNum * 10) / 10)) : null
    };
  };

  const replaceTasksFromAnalysis = async (authenticatePayload, { position, positionPayload, skipAssessmentStatusUpdate = false }) => {
    const skills = Array.isArray(positionPayload?.skill) ? positionPayload.skill : position.skill;
    const verdict = positionPayload?.verdict || position.verdict;
    const tasks = Array.isArray(positionPayload?.tasks) ? positionPayload.tasks : tasksFromSkills(skills);
    const outlook = positionPayload?.outlook && typeof positionPayload.outlook === 'object' ? positionPayload.outlook : outlookFromVerdict(verdict);
    const workforceStrategy = Array.isArray(positionPayload?.workforceStrategy) ? positionPayload.workforceStrategy : [];
    await replaceTasks(authenticatePayload, {
      positionId: position.id,
      tasks,
      outlook,
      workforceStrategy
    });
    // 经理邀请触发的 AI 岗位分析：只落分析产物，不改职位列表「状态」(assessmentStatus)
    if (!skipAssessmentStatusUpdate) {
      await markAnalysisCompleted(position);
    }
  };

  const listStrategies = async (authenticatePayload, { positionId }) => {
    const rows = await models.positionWorkforceStrategy.findAll({
      where: { tenantId: authenticatePayload.tenantId, positionId },
      order: [['sortOrder', 'ASC']]
    });
    return rows.map(row => (row.toJSON ? row.toJSON() : row));
  };

  const ACTION_REASON = { BUILD: 'build', MOVE: 'move', BUY: 'hire', AUGMENT: 'tech' };

  /** 总览「优先行动」：按 workforce_strategy.score 降序取最高 N 条 */
  const priorityActions = async (authenticatePayload, { limit = 6, status = 'published' } = {}) => {
    const { tenantId } = authenticatePayload;
    const take = Math.min(Math.max(Number(limit) || 6, 1), 50);
    const statuses = String(status || 'published')
      .split(',')
      .map(item => item.trim())
      .filter(Boolean);
    const positionWhere = { tenantId };
    if (statuses.length) {
      positionWhere.status = { [Op.in]: statuses };
    }
    const rows = await models.positionWorkforceStrategy.findAll({
      where: {
        tenantId,
        score: { [Op.ne]: null }
      },
      include: [
        {
          model: models.position,
          required: true,
          where: positionWhere,
          attributes: ['id', 'name', 'tenantOrgId', 'status']
        }
      ],
      order: [
        ['score', 'DESC'],
        ['sortOrder', 'ASC'],
        ['id', 'ASC']
      ],
      limit: take
    });

    const orgIds = [...new Set(rows.map(row => row.position?.tenantOrgId).filter(id => id != null && id !== '').map(String))];
    const orgNameById = new Map();
    if (orgIds.length && typeof fastify.tenant?.services?.org?.enums === 'function') {
      const orgEnums = await fastify.tenant.services.org.enums(authenticatePayload, { ids: orgIds });
      (orgEnums || []).forEach(org => {
        orgNameById.set(String(org.value), org.description || '');
      });
    }

    return {
      pageData: rows.map(row => {
        const plain = row.toJSON ? row.toJSON() : row;
        const position = plain.position || {};
        const orgId = position.tenantOrgId != null && position.tenantOrgId !== '' ? String(position.tenantOrgId) : null;
        return {
          id: String(plain.id),
          roleId: position.id != null ? String(position.id) : null,
          roleTitle: position.name || '-',
          department: (orgId && orgNameById.get(orgId)) || '-',
          action: plain.action,
          reason: ACTION_REASON[plain.action] || 'build',
          title: plain.title || plain.action,
          detail: plain.detail || '',
          score: plain.score == null ? null : Number(plain.score)
        };
      })
    };
  };

  const deriveReadinessStatus = (current, required) => {
    if (current >= required && required > 0 && current > required) {
      return 'above';
    }
    if (current >= required) {
      return 'onTarget';
    }
    if (required - current >= 2) {
      return 'critical';
    }
    return 'gap';
  };

  const getTaskReadiness = async (authenticatePayload, { positionId, employeeId, status, activityGroup } = {}) => {
    const { tenantId } = authenticatePayload;
    const where = { tenantId, positionId, employeeId };
    if (status && READINESS_STATUS.includes(status)) {
      where.status = status;
    }
    const rows = await models.employeeTaskReadiness.findAll({
      where,
      include: [{ model: models.positionTask, required: true }],
      order: [['id', 'ASC']]
    });
    const pageData = rows
      .map(row => {
        const plain = row.toJSON ? row.toJSON() : row;
        const task = plain.positionTask || {};
        // 个人任务 = 岗位任务 − AI 新兴任务
        if (task.changeTag === 'ai_emerging') {
          return null;
        }
        if (activityGroup && task.activityGroup !== activityGroup) {
          return null;
        }
        return {
          id: plain.id,
          taskId: plain.taskId || plain.positionTaskId,
          current: plain.current,
          required: plain.required,
          status: plain.status,
          confidence: plain.confidence,
          title: task.title,
          activityGroup: task.activityGroup,
          changeTag: task.changeTag,
          importanceNow: task.importanceNow,
          importanceFuture: task.importanceFuture
        };
      })
      .filter(Boolean);
    return { pageData };
  };

  const replaceTaskReadiness = async (authenticatePayload, { positionId, employeeId, rows = [] } = {}) => {
    const { tenantId } = authenticatePayload;
    const list = Array.isArray(rows) ? rows : [];
    for (const item of list) {
      const rawTaskId = item.taskId || item.positionTaskId;
      // taskId 必须是 bigint；拒绝 skill-* 等字符串，避免 invalid input syntax for type bigint
      const taskId = rawTaskId != null && /^\d+$/.test(String(rawTaskId).trim()) ? String(rawTaskId).trim() : null;
      if (!taskId) {
        continue;
      }
      const current = clampInt(item.current, 0, 5, 0);
      const required = clampInt(item.required, 0, 5, 0);
      const status = READINESS_STATUS.includes(item.status) ? item.status : deriveReadinessStatus(current, required);
      const confidence = ['high', 'medium', 'low'].includes(item.confidence) ? item.confidence : 'medium';
      const found = await models.employeeTaskReadiness.findOne({
        where: { tenantId, employeeId, taskId }
      });
      const payload = { tenantId, positionId, employeeId, taskId, current, required, status, confidence };
      if (found) {
        await found.update(payload);
      } else {
        await models.employeeTaskReadiness.create(payload);
      }
    }
    return getTaskReadiness(authenticatePayload, { positionId, employeeId });
  };

  // 由 skills 补建的 Imported 任务，若已无任何员工就绪度引用则删除，避免旧 AI 技能名残留在岗位上
  const removeOrphanImportedTasks = async ({ tenantId, positionId }) => {
    const imported = await models.positionTask.findAll({
      where: { tenantId, positionId, activityGroup: 'Imported' }
    });
    if (!imported.length) {
      return;
    }
    const referenced = await models.employeeTaskReadiness.findAll({
      attributes: ['taskId'],
      where: { tenantId, taskId: { [Op.in]: imported.map(task => String(task.id)) } }
    });
    const referencedIds = new Set(referenced.map(row => String(row.taskId)));
    for (const task of imported) {
      if (referencedIds.has(String(task.id))) {
        continue;
      }
      if (models.evidenceTaskLink) {
        await models.evidenceTaskLink.destroy({ where: { tenantId, positionTaskId: String(task.id) } });
      }
      await task.destroy();
    }
  };

  const importSkillReadiness = async (authenticatePayload, { positionId, employeeId, skills = [], ensureTasks = false, replace = false } = {}) => {
    const { tenantId } = authenticatePayload;
    const skillList = Array.isArray(skills) ? skills : [];
    const skillTitle = skill => (typeof skill?.name === 'string' && skill.name.trim()) || (typeof skill?.title === 'string' && skill.title.trim()) || '';

    let tasks = await models.positionTask.findAll({
      where: { tenantId, positionId }
    });
    const byTitle = new Map(tasks.map(task => [String(task.title).trim().toLowerCase(), task]));

    // 岗位尚无匹配任务时，按 skills 补建（不删除已有任务），否则就绪度永远对不上
    if (ensureTasks && skillList.length) {
      const missing = tasksFromSkills(skillList).filter(task => task.title && !byTitle.has(String(task.title).trim().toLowerCase()));
      for (let index = 0; index < missing.length; index += 1) {
        const item = missing[index];
        const created = await models.positionTask.create({
          tenantId,
          positionId,
          activityGroup: item.activityGroup || 'Imported',
          sortOrder: Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : tasks.length + index,
          title: item.title,
          description: item.description || '',
          importanceNow: clampInt(item.importanceNow, 1, 5, 1),
          importanceFuture: clampInt(item.importanceFuture, 1, 5, 1),
          changeTag: CHANGE_TAGS.includes(item.changeTag) ? item.changeTag : mapSkillChange(item.change),
          confidence: ['high', 'medium', 'low'].includes(item.confidence) ? item.confidence : 'medium',
          workforceAction: null,
          detail: item.detail && typeof item.detail === 'object' ? item.detail : {}
        });
        byTitle.set(String(created.title).trim().toLowerCase(), created);
        tasks.push(created);
      }
    }

    const rows = skillList
      .map(skill => {
        const title = skillTitle(skill);
        if (!title) {
          return null;
        }
        const task = byTitle.get(title.toLowerCase());
        if (!task || task.changeTag === 'ai_emerging') {
          return null;
        }
        return {
          taskId: task.id,
          current: skill.current,
          required: skill.required,
          status: skill.status,
          confidence: skill.confidence || 'medium'
        };
      })
      .filter(Boolean);
    if (!rows.length) {
      return { pageData: [], unmapped: true };
    }
    if (replace) {
      await models.employeeTaskReadiness.destroy({
        where: { tenantId, positionId, employeeId, taskId: { [Op.notIn]: rows.map(row => String(row.taskId)) } }
      });
      await removeOrphanImportedTasks({ tenantId, positionId });
    }
    return replaceTaskReadiness(authenticatePayload, { positionId, employeeId, rows });
  };

  const listEvidence = async (authenticatePayload, { employeeId, sourceType, taskId } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!employeeId) {
      throw new Error('员工ID不能为空');
    }
    const where = { tenantId, employeeId };
    if (sourceType) {
      where.sourceType = sourceType;
    }

    let rows;
    const hasTaskFilter = taskId != null && String(taskId).trim() !== '';
    const numericTaskId = hasTaskFilter && /^\d+$/.test(String(taskId).trim()) ? String(taskId).trim() : null;
    if (hasTaskFilter && !numericTaskId) {
      // 非 bigint（如 skill-*）不当作任务过滤，避免 PG invalid input syntax for type bigint
      return { pageData: [] };
    }
    if (numericTaskId && models.evidenceTaskLink) {
      const links = await models.evidenceTaskLink.findAll({
        where: { tenantId, positionTaskId: numericTaskId },
        include: [
          {
            model: models.evidenceItem,
            required: true,
            where: { tenantId, employeeId }
          }
        ],
        order: [['id', 'DESC']]
      });
      rows = links.map(link => {
        const plain = link.toJSON ? link.toJSON() : link;
        const item = plain.evidenceItem || {};
        return Object.assign({}, item, {
          linkId: plain.id,
          taskId: numericTaskId
        });
      });
    } else {
      rows = await models.evidenceItem.findAll({
        where,
        order: [
          ['capturedAt', 'DESC'],
          ['id', 'DESC']
        ]
      });
      rows = rows.map(row => (row.toJSON ? row.toJSON() : row));
    }

    return { pageData: rows, totalCount: rows.length };
  };

  const SOURCE_TYPES = ['cv', 'linkedin', 'ai_interview', 'interview', 'project', 'certification', 'jd', 'performance', 'external', 'profile'];

  const normalizeEvidenceItem = item => {
    if (!item || typeof item !== 'object') {
      return null;
    }
    const summary = typeof item.summary === 'string' ? item.summary.trim() : '';
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!summary && !title) {
      return null;
    }
    const sourceType = SOURCE_TYPES.includes(item.sourceType) ? item.sourceType : 'profile';
    return {
      id: item.id ? String(item.id) : null,
      sourceType,
      title: title || summary.slice(0, 80),
      summary: summary || title,
      fileId: item.fileId ? String(item.fileId) : null,
      uri: item.uri ? String(item.uri) : null,
      confidence: ['high', 'medium', 'low'].includes(item.confidence) ? item.confidence : null
    };
  };

  /**
   * 替换某任务下的证据：写入/更新证据项，并重建 task 关联。
   */
  const replaceTaskEvidence = async (authenticatePayload, { employeeId, taskId, items = [] } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!employeeId || !taskId) {
      throw new Error('员工与任务不能为空');
    }
    const employee = await models.employee.findByPk(employeeId);
    if (!employee || String(employee.tenantId) !== String(tenantId)) {
      throw new Error('未找到员工');
    }
    const task = await models.positionTask.findByPk(String(taskId));
    if (!task || String(task.tenantId) !== String(tenantId)) {
      throw new Error('未找到岗位任务');
    }

    const list = (Array.isArray(items) ? items : []).map(normalizeEvidenceItem).filter(Boolean);

    const existingLinks = await models.evidenceTaskLink.findAll({
      where: { tenantId, positionTaskId: String(taskId) },
      include: [
        {
          model: models.evidenceItem,
          required: false,
          where: { employeeId: String(employeeId) }
        }
      ]
    });

    const keepEvidenceIds = new Set();
    const nextLinks = [];

    for (const item of list) {
      let evidence;
      if (item.id) {
        evidence = await models.evidenceItem.findOne({
          where: { id: item.id, tenantId, employeeId: String(employeeId) }
        });
      }
      if (evidence) {
        await evidence.update({
          sourceType: item.sourceType,
          title: item.title,
          summary: item.summary,
          fileId: item.fileId,
          uri: item.uri,
          confidence: item.confidence,
          capturedAt: evidence.capturedAt || new Date()
        });
      } else {
        evidence = await models.evidenceItem.create({
          tenantId,
          employeeId: String(employeeId),
          sourceType: item.sourceType,
          title: item.title,
          summary: item.summary,
          fileId: item.fileId,
          uri: item.uri,
          confidence: item.confidence,
          capturedAt: new Date()
        });
      }
      keepEvidenceIds.add(String(evidence.id));
      nextLinks.push(String(evidence.id));
    }

    for (const link of existingLinks) {
      const plain = link.toJSON ? link.toJSON() : link;
      const evidenceId = String(plain.evidenceItemId || plain.evidenceItem?.id || '');
      const belongsToEmployee = plain.evidenceItem && String(plain.evidenceItem.employeeId) === String(employeeId);
      if (!belongsToEmployee && plain.evidenceItem) {
        continue;
      }
      // 无 include 命中时仍按 evidenceItemId 查属主
      if (!plain.evidenceItem && evidenceId) {
        const owned = await models.evidenceItem.findOne({
          where: { id: evidenceId, tenantId, employeeId: String(employeeId) }
        });
        if (!owned) {
          continue;
        }
      }
      if (!keepEvidenceIds.has(evidenceId)) {
        await link.destroy();
      }
    }

    for (const evidenceId of nextLinks) {
      const found = await models.evidenceTaskLink.findOne({
        where: { tenantId, evidenceItemId: evidenceId, positionTaskId: String(taskId) }
      });
      if (!found) {
        await models.evidenceTaskLink.create({
          tenantId,
          evidenceItemId: evidenceId,
          positionTaskId: String(taskId)
        });
      }
    }

    return listEvidence(authenticatePayload, { employeeId, taskId });
  };

  /**
   * 保存员工通用证据（档案来源区）；可选关联多个 taskIds。
   */
  const saveEvidence = async (authenticatePayload, { employeeId, id, sourceType, title, summary, fileId, uri, confidence, taskIds } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!employeeId) {
      throw new Error('员工ID不能为空');
    }
    const employee = await models.employee.findByPk(employeeId);
    if (!employee || String(employee.tenantId) !== String(tenantId)) {
      throw new Error('未找到员工');
    }
    const normalized = normalizeEvidenceItem({ id, sourceType, title, summary, fileId, uri, confidence });
    if (!normalized) {
      throw new Error('请填写证据标题或摘要');
    }

    let row;
    if (normalized.id) {
      row = await models.evidenceItem.findOne({
        where: { id: normalized.id, tenantId, employeeId: String(employeeId) }
      });
      if (!row) {
        throw new Error('证据不存在');
      }
      await row.update({
        sourceType: normalized.sourceType,
        title: normalized.title,
        summary: normalized.summary,
        fileId: normalized.fileId,
        uri: normalized.uri,
        confidence: normalized.confidence
      });
    } else {
      row = await models.evidenceItem.create({
        tenantId,
        employeeId: String(employeeId),
        sourceType: normalized.sourceType,
        title: normalized.title,
        summary: normalized.summary,
        fileId: normalized.fileId,
        uri: normalized.uri,
        confidence: normalized.confidence,
        capturedAt: new Date()
      });
    }

    const linkTaskIds = Array.isArray(taskIds) ? taskIds.map(String).filter(Boolean) : [];
    for (const taskId of linkTaskIds) {
      const found = await models.evidenceTaskLink.findOne({
        where: { tenantId, evidenceItemId: row.id, positionTaskId: taskId }
      });
      if (!found) {
        await models.evidenceTaskLink.create({
          tenantId,
          evidenceItemId: row.id,
          positionTaskId: taskId
        });
      }
    }

    return row.toJSON ? row.toJSON() : row;
  };

  const removeEvidence = async (authenticatePayload, { id, employeeId } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!id) {
      throw new Error('证据ID不能为空');
    }
    const where = { id: String(id), tenantId };
    if (employeeId) {
      where.employeeId = String(employeeId);
    }
    const row = await models.evidenceItem.findOne({ where });
    if (!row) {
      throw new Error('证据不存在');
    }
    await row.destroy();
    return { id: String(id) };
  };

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

  const enrichReadinessIssue = (row, { employee, position, task } = {}) => {
    const plain = row?.toJSON ? row.toJSON() : row || {};
    return {
      id: plain.id,
      employeeId: plain.employeeId,
      employeeName: employee?.name || employee?.nameEn || '',
      employeePhone: employee?.phone || '',
      employeeEmail: employee?.email || '',
      positionId: plain.positionId || position?.id || null,
      positionName: position?.name || '',
      taskId: plain.taskId || task?.id || null,
      taskTitle: plain.taskTitle || task?.title || '',
      activityGroup: plain.activityGroup || task?.activityGroup || '',
      current: plain.current,
      required: plain.required,
      readinessStatus: plain.readinessStatus || null,
      confidence: plain.confidence || null,
      reason: plain.reason,
      comment: plain.comment || '',
      status: plain.status || 'open',
      reportedBy: plain.reportedBy || null,
      resolvedAt: plain.resolvedAt || null,
      resolvedBy: plain.resolvedBy || null,
      resolveNote: plain.resolveNote || '',
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt
    };
  };

  /** 未来任务就绪「It doesn't look right」纠错反馈 */
  const reportReadinessIssue = async (authenticatePayload, { employeeId, positionId, taskId, taskTitle, activityGroup, current, required, readinessStatus, confidence, reason, comment } = {}) => {
    const { tenantId, id: tenantUserId } = authenticatePayload;
    if (!employeeId) {
      throw new Error('员工ID不能为空');
    }
    if (String(employeeId).startsWith('draft-')) {
      throw new Error('草稿员工无法提交纠错反馈');
    }
    if (!REPORT_REASONS.includes(reason)) {
      throw new Error('请选择问题类型');
    }
    const employee = await models.employee.findByPk(employeeId);
    if (!employee || employee.tenantId !== tenantId) {
      throw new Error('未找到员工');
    }
    const numericTaskId = taskId != null && /^\d+$/.test(String(taskId).trim()) ? String(taskId).trim() : null;
    let resolvedPositionId = positionId != null && String(positionId).trim() !== '' ? String(positionId) : null;
    let task = null;
    if (numericTaskId && models.positionTask) {
      task = await models.positionTask.findByPk(numericTaskId);
      if (task && String(task.tenantId) === String(tenantId)) {
        if (!resolvedPositionId) {
          resolvedPositionId = String(task.positionId);
        }
      } else {
        task = null;
      }
    }
    if (resolvedPositionId && models.position) {
      const position = await models.position.findByPk(resolvedPositionId);
      if (!position || String(position.tenantId) !== String(tenantId)) {
        resolvedPositionId = null;
      }
    }
    const note = typeof comment === 'string' ? comment.trim().slice(0, 1000) : '';
    if (!models.readinessIssue) {
      throw new Error('纠错反馈模型未就绪');
    }
    const clampLevel = value => {
      const num = Number(value);
      if (!Number.isFinite(num)) {
        return null;
      }
      return Math.min(5, Math.max(0, Math.round(num)));
    };
    const row = await models.readinessIssue.create({
      tenantId,
      employeeId: String(employeeId),
      positionId: resolvedPositionId,
      taskId: task ? String(task.id) : numericTaskId,
      taskTitle: (typeof taskTitle === 'string' && taskTitle.trim()) || task?.title || '',
      activityGroup: (typeof activityGroup === 'string' && activityGroup.trim()) || task?.activityGroup || '',
      current: clampLevel(current),
      required: clampLevel(required),
      readinessStatus: typeof readinessStatus === 'string' ? readinessStatus.slice(0, 16) : null,
      confidence: typeof confidence === 'string' ? confidence.slice(0, 16) : null,
      reason,
      comment: note,
      reportedBy: tenantUserId || null,
      status: 'open'
    });
    const position = resolvedPositionId && models.position ? await models.position.findByPk(resolvedPositionId) : null;
    return enrichReadinessIssue(row, {
      employee: employee.get({ plain: true }),
      position: position ? position.get({ plain: true }) : null,
      task: task ? task.get({ plain: true }) : task
    });
  };

  const listReadinessIssues = async (authenticatePayload, { filter = {}, perPage = 20, currentPage = 1 } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!tenantId) {
      throw new Error('未登录租户用户');
    }
    if (!models.readinessIssue) {
      return { pageData: [], totalCount: 0 };
    }
    const { Op } = fastify.sequelize.Sequelize;
    const whereQuery = { tenantId };
    if (filter.status && ISSUE_STATUSES.includes(filter.status)) {
      whereQuery.status = filter.status;
    }
    if (filter.reason && REPORT_REASONS.includes(filter.reason)) {
      whereQuery.reason = filter.reason;
    }
    if (filter.employeeId) {
      whereQuery.employeeId = String(filter.employeeId);
    }
    if (filter.positionId) {
      whereQuery.positionId = String(filter.positionId);
    }
    if (filter.keyword) {
      const keyword = `%${String(filter.keyword).trim()}%`;
      const matchedEmployees = await models.employee.findAll({
        where: {
          tenantId,
          [Op.or]: [{ name: { [Op.like]: keyword } }, { email: { [Op.like]: keyword } }, { phone: { [Op.like]: keyword } }]
        },
        attributes: ['id']
      });
      const matchedIds = matchedEmployees.map(item => String(item.id));
      const titleOr = [{ taskTitle: { [Op.like]: keyword } }, { comment: { [Op.like]: keyword } }];
      if (matchedIds.length) {
        whereQuery[Op.or] = [{ employeeId: { [Op.in]: matchedIds } }, ...titleOr];
      } else {
        whereQuery[Op.or] = titleOr;
      }
    }

    const pageSize = Math.min(Math.max(Number(perPage) || 20, 1), 100);
    const page = Math.max(Number(currentPage) || 1, 1);
    const { count, rows } = await models.readinessIssue.findAndCountAll({
      where: whereQuery,
      offset: pageSize * (page - 1),
      limit: pageSize,
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC']
      ]
    });

    const employeeIds = [
      ...new Set(
        rows
          .map(row => row.employeeId)
          .filter(Boolean)
          .map(String)
      )
    ];
    const positionIds = [
      ...new Set(
        rows
          .map(row => row.positionId)
          .filter(Boolean)
          .map(String)
      )
    ];
    const taskIds = [
      ...new Set(
        rows
          .map(row => row.taskId)
          .filter(Boolean)
          .map(String)
      )
    ];

    const [employees, positions, tasks] = await Promise.all([
      employeeIds.length
        ? models.employee.findAll({
            where: { tenantId, id: { [Op.in]: employeeIds } },
            attributes: ['id', 'name', 'nameEn', 'phone', 'email']
          })
        : [],
      positionIds.length && models.position
        ? models.position.findAll({
            where: { tenantId, id: { [Op.in]: positionIds } },
            attributes: ['id', 'name']
          })
        : [],
      taskIds.length && models.positionTask
        ? models.positionTask.findAll({
            where: { tenantId, id: { [Op.in]: taskIds } },
            attributes: ['id', 'title', 'activityGroup', 'positionId']
          })
        : []
    ]);
    const employeeMap = new Map(employees.map(item => [String(item.id), item.get({ plain: true })]));
    const positionMap = new Map(positions.map(item => [String(item.id), item.get({ plain: true })]));
    const taskMap = new Map(tasks.map(item => [String(item.id), item.get({ plain: true })]));

    return {
      pageData: rows.map(row =>
        enrichReadinessIssue(row, {
          employee: employeeMap.get(String(row.employeeId)),
          position: row.positionId ? positionMap.get(String(row.positionId)) : null,
          task: row.taskId ? taskMap.get(String(row.taskId)) : null
        })
      ),
      totalCount: count
    };
  };

  const getReadinessIssueDetail = async (authenticatePayload, { id } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!id) {
      throw new Error('ID不能为空');
    }
    const row = await models.readinessIssue.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new Error('反馈不存在');
    }
    const [employee, position, task] = await Promise.all([
      models.employee.findByPk(row.employeeId),
      row.positionId && models.position ? models.position.findByPk(row.positionId) : null,
      row.taskId && models.positionTask ? models.positionTask.findByPk(row.taskId) : null
    ]);
    return enrichReadinessIssue(row, {
      employee: employee ? employee.get({ plain: true }) : null,
      position: position ? position.get({ plain: true }) : null,
      task: task ? task.get({ plain: true }) : null
    });
  };

  const resolveReadinessIssue = async (authenticatePayload, { id, status = 'resolved', resolveNote } = {}) => {
    const { tenantId, id: tenantUserId } = authenticatePayload;
    if (!id) {
      throw new Error('ID不能为空');
    }
    if (!['resolved', 'closed', 'open'].includes(status)) {
      throw new Error('状态不正确');
    }
    const row = await models.readinessIssue.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new Error('反馈不存在');
    }
    const payload = {
      status,
      resolveNote: typeof resolveNote === 'string' ? resolveNote.trim().slice(0, 2000) : row.resolveNote || ''
    };
    if (status === 'open') {
      payload.resolvedAt = null;
      payload.resolvedBy = null;
    } else {
      payload.resolvedAt = new Date();
      payload.resolvedBy = tenantUserId || null;
    }
    await row.update(payload);
    return getReadinessIssueDetail(authenticatePayload, { id: row.id });
  };

  Object.assign(services, {
    workforce: {
      workforceSummary,
      workforcePeopleSummary,
      workforceAiMix,
      markInterviewsInProgress,
      markAnalysisCompleted,
      listTasks,
      replaceTasks,
      replaceTasksFromAnalysis,
      tasksFromSkills,
      outlookFromVerdict,
      listStrategies,
      priorityActions,
      getTaskReadiness,
      replaceTaskReadiness,
      importSkillReadiness,
      listEvidence,
      replaceTaskEvidence,
      saveEvidence,
      removeEvidence,
      computeProfileCompletion,
      recomputeProfileCompletion,
      seedEvidenceFromEmployee,
      reportReadinessIssue,
      listReadinessIssues,
      getReadinessIssueDetail,
      resolveReadinessIssue
    }
  });
});
