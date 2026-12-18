const fp = require('fastify-plugin');
const {
  ROLE_STAGES,
  PERSON_STAGES,
  QUESTIONNAIRE_KINDS,
  assessCompletion,
  materialsFromProfileData,
  getDef,
  stageIndex,
  rollbackPlan,
  questionnaireOf,
  expectedInterviewCountOf,
  answersCollectionReady,
  answersCollectionBlockers,
  answersBlockersMessage,
  inviteDeleteBlock,
  runProgress,
  runTodos,
  isDraft423Error,
  languageForKind,
  resolveRunLanguages
} = require('../utils/readiness-stages');
const { summarizeStageOutput } = require('../utils/readiness-summary');
const { normalizeDeadline, digitalsOf, buildQuestionnaireSchema, countSchemaFields, isFormCreatorSchema } = require('../utils/readiness-publish');
const { buildPersonAnalysis, buildRolePreview, buildPositionOutlook } = require('../utils/readiness-report-map');
const {
  buildPrimaryRequest,
  buildFollowupParams,
  stageOutputFromResult,
  summarizeEdges,
  chunk: chunkTargets,
  canonicalizePair,
  flipTaskPairs
} = require('../utils/role-similarity');

const TASK_TYPE = 'Readiness';

const pickContact = value => {
  if (value == null || value === '') {
    return '';
  }
  if (typeof value === 'object') {
    const number = value.number ?? value.phone ?? value.value;
    return number != null ? String(number).trim() : '';
  }
  return String(value).trim();
};

/** 多人确认邮件：先确认或先驳回者锁定；其他人再提交时统一提示 */
const DATA_EXPIRED_MESSAGE = '数据已过期';
const ALREADY_CONFIRMED_MESSAGE = DATA_EXPIRED_MESSAGE;

const errorText = error => String(error?.message || error?.msg || (typeof error === 'string' ? error : JSON.stringify(error)) || '未知错误');

/** 任务日志里是否出现过 code/HTTP 423（同步受理或异步回调；兼容 options.logs / logs） */
const has423InTaskLogs = task => {
  const logs = [...(Array.isArray(task?.options?.logs) ? task.options.logs : []), ...(Array.isArray(task?.logs) ? task.logs : [])];
  return logs.some(item => {
    const data = item?.data;
    return data && typeof data === 'object' && (Number(data.code) === 423 || Number(data.status) === 423);
  });
};

/** /role/draft 返回 423：岗位输入信息有误（同步抛错、回调 message、任务日志均可识别） */
const isDraftInputError = (error, text, task) => Number(error?.code) === 423 || Number(error) === 423 || /\bcode\s*423\b/i.test(text) || /\bHTTP\s*423\b/i.test(text) || has423InTaskLogs(task);

module.exports = fp(async (fastify, options) => {
  const { models, services } = fastify[options.name];
  const { Op } = fastify.sequelize.Sequelize;
  const threshold = () => Number(fastify.config.READINESS_COMPLETION_THRESHOLD) || 80;
  const idOrNull = value => (value == null || value === '' ? null : String(value));

  const findRun = async ({ tenantId, id }) => {
    const run = await models.readinessRun.findOne({ where: { id: String(id), tenantId } });
    if (!run) {
      throw new Error('流程不存在');
    }
    return run;
  };

  const findPerson = async ({ run, personId }) => {
    const person = await models.readinessRunPerson.findOne({ where: { id: String(personId), runId: String(run.id), tenantId: run.tenantId } });
    if (!person) {
      throw new Error('参与人不存在');
    }
    return person;
  };

  const loadPersons = run => models.readinessRunPerson.findAll({ where: { runId: String(run.id), tenantId: run.tenantId }, order: [['id', 'ASC']] });

  /** 岗位任务行（无 positionTask 模型时返回空） */
  const loadPositionTasks = async (tenantId, positionId) => {
    if (!models.positionTask || !positionId) {
      return [];
    }
    return models.positionTask.findAll({
      where: { tenantId, positionId: String(positionId) },
      order: [
        ['sortOrder', 'ASC'],
        ['id', 'ASC']
      ]
    });
  };

  /** 同租户已发布且带任务的岗位（可排除当前岗） */
  const loadPublishedRolesWithTasks = async (tenantId, excludePositionId) => {
    if (!models.position || !models.positionTask) {
      return [];
    }
    const where = { tenantId, status: 'published' };
    if (excludePositionId) {
      where.id = { [Op.ne]: String(excludePositionId) };
    }
    const positions = await models.position.findAll({ where, order: [['id', 'ASC']] });
    const roles = [];
    for (const pos of positions) {
      const tasks = await loadPositionTasks(tenantId, pos.id);
      if (!tasks.length) {
        continue;
      }
      roles.push({ roleId: String(pos.id), roleName: pos.name || '', tasks });
    }
    return roles;
  };

  /**
   * 取消该租户正在执行的相似度任务（主任务 / 余批 / 就绪度 role_similarity）。
   * 仅在「新开一轮」前调用；同轮余批 kick 时不要调用。
   */
  const cancelTenantSimilarityTasks = async tenantId => {
    if (!tenantId || !fastify.task?.models?.task?.findAll || !fastify.task?.services?.cancel) {
      return 0;
    }
    const tid = String(tenantId);
    const rows = await fastify.task.models.task.findAll({
      where: {
        type: TASK_TYPE,
        status: { [Op.in]: ['pending', 'running'] }
      }
    });
    let cancelled = 0;
    for (const task of rows) {
      const input = task.input && typeof task.input === 'object' ? task.input : {};
      if (String(input.tenantId || '') !== tid) {
        continue;
      }
      const isSimilarity =
        task.targetType === 'position-similarity' || input.similarityFollowup === true || input.stage === 'role_similarity';
      if (!isSimilarity) {
        continue;
      }
      try {
        await fastify.task.services.cancel({ id: task.id });
        cancelled += 1;
      } catch (e) {
        fastify.log.warn(`cancel tenant similarity task ${task.id} failed: ${e.message}`);
      }
    }
    return cancelled;
  };

  /** 无向边 upsert：同一对岗位只存一行（positionIdLow < positionIdHigh） */
  const upsertSimilarityEdges = async ({ tenantId, sourcePositionId, edges, targetNames = {} }) => {
    if (!models.positionSimilarityEdge || !sourcePositionId) {
      return [];
    }
    const now = new Date();
    const saved = [];
    const seen = new Set();
    for (const edge of edges || []) {
      const targetPositionId = edge.targetRoleId || edge.target_role_id;
      if (!targetPositionId || String(targetPositionId) === String(sourcePositionId)) {
        continue;
      }
      const { positionIdLow, positionIdHigh, flipped } = canonicalizePair(sourcePositionId, targetPositionId);
      const pairKey = `${positionIdLow}:${positionIdHigh}`;
      if (seen.has(pairKey)) {
        continue;
      }
      seen.add(pairKey);
      let taskPairs = edge.taskPairs || edge.task_pairs || [];
      if (flipped) {
        taskPairs = flipTaskPairs(taskPairs);
      }
      const payload = {
        tenantId,
        positionIdLow,
        positionIdHigh,
        overlapRate: edge.overlapRate != null ? edge.overlapRate : edge.overlap_rate != null ? Math.round(Number(edge.overlap_rate)) : null,
        orgMoveAction: edge.orgMoveAction || edge.org_move_action || null,
        suggestedOrgMove: edge.suggestedOrgMove || edge.suggested_org_move || {},
        taskPairs,
        facets: edge.facets || {},
        computedAt: now
      };
      const existing = await models.positionSimilarityEdge.findOne({
        where: {
          tenantId,
          positionIdLow,
          positionIdHigh
        }
      });
      if (existing) {
        await existing.update(payload);
        saved.push(existing);
      } else {
        saved.push(await models.positionSimilarityEdge.create(payload));
      }
      const peerId = String(targetPositionId);
      if (!targetNames[peerId] && edge.targetRoleName) {
        targetNames[peerId] = edge.targetRoleName;
      }
    }
    return saved;
  };

  const kickSimilarityFollowup = async ({ tenantId, params, label }) => {
    if (!params) {
      return;
    }
    const task = await fastify.task.services.create({
      type: TASK_TYPE,
      targetId: `${params.source.role_id}->${(params.targets || []).map(item => item.role_id).join(',')}`,
      targetType: 'position-similarity',
      runnerType: 'system',
      input: {
        name: label || `Role similarity followup：${params.source.role_name || params.source.role_id}`,
        path: '/role/similarity',
        params,
        tenantId: String(tenantId),
        similarityFollowup: true
      }
    });
    kick(task);
  };

  /** 主阶段成功后：落库无向边 + 余批异步跟进（不再反向） */
  const persistAndEnqueueSimilarity = async ({ tenantId, result, followupMeta }) => {
    const summary = summarizeEdges(result);
    await upsertSimilarityEdges({ tenantId, sourcePositionId: summary.sourceRoleId, edges: summary.edges });
    const meta = followupMeta && typeof followupMeta === 'object' ? followupMeta : {};
    const current = meta.currentRole;
    const remainingTargets = Array.isArray(meta.remainingTargets) ? meta.remainingTargets : [];
    if (current?.tasks?.length && remainingTargets.length) {
      for (const batch of chunkTargets(remainingTargets)) {
        await kickSimilarityFollowup({
          tenantId,
          params: buildFollowupParams({ language: meta.language || result?.language, source: current, targets: batch }),
          label: `Role similarity batch：${current.roleName || current.roleId}`
        });
      }
    }
  };

  /** Sequelize 行 → 可 JSON 序列化的任务快照（写入 task.input / stageData） */
  const plainTasks = rows =>
    (Array.isArray(rows) ? rows : []).map(row => {
      const plain = row && typeof row.toJSON === 'function' ? row.toJSON() : row;
      return {
        id: plain?.id,
        title: plain?.title,
        importanceNow: plain?.importanceNow,
        activityGroup: plain?.activityGroup
      };
    });

  /**
   * 组装岗位相似度请求。对比目标只含同租户已发布且带任务的其它岗位。
   * 当前岗自身不必已发布（注入后仍是草稿，点发布时再算）。
   */
  const assemblePositionSimilarity = async ({ tenantId, positionId, roleName, language } = {}) => {
    const lang = language || 'zh-CN';
    const id = positionId ? String(positionId) : '';
    if (!id) {
      return {
        skip: true,
        output: { language: lang, source_role_id: null, edges: [], skipped: true, skipReason: 'no_position' }
      };
    }
    const position = await models.position.findByPk(id);
    const sourceTasks = plainTasks(await loadPositionTasks(tenantId, id));
    const others = (await loadPublishedRolesWithTasks(tenantId, id)).map(item => ({
      roleId: item.roleId,
      roleName: item.roleName,
      tasks: plainTasks(item.tasks)
    }));
    const currentRole = {
      roleId: id,
      roleName: position?.name || roleName || '',
      tasks: sourceTasks
    };
    const built = buildPrimaryRequest({
      language: lang,
      source: currentRole,
      targets: others
    });
    if (built.skip) {
      return built;
    }
    const targetNames = {};
    for (const item of built.params.targets) {
      targetNames[item.role_id] = item.role_name;
    }
    return {
      skip: false,
      params: built.params,
      followupMeta: {
        language: lang,
        currentRole,
        remainingTargets: built.remainingTargets,
        targetNames
      }
    };
  };

  const assembleRoleSimilarity = async run =>
    assemblePositionSimilarity({
      tenantId: run.tenantId,
      positionId: run.positionId,
      roleName: run.roleName,
      language: resolveRunLanguages(run).report || run.language || 'zh-CN'
    });

  /**
   * 不依赖就绪度流程：创建 /role/similarity 任务并异步执行。
   * 新开一轮前取消该租户旧 similarity 任务；回调落库无向边后继续余批。
   */
  const enqueuePositionSimilarity = async ({ tenantId, positionId, language } = {}) => {
    const assembled = await assemblePositionSimilarity({ tenantId, positionId, language });
    if (assembled.skip) {
      return { skipped: true, skipReason: assembled.output?.skipReason || 'skipped' };
    }
    await cancelTenantSimilarityTasks(tenantId);
    const task = await fastify.task.services.create({
      type: TASK_TYPE,
      targetId: String(positionId),
      targetType: 'position-similarity',
      runnerType: 'system',
      input: {
        name: `Role similarity：${assembled.followupMeta.currentRole.roleName || positionId}`,
        path: '/role/similarity',
        params: assembled.params,
        tenantId: String(tenantId),
        similarityFollowup: true,
        followupMeta: assembled.followupMeta
      }
    });
    kick(task);
    return { skipped: false, taskId: String(task.id) };
  };

  /**
   * 写回前：为参与人补齐 / 校正 employeeId。
   * - 优先：同岗位采集邀请上的 employeeId（与邮箱匹配）
   * - 其次：按邮箱命中的员工档案
   * - 仍无则：ensureEmployeeForInvite 找/建
   * 已有错误 employeeId（姓名邮箱对不上档案）时也会校正，避免把报告写到别人身上。
   */
  const ensureEmployeesForRunPersons = async run => {
    if (!run?.positionId || !services.talentCollectInvite?.ensureEmployeeForInvite) {
      return;
    }
    const position = await models.position.findByPk(run.positionId);
    if (!position || String(position.tenantId) !== String(run.tenantId)) {
      return;
    }
    const persons = await loadPersons(run);
    for (const person of persons) {
      const email = String(person.email || '').trim();
      const name = String(person.name || '').trim() || email;
      if (!email && !name) {
        continue;
      }
      try {
        let preferredId = null;
        if (email && models.talentCollectInvite) {
          const invite = await models.talentCollectInvite.findOne({
            where: {
              tenantId: run.tenantId,
              positionId: String(position.id),
              email,
              inviteType: 'employee',
              employeeId: { [Op.ne]: null }
            },
            order: [
              ['updatedAt', 'DESC'],
              ['id', 'DESC']
            ]
          });
          if (invite?.employeeId) {
            preferredId = String(invite.employeeId);
          }
        }
        if (!preferredId && email) {
          const byEmail = await models.employee.findOne({
            where: { tenantId: run.tenantId, email },
            attributes: ['id']
          });
          if (byEmail?.id) {
            preferredId = String(byEmail.id);
          }
        }
        if (!preferredId) {
          const employee = await services.talentCollectInvite.ensureEmployeeForInvite(
            { tenantId: run.tenantId },
            { position, name, email: email || undefined, phone: '' }
          );
          preferredId = String(employee.id);
        }
        if (String(person.employeeId || '') !== preferredId) {
          await person.update({ employeeId: preferredId });
          fastify.log.info(`readiness person ${person.id} employeeId ${person.employeeId || 'null'} → ${preferredId}`);
        }
        if (email) {
          await models.talentCollectInvite.update(
            { employeeId: preferredId },
            {
              where: {
                tenantId: run.tenantId,
                positionId: String(position.id),
                email,
                employeeId: null
              }
            }
          );
        }
      } catch (e) {
        fastify.log.warn(`readiness ensure employee for person ${person.id}: ${e.message || e}`);
      }
    }
  };

  /** 当前成功版本的 output 映射，用于组装下一步请求 */
  const loadContext = async run => {
    const [persons, rows] = await Promise.all([loadPersons(run), models.readinessStageData.findAll({ where: { runId: String(run.id), isCurrent: true, status: 'succeeded' } })]);
    const map = new Map();
    rows.forEach(row => map.set(`${row.stage}|${row.personId ?? ''}`, row.output));
    const get = (stage, personId) => {
      const value = map.get(`${stage}|${personId == null ? '' : personId}`);
      return value === undefined ? null : value;
    };
    return { persons, get };
  };

  /** 使某 run+person+stage 的当前版本失效；运行中的任务一并取消 */
  const supersede = async ({ runId, personId, stages, allPersons = false, transaction }) => {
    const where = { runId: String(runId), stage: { [Op.in]: stages }, isCurrent: true };
    if (!allPersons) {
      where.personId = idOrNull(personId);
    }
    const rows = await models.readinessStageData.findAll({ where, transaction });
    for (const row of rows) {
      if (row.status === 'running' && row.taskId) {
        try {
          await fastify.task.services.cancel({ id: row.taskId });
        } catch (e) {
          fastify.log.warn(`readiness cancel task ${row.taskId} failed: ${e.message}`);
        }
      }
      await row.update({ isCurrent: false, status: row.status === 'running' ? 'superseded' : row.status }, { transaction });
    }
  };

  const createStageData = async ({ run, personId, stage, source, input, output, status, taskId, error, operatorId, origin, transaction }) => {
    const last = await models.readinessStageData.max('version', { where: { runId: String(run.id), stage, personId: idOrNull(personId) }, transaction });
    return models.readinessStageData.create(
      {
        tenantId: run.tenantId,
        runId: String(run.id),
        personId: idOrNull(personId),
        stage,
        version: (Number(last) || 0) + 1,
        isCurrent: true,
        status,
        source,
        input: input || {},
        output: output === undefined ? null : output,
        taskId,
        error,
        operatorId: idOrNull(operatorId),
        origin: origin || null
      },
      { transaction }
    );
  };

  const createManualData = async ({ run, personId, stage, output, operatorId, transaction }) => {
    await supersede({ runId: run.id, personId, stages: [stage], transaction });
    return createStageData({ run, personId, stage, source: 'manual', output, status: 'succeeded', operatorId, transaction });
  };

  /** 同问卷版本下，确认阶段是否已被驳回锁定（旧版本驳回不锁新版本） */
  const sameVersionRejectLock = async ({ run, confirmStage, personId, version, transaction }) => {
    const row = await models.readinessStageData.findOne({
      where: { runId: String(run.id), stage: confirmStage, personId: idOrNull(personId), isCurrent: true, status: 'succeeded' },
      transaction,
      lock: transaction ? fastify.sequelize.Sequelize.Transaction.LOCK.UPDATE : undefined
    });
    if (!row?.output?.rejected) {
      return null;
    }
    if (version != null && row.output?.questionnaireVersion != null && Number(row.output.questionnaireVersion) !== Number(version)) {
      return null;
    }
    return row;
  };

  /**
   * 重发确认邮件前解除同版本驳回锁：历史驳回记录保留（isCurrent=false），新链接可再确认/驳回。
   * 不推进阶段，仅清空当前 rejected 标记。
   */
  const clearSameVersionConfirmReject = async ({ run, confirmStage, personId, version, transaction }) => {
    const lock = await sameVersionRejectLock({ run, confirmStage, personId, version, transaction });
    if (!lock) {
      return false;
    }
    await supersede({ runId: run.id, personId, stages: [confirmStage], transaction });
    return true;
  };

  /** 驳回之后是否又发过同目标、同问卷版本的确认邮件 */
  const hasConfirmMailAfterReject = async ({ tenantId, runId, kind, personId, questionnaireVersion, rejectedAt }) => {
    const rejectedMs = rejectedAt ? new Date(rejectedAt).getTime() : 0;
    if (!rejectedMs) {
      return false;
    }
    const batches = await models.readinessSendBatch.findAll({
      where: { tenantId, kind: { [Op.like]: 'confirm:%' } },
      order: [['id', 'ASC']]
    });
    const runKey = String(runId);
    const personKey = personId ? String(personId) : '';
    return batches.some(batch => {
      if (!(batch.runIds || []).map(String).includes(runKey)) {
        return false;
      }
      if (new Date(batch.createdAt).getTime() <= rejectedMs) {
        return false;
      }
      const targets = Array.isArray(batch.result?.targets) ? batch.result.targets : [];
      if (targets.length) {
        return targets.some(
          target =>
            String(target.runId) === runKey &&
            target.kind === kind &&
            String(target.personId || '') === personKey &&
            (questionnaireVersion == null ||
              target.questionnaireVersion == null ||
              Number(target.questionnaireVersion) === Number(questionnaireVersion))
        );
      }
      const legacyKind = String(batch.kind || '').replace('confirm:', '');
      return legacyKind === kind || legacyKind === 'batch';
    });
  };

  /**
   * 若同版本驳回后已有新的确认邮件，解除驳回锁（兼容「重发时未清锁」的历史数据）。
   * 打开新链接 / 再确认时都会走到这里。
   */
  const unlockConfirmRejectIfResent = async ({ run, kind, confirmStage, personId, version, transaction }) => {
    const lock = await sameVersionRejectLock({ run, confirmStage, personId, version, transaction });
    if (!lock) {
      return false;
    }
    const resent = await hasConfirmMailAfterReject({
      tenantId: run.tenantId,
      runId: run.id,
      kind,
      personId,
      questionnaireVersion: version ?? lock.output?.questionnaireVersion,
      rejectedAt: lock.output?.rejectedAt
    });
    if (!resent) {
      return false;
    }
    await supersede({ runId: run.id, personId, stages: [confirmStage], transaction });
    return true;
  };

  /** 派生状态：有失败 → failed；有运行中 → running；Role 到 done → done；否则等人操作 → blocked */
  const refreshStatus = async runInput => {
    const run = await models.readinessRun.findByPk(runInput.id);
    // 已取消（含 draft 423 按取消收尾）不再被阶段状态改写
    if (!run || run.status === 'canceled') {
      return;
    }
    const [rows, persons] = await Promise.all([
      models.readinessStageData.findAll({ where: { runId: String(run.id), isCurrent: true, status: { [Op.in]: ['running', 'failed'] } }, attributes: ['status', 'personId', 'stage'] }),
      loadPersons(run)
    ]);
    const runStatus = rows.some(row => row.status === 'failed') ? 'failed' : rows.some(row => row.status === 'running') ? 'running' : run.stage === 'done' ? 'done' : 'blocked';
    await run.update({ status: runStatus });
    for (const person of persons) {
      // 只看参与人自己的阶段；个人报告（person_reports）是 Role 阶段按人展开执行，它失败不代表这个人的流程失败
      const own = rows.filter(row => row.personId && String(row.personId) === String(person.id) && PERSON_STAGES.includes(row.stage));
      const status = own.some(row => row.status === 'failed') ? 'failed' : own.some(row => row.status === 'running') ? 'running' : person.stage === 'done' ? 'done' : person.stage === 'pending' ? 'pending' : 'blocked';
      if (status !== person.status) {
        await person.update({ status });
      }
    }
    return run;
  };

  const kick = task => {
    fastify.task.services
      .claimTask(task)
      .then(claimed => (claimed ? fastify.task.services.processSystemTask(claimed, { claimed: true }) : null))
      .catch(e => fastify.log.error(`readiness task ${task.id} run failed: ${e.message}`));
  };

  /** 创建一次 Readiness 任务并记录阶段数据（running）；组装请求失败则直接记录 failed 版本 */
  const startTask = async ({ run, person, stage, def }) => {
    const personId = person ? String(person.id) : null;
    // 写回岗位前补齐手填邮箱参与人的员工档案，避免「人员」Tab 空结果
    if (stage === 'role_apply') {
      await ensureEmployeesForRunPersons(run);
    }
    // 岗位相似度：查库组包；无对比目标则跳过上游，直接成功并推进
    if (stage === 'role_similarity' && !person) {
      let assembled;
      try {
        assembled = await assembleRoleSimilarity(run);
      } catch (e) {
        await supersede({ runId: run.id, personId, stages: [stage] });
        await createStageData({ run, personId, stage, source: 'api', input: { path: def.path }, status: 'failed', error: errorText(e) });
        await refreshStatus(run);
        return;
      }
      if (assembled.skip) {
        await supersede({ runId: run.id, personId, stages: [stage] });
        const data = await createStageData({
          run,
          personId,
          stage,
          source: 'api',
          input: { path: def.path, params: null, skipped: true },
          output: assembled.output,
          status: 'succeeded'
        });
        await advanceAfterSuccess(data, assembled.output);
        return;
      }
      await cancelTenantSimilarityTasks(run.tenantId);
      await supersede({ runId: run.id, personId, stages: [stage] });
      const data = await createStageData({
        run,
        personId,
        stage,
        source: 'api',
        input: { path: def.path, params: assembled.params, followupMeta: assembled.followupMeta },
        status: 'running'
      });
      const task = await fastify.task.services.create({
        type: TASK_TYPE,
        targetId: String(data.id),
        targetType: 'readiness-stage',
        runnerType: 'system',
        input: {
          name: `Readiness ${stage}：${run.roleName}`,
          path: def.path,
          params: assembled.params,
          tenantId: String(run.tenantId),
          runId: String(run.id),
          stageDataId: String(data.id),
          personId,
          stage,
          followupMeta: assembled.followupMeta
        }
      });
      await data.update({ taskId: String(task.id) });
      kick(task);
      return;
    }
    const ctx = await loadContext(run);
    let params;
    try {
      params = def.buildParams({ run, person, persons: ctx.persons, get: ctx.get });
    } catch (e) {
      await supersede({ runId: run.id, personId, stages: [stage] });
      await createStageData({ run, personId, stage, source: 'api', input: { path: def.path }, status: 'failed', error: errorText(e) });
      return;
    }
    await supersede({ runId: run.id, personId, stages: [stage] });
    const data = await createStageData({ run, personId, stage, source: 'api', input: { path: def.path, params }, status: 'running' });
    const task = await fastify.task.services.create({
      type: def.taskType || TASK_TYPE,
      targetId: String(data.id),
      targetType: 'readiness-stage',
      runnerType: 'system',
      input: {
        name: `Readiness ${stage}：${run.roleName}${person ? ` / ${person.name}` : ''}`,
        path: def.path,
        params,
        tenantId: String(run.tenantId),
        runId: String(run.id),
        stageDataId: String(data.id),
        personId,
        stage
      }
    });
    await data.update({ taskId: String(task.id) });
    kick(task);
  };

  const enterPerson = async (runInput, personInput, stage) => {
    const run = await models.readinessRun.findByPk(runInput.id);
    const person = await models.readinessRunPerson.findByPk(personInput.id);
    const def = getDef('person', stage);
    await person.update({ stage });
    if (def.mode === 'auto') {
      await startTask({ run, person, stage, def });
    }
    await refreshStatus(run);
  };

  const enterRole = async (runInput, stage) => {
    const run = await models.readinessRun.findByPk(runInput.id);
    const def = getDef('role', stage);
    await run.update({ stage });
    if (def.mode === 'auto') {
      if (def.fanOut) {
        const targets = (await loadPersons(run)).filter(person => person.stage === 'done');
        if (!targets.length) {
          await enterRole(run, def.next({ run }));
          return;
        }
        for (const person of targets) {
          await startTask({ run, person, stage, def });
        }
      } else {
        await startTask({ run, stage, def });
      }
    }
    await refreshStatus(run);
  };

  // ---------- Readiness 任务回调 ----------

  const onTaskSuccess = async ({ task, result }) => {
    // 余批 / 反向相似度：只落库，不推进流程阶段
    if (task.input?.similarityFollowup) {
      try {
        const raw = result?.result && typeof result.result === 'object' ? result.result : result;
        await persistAndEnqueueSimilarity({
          tenantId: task.input.tenantId,
          result: raw == null ? {} : raw,
          followupMeta: task.input.followupMeta || null
        });
      } catch (e) {
        fastify.log.error(`role similarity followup ${task.id} persist failed: ${e.message}`);
      }
      return;
    }
    const data = task.input?.stageDataId ? await models.readinessStageData.findByPk(task.input.stageDataId) : null;
    if (!data || !data.isCurrent || data.status !== 'running') {
      fastify.log.info(`readiness task ${task.id} 的阶段数据已失效，忽略回调`);
      return;
    }
    let output = result == null ? {} : result;
    if (data.stage === 'role_similarity' && !data.personId) {
      const payload = output.result && typeof output.result === 'object' && !Array.isArray(output.result) ? output.result : output;
      const followupMeta = task.input?.followupMeta || data.input?.followupMeta || null;
      const targetNames = followupMeta?.targetNames || {};
      try {
        await persistAndEnqueueSimilarity({ tenantId: data.tenantId, result: payload, followupMeta });
      } catch (e) {
        fastify.log.error(`role similarity ${task.id} persist failed: ${e.message}`);
      }
      output = stageOutputFromResult(payload, {
        targetNames,
        sourceRoleName: followupMeta?.currentRole?.roleName || followupMeta?.currentRole?.role_name || null,
        meta: { computedAt: new Date().toISOString() }
      });
    }
    await data.update({ status: 'succeeded', output });
    await advanceAfterSuccess(data, output);
  };

  /** 阶段成功后推进到下一阶段（任务回调与人工指定版本数据共用） */
  const advanceAfterSuccess = async (data, output) => {
    const run = await models.readinessRun.findByPk(data.runId);
    if (!run) {
      return;
    }

    if (data.stage === 'person_reports') {
      const def = getDef('role', 'person_reports');
      if (run.stage !== 'person_reports') {
        return;
      }
      const targets = (await loadPersons(run)).filter(person => person.stage === 'done');
      const done = await models.readinessStageData.count({ where: { runId: String(run.id), stage: 'person_reports', isCurrent: true, status: 'succeeded', personId: { [Op.in]: targets.map(item => String(item.id)) } } });
      if (done >= targets.length) {
        const [moved] = await models.readinessRun.update({ stage: 'role_report' }, { where: { id: run.id, stage: 'person_reports' } });
        if (moved === 1) {
          await enterRole(run, def.next());
          return;
        }
      }
      await refreshStatus(run);
      return;
    }

    if (data.personId) {
      const person = await models.readinessRunPerson.findByPk(data.personId);
      if (!person || person.stage !== data.stage) {
        return;
      }
      if (['assess', 'assess_update'].includes(data.stage)) {
        const pct = assessCompletion(output);
        if (pct !== null) {
          await person.update({ profileCompletionPct: Math.round(pct) });
        }
      }
      const def = getDef('person', data.stage);
      await enterPerson(run, person, def.next({ output, threshold: threshold() }));
      return;
    }

    if (run.stage !== data.stage) {
      return;
    }
    const def = getDef('role', data.stage);
    await enterRole(run, def.next({ run, output }));
  };

  const onTaskFailed = async ({ task, error }) => {
    const data = task.input?.stageDataId ? await models.readinessStageData.findByPk(task.input.stageDataId) : null;
    if (!data || !data.isCurrent || data.status !== 'running') {
      return;
    }
    const message = errorText(error);
    await data.update({ status: 'failed', error: message });
    const run = await models.readinessRun.findByPk(data.runId);
    if (!run) {
      return;
    }
    // 回调失败时 error 往往只有 message，再读一次任务日志识别 code 423
    let taskForCheck = task;
    if (task?.id && fastify.task?.models?.task) {
      try {
        taskForCheck = (await fastify.task.models.task.findByPk(task.id)) || task;
      } catch (e) {
        taskForCheck = task;
      }
    }
    // draft + 423：与取消类似 — 流程 canceled（列表无待办、不可操作），岗位评估为失败
    if (data.stage === 'draft' && !data.personId && isDraftInputError(error, message, taskForCheck)) {
      if (!isDraft423Error(message)) {
        await data.update({ error: `Readiness 返回 code 423：${message}` });
      }
      await run.update({ status: 'canceled' });
      if (run.positionId) {
        await models.position.update({ assessmentStatus: 'error' }, { where: { id: String(run.positionId), tenantId: run.tenantId } });
      }
      return;
    }
    await refreshStatus(run);
  };

  // 任务管理页取消任务：框架通过 cancelHandler 回调，阶段记为失败（可重试 / 退回）
  const onTaskCanceled = ({ task }) => onTaskFailed({ task, error: '任务已在任务管理中取消' });

  // ---------- 创建 / 查询 ----------

  /**
   * 创建时选的租户成员：补全姓名、邮箱与关联员工 ID。
   * 成员不存在、无邮箱的进入 unresolved，由调用方决定是否报错。
   *
   * 注意：tenantUserId → employee 的外键可能脏（用户改名/换邮后员工档案未同步）。
   * 必须以成员邮箱为准：链接员工邮箱不一致时，改按邮箱查档案，避免把报告写到别人身上。
   */
  const resolveCreateMembers = async (tenantId, recipients = []) => {
    const list = Array.isArray(recipients) ? recipients : [];
    const ids = [...new Set(list.filter(item => item?.tenantUserId).map(item => String(item.tenantUserId)))];
    if (!ids.length) {
      return { resolved: list.filter(item => item?.email), unresolved: [] };
    }
    const users = await fastify.tenant.models.user.findAll({ where: { id: { [Op.in]: ids }, tenantId }, attributes: ['id', 'name', 'email'] });
    const employees = await models.employee.findAll({ where: { tenantUserId: { [Op.in]: ids }, tenantId }, attributes: ['id', 'tenantUserId', 'email', 'name', 'nameEn'] });
    const userMap = new Map(users.map(user => [String(user.id), user]));
    const employeeMap = new Map(employees.map(item => [String(item.tenantUserId), item]));
    const emailNorm = value => String(pickContact(value) || value || '').trim().toLowerCase();
    const unresolved = [];
    const resolved = [];
    for (const item of list) {
      if (!item?.tenantUserId) {
        const email = String(item?.email || '').trim();
        if (email) {
          resolved.push({ name: item.name || '', email, employeeId: item.employeeId || null, tenantUserId: null });
        }
        continue;
      }
      const key = String(item.tenantUserId);
      const user = userMap.get(key);
      const linkedEmployee = employeeMap.get(key);
      const memberName = user?.name || linkedEmployee?.name || linkedEmployee?.nameEn || item.name || '';
      const email = String(user?.email || pickContact(linkedEmployee?.email) || '').trim();
      if (!user) {
        unresolved.push({ name: memberName, reason: '成员不存在' });
        continue;
      }
      if (!email) {
        unresolved.push({ name: memberName, reason: '未填写邮箱' });
        continue;
      }
      let employee = linkedEmployee || null;
      const linkedEmail = emailNorm(linkedEmployee?.email);
      const memberEmail = emailNorm(email);
      // 邮箱不一致时，仅当成员邮箱能对上另一名员工才改挂；对不上则保留 tenantUserId 关联
      if (employee && linkedEmail && memberEmail && linkedEmail !== memberEmail) {
        const byEmail = await models.employee.findOne({
          where: { tenantId, email },
          attributes: ['id', 'tenantUserId', 'email', 'name', 'nameEn']
        });
        if (byEmail) {
          fastify.log.warn(
            `readiness resolveCreateMembers: tenantUser ${key} email ${memberEmail} != employee ${employee.id} email ${linkedEmail}, use employee ${byEmail.id}`
          );
          employee = byEmail;
        }
      }
      if (!employee && memberEmail) {
        employee = await models.employee.findOne({
          where: { tenantId, email },
          attributes: ['id', 'tenantUserId', 'email', 'name', 'nameEn']
        });
      }
      resolved.push({
        name: memberName,
        email,
        employeeId: employee ? String(employee.id) : null,
        tenantUserId: key
      });
    }
    return { resolved, unresolved };
  };

  const findOngoingRun = async ({ tenantId, positionId, roleName }) => {
    const where = { tenantId, status: { [Op.notIn]: ['done', 'canceled'] } };
    if (positionId) {
      where.positionId = String(positionId);
    } else if (roleName) {
      where.roleName = String(roleName).trim();
      where.positionId = null;
    } else {
      return null;
    }
    return models.readinessRun.findOne({ where, order: [['createdAt', 'DESC']], attributes: ['id', 'roleName', 'status', 'stage'] });
  };

  /** 取消单个就绪度流程：停任务、作废阶段与邀请，标记 canceled；关联岗位评估状态回到待启动 */
  const cancelRunEntity = async run => {
    if (!run || run.status === 'canceled') {
      return run;
    }
    if (run.status === 'done') {
      throw new Error('已完成的流程不能取消');
    }
    const tenantId = String(run.tenantId);
    const rows = await models.readinessStageData.findAll({
      where: { runId: String(run.id), isCurrent: true }
    });
    for (const row of rows) {
      if (row.status === 'running' && row.taskId) {
        try {
          await fastify.task.services.cancel({ id: row.taskId });
        } catch (e) {
          fastify.log.warn(`readiness cancel task ${row.taskId} failed: ${e.message}`);
        }
      }
      if (row.isCurrent) {
        await row.update({ isCurrent: false, status: row.status === 'running' ? 'superseded' : row.status });
      }
    }
    if (models.readinessInvite) {
      const invites = await models.readinessInvite.findAll({
        where: { runId: String(run.id), tenantId, isCurrent: true },
        attributes: ['id', 'collectInviteId']
      });
      const { services } = fastify[options.name];
      for (const invite of invites) {
        if (!invite.collectInviteId || !services.talentCollectInvite?.cancel) {
          continue;
        }
        try {
          await services.talentCollectInvite.cancel({ tenantId }, { id: String(invite.collectInviteId) });
        } catch (e) {
          fastify.log.warn(`cancel collect invite ${invite.collectInviteId} failed: ${e.message}`);
        }
      }
      await models.readinessInvite.update({ isCurrent: false }, { where: { runId: String(run.id), tenantId, isCurrent: true } });
    }
    await run.update({ status: 'canceled' });
    if (run.positionId) {
      const position = await models.position.findOne({ where: { id: String(run.positionId), tenantId } });
      if (position && ['interviews_in_progress', 'error'].includes(position.assessmentStatus)) {
        await position.update({ assessmentStatus: 'pending' });
      }
    }
    return run;
  };

  /**
   * 租户取消岗位就绪度分析（访谈进行中 / 评估错误）：
   * 取消进行中任务、作废当前阶段与邀请，流程标记 canceled，岗位回到待启动。
   */
  const cancelByPosition = async ({ tenantId }, { positionId }) => {
    if (!positionId) {
      throw new Error('岗位ID不能为空');
    }
    const position = await models.position.findOne({ where: { id: String(positionId), tenantId } });
    if (!position) {
      throw new Error('岗位不存在');
    }
    if (!['interviews_in_progress', 'error'].includes(position.assessmentStatus)) {
      throw new Error('仅「访谈进行中」或「失败」的岗位可取消分析');
    }

    const run = await findOngoingRun({ tenantId, positionId: String(positionId) });
    if (run) {
      const fullRun = await models.readinessRun.findByPk(run.id);
      await cancelRunEntity(fullRun);
    } else if (position.assessmentStatus !== 'pending') {
      await position.update({ assessmentStatus: 'pending' });
    }
    return { positionId: String(position.id), runId: run ? String(run.id) : null };
  };

  /** Admin / 详情页：按流程 ID 取消（非已完成） */
  const cancel = async ({ tenantId }, { id }) => {
    const run = await findRun({ tenantId, id });
    await cancelRunEntity(run);
    return { id: String(run.id), status: 'canceled' };
  };

  const createRun = async (
    { tenantId, userId },
    { positionId, tenantOrgId, language, managerQuestionnaireLanguage, employeeQuestionnaireLanguage, reportLanguage, jd, roleName, hasStaffQuestionnaire = true, employeeIds = [], managers = [], employees = [] } = {}
  ) => {
    let position = null;
    let resolvedPositionId = idOrNull(positionId);
    if (resolvedPositionId) {
      position = await models.position.findOne({ where: { id: String(resolvedPositionId), tenantId } });
      if (!position) {
        throw new Error('岗位不存在');
      }
    }
    const name = String(roleName || position?.name || '').trim();
    const jdText = String(jd || [position?.description, position?.requirement].filter(Boolean).join('\n\n')).trim();
    if (!name) {
      throw new Error('岗位名称不能为空');
    }
    if (!jdText) {
      throw new Error('岗位描述为空，无法生成流程');
    }

    const pickLang = (...candidates) => {
      for (const value of candidates) {
        if (value === 'en-US' || value === 'zh-CN') {
          return value;
        }
      }
      return null;
    };
    // 兼容旧入参 language；缺省不跟岗位 language（由前端默认系统语言）
    const legacy = pickLang(language, reportLanguage, managerQuestionnaireLanguage, employeeQuestionnaireLanguage) || 'zh-CN';
    const managerLang = pickLang(managerQuestionnaireLanguage) || legacy;
    const employeeLang = pickLang(employeeQuestionnaireLanguage) || legacy;
    const reportLang = pickLang(reportLanguage, language) || legacy;

    // 新建岗位：先落 position，再挂流程，前端岗位列表才能看见
    if (!position) {
      const orgId = idOrNull(typeof tenantOrgId === 'object' && tenantOrgId != null ? tenantOrgId.id : tenantOrgId);
      if (!orgId) {
        throw new Error('新建岗位须选择组织部门');
      }
      // 先校验岗位名重复，避免被「进行中就绪度」错误盖住真实的重名问题
      if (typeof services.position?.assertUniqueName === 'function') {
        await services.position.assertUniqueName({ tenantId, name });
      } else if ((await models.position.count({ where: { name, tenantId } })) > 0) {
        throw new Error('名称不能重复');
      }
      const ongoingByName = await findOngoingRun({ tenantId, positionId: null, roleName: name });
      if (ongoingByName) {
        throw new Error(`该岗位已有正在进行的就绪度评估（${ongoingByName.roleName}，状态：${ongoingByName.status}），请完成后再新建`);
      }
      if (typeof services.position?.create !== 'function') {
        throw new Error('岗位服务未就绪');
      }
      position = await services.position.create(
        { tenantId, userId },
        {
          name,
          language: reportLang,
          tenantOrgId: orgId,
          description: jdText,
          status: 'draft',
          assessmentStatus: 'interviews_in_progress'
        }
      );
      resolvedPositionId = String(position.id);
    }

    const ongoing = await findOngoingRun({ tenantId, positionId: resolvedPositionId, roleName: null });
    if (ongoing) {
      // 评估失败（如 draft 423）后「岗位重建」：先取消失败中的流程再新建
      if (position && position.assessmentStatus === 'error') {
        const fullRun = await models.readinessRun.findByPk(ongoing.id);
        if (fullRun) {
          await cancelRunEntity(fullRun);
        }
      } else {
        throw new Error(`该岗位已有正在进行的就绪度评估（${ongoing.roleName}，状态：${ongoing.status}），请完成后再新建`);
      }
    }

    if ((managers || []).length > 1) {
      throw new Error('经理问卷最多只能选择一位经理');
    }
    const managerResult = await resolveCreateMembers(tenantId, managers);
    if (managerResult.unresolved.length) {
      throw new Error(`经理无法添加：${managerResult.unresolved.map(item => `${item.name || '未知'}（${item.reason}）`).join('；')}`);
    }
    if (managerResult.resolved.length > 1) {
      throw new Error('经理问卷最多只能选择一位经理');
    }

    // 兼容旧入参 employeeIds；优先使用 TenantUserSelect 的 employees
    let personSeeds = [];
    if (hasStaffQuestionnaire) {
      if (employees.length) {
        const employeeResult = await resolveCreateMembers(tenantId, employees);
        if (employeeResult.unresolved.length) {
          throw new Error(`员工无法添加：${employeeResult.unresolved.map(item => `${item.name || '未知'}（${item.reason}）`).join('；')}`);
        }
        personSeeds = employeeResult.resolved;
      } else if (employeeIds.length) {
        const rows = await models.employee.findAll({ where: { id: { [Op.in]: employeeIds.map(String) }, tenantId } });
        personSeeds = rows.map(employee => ({
          name: employee.name || employee.nameEn || '',
          email: pickContact(employee.email),
          employeeId: String(employee.id),
          tenantUserId: employee.tenantUserId ? String(employee.tenantUserId) : null
        }));
      }
    }

    const run = await models.readinessRun.create({
      tenantId,
      positionId: resolvedPositionId,
      roleName: name,
      language: reportLang,
      managerQuestionnaireLanguage: managerLang,
      employeeQuestionnaireLanguage: employeeLang,
      reportLanguage: reportLang,
      jd: jdText,
      hasStaffQuestionnaire: !!hasStaffQuestionnaire,
      managerRecipients: managerResult.resolved,
      stage: 'draft',
      status: 'running',
      createdUserId: idOrNull(userId)
    });
    for (const person of personSeeds) {
      await models.readinessRunPerson.create({
        tenantId,
        runId: String(run.id),
        employeeId: idOrNull(person.employeeId),
        name: person.name || '',
        email: person.email || '',
        respondentType: 'employee',
        materials: { resume: '', projects: '', reviews: '' }
      });
    }
    await enterRole(run, 'draft');
    // 岗位列表「待启动 / 已完成」依赖 assessmentStatus；新建或重建流程后进入访谈进行中
    if (position && position.assessmentStatus !== 'interviews_in_progress') {
      await position.update({ assessmentStatus: 'interviews_in_progress' });
    }
    return { id: run.id, positionId: resolvedPositionId };
  };

  const list = async ({ tenantId }, { currentPage = 1, perPage = 20, filter = {} } = {}) => {
    const where = { tenantId };
    if (filter.status) {
      where.status = filter.status;
    }
    if (filter.stage) {
      where.stage = filter.stage;
    }
    if (filter.language === 'zh-CN' || filter.language === 'en-US') {
      where.language = filter.language;
    }
    if (filter.keyword) {
      where.roleName = { [Op.iLike]: `%${filter.keyword}%` };
    }
    const { rows, count } = await models.readinessRun.findAndCountAll({ where, order: [['createdAt', 'DESC']], offset: perPage * (currentPage - 1), limit: perPage });
    const runIds = rows.map(row => String(row.id));
    const positionIds = [
      ...new Set(
        rows
          .map(row => row.positionId)
          .filter(Boolean)
          .map(String)
      )
    ];
    const answersStages = Object.values(QUESTIONNAIRE_KINDS).map(info => info.answersStage);
    const [persons, failedRows, managerInvites, positions, answersRows] = rows.length
      ? await Promise.all([
          models.readinessRunPerson.findAll({ where: { runId: { [Op.in]: runIds }, tenantId }, attributes: ['id', 'runId', 'stage', 'name', 'status'] }),
          models.readinessStageData.findAll({ where: { runId: { [Op.in]: runIds }, isCurrent: true, status: 'failed' }, attributes: ['runId', 'personId', 'stage', 'error', 'taskId'] }),
          models.readinessInvite.findAll({ where: { runId: { [Op.in]: runIds }, kind: 'manager', isCurrent: true }, attributes: ['runId', 'status'] }),
          positionIds.length ? models.position.findAll({ where: { id: { [Op.in]: positionIds }, tenantId }, attributes: ['id', 'assessmentStatus'] }) : [],
          models.readinessStageData.findAll({
            where: { runId: { [Op.in]: runIds }, isCurrent: true, status: 'succeeded', stage: { [Op.in]: answersStages } },
            attributes: ['runId', 'personId', 'stage', 'output']
          })
        ])
      : [[], [], [], [], []];
    const groupBy = list => list.reduce((map, item) => map.set(String(item.runId), [...(map.get(String(item.runId)) || []), item]), new Map());
    const personsByRun = groupBy(persons);
    const failedByRun = groupBy(failedRows);
    const invitesByRun = groupBy(managerInvites);
    const answersByRun = groupBy(answersRows);
    const positionStatusById = new Map(positions.map(item => [String(item.id), item.assessmentStatus]));
    const answersReadyMapFor = rowsForRun => {
      const map = {};
      (rowsForRun || []).forEach(item => {
        const output = item.output || {};
        const key = `${item.stage}:${item.personId ? String(item.personId) : ''}`;
        map[key] = output.answersReady === true || answersCollectionReady({ expectedVideos: output.expectedVideos, videoAnswers: output.videoAnswers });
      });
      return map;
    };
    const answersBlockersMapFor = rowsForRun => {
      const map = {};
      (rowsForRun || []).forEach(item => {
        const output = item.output || {};
        const key = `${item.stage}:${item.personId ? String(item.personId) : ''}`;
        map[key] = output.answersReady === true ? [] : answersCollectionBlockers({ expectedVideos: output.expectedVideos, videoAnswers: output.videoAnswers });
      });
      return map;
    };

    // 旧数据：阶段 error 文案可能不含 423，再查任务日志里的 code
    const draftTaskIds = failedRows.filter(item => item.stage === 'draft' && !item.personId && item.taskId && !isDraft423Error(item.error)).map(item => String(item.taskId));
    const task423Ids = new Set();
    if (draftTaskIds.length && fastify.task?.models?.task) {
      const tasks = await fastify.task.models.task.findAll({ where: { id: { [Op.in]: draftTaskIds } }, attributes: ['id', 'options'] });
      tasks.forEach(task => {
        const logs = task.options?.logs || [];
        if (logs.some(item => item?.data && (Number(item.data.code) === 423 || Number(item.data.status) === 423))) {
          task423Ids.add(String(task.id));
        }
      });
    }

    return {
      totalCount: count,
      pageData: rows.map(row => {
        const run = row.toJSON();
        const runPersons = personsByRun.get(String(run.id)) || [];
        const failed = failedByRun.get(String(run.id)) || [];
        const draft423 = failed.some(item => item.stage === 'draft' && !item.personId && (isDraft423Error(item.error) || (item.taskId && task423Ids.has(String(item.taskId)))));
        const positionError = run.positionId && positionStatusById.get(String(run.positionId)) === 'error';
        // 岗位输入 423：无待办、卡片浅红失败样式；岗位已标 error 或 draft 错误/任务含 423 均识别
        const inputError = !!(draft423 || (positionError && (run.stage === 'draft' || run.status === 'canceled')));
        if (inputError && run.status === 'failed') {
          models.readinessRun.update({ status: 'canceled' }, { where: { id: run.id } }).catch(e => fastify.log.warn(`heal draft-423 run ${run.id}: ${e.message}`));
          if (run.positionId && !positionError) {
            models.position.update({ assessmentStatus: 'error' }, { where: { id: String(run.positionId), tenantId } }).catch(() => null);
          }
          run.status = 'canceled';
        }
        return Object.assign(run, {
          personCount: runPersons.length,
          personDoneCount: runPersons.filter(person => person.stage === 'done').length,
          progress: runProgress(run),
          inputError,
          todos: runTodos({
            run,
            persons: runPersons,
            failed,
            managerInvites: invitesByRun.get(String(run.id)) || [],
            inputError,
            answersReadyByKey: answersReadyMapFor(answersByRun.get(String(run.id))),
            answersBlockersByKey: answersBlockersMapFor(answersByRun.get(String(run.id)))
          })
        });
      })
    };
  };

  const STAGE_SUMMARY_ATTRIBUTES = ['id', 'runId', 'personId', 'stage', 'version', 'isCurrent', 'status', 'source', 'taskId', 'error', 'operatorId', 'origin', 'createdAt', 'updatedAt'];

  const flowDescription = () => ({
    roleStages: ROLE_STAGES.map(key => ({ key, mode: getDef('role', key).mode, action: getDef('role', key).action || null, fanOut: !!getDef('role', key).fanOut, restorable: isRestorableStage('role', key) })),
    personStages: PERSON_STAGES.map(key => ({ key, mode: getDef('person', key).mode, action: getDef('person', key).action || null, restorable: isRestorableStage('person', key) }))
  });

  const detail = async ({ tenantId }, { id }) => {
    const run = await findRun({ tenantId, id });
    const confirmStages = Object.values(QUESTIONNAIRE_KINDS).map(info => info.confirmStage);
    const [persons, stageData, invites, confirmMails, confirmRows, outputRows] = await Promise.all([
      loadPersons(run),
      models.readinessStageData.findAll({ where: { runId: String(run.id) }, attributes: STAGE_SUMMARY_ATTRIBUTES, order: [['id', 'ASC']] }),
      models.readinessInvite.findAll({ where: { runId: String(run.id) }, attributes: { exclude: ['answers'] }, order: [['id', 'ASC']] }),
      models.readinessSendBatch.findAll({ where: { tenantId, kind: { [Op.like]: 'confirm:%' } }, order: [['id', 'ASC']] }).then(rows => rows.filter(row => (row.runIds || []).map(String).includes(String(run.id)))),
      models.readinessStageData.findAll({ where: { runId: String(run.id), stage: { [Op.in]: confirmStages }, status: 'succeeded' }, order: [['id', 'ASC']] }),
      // personId 必须带上：员工/补充答卷按 answers:${personId} 建索引，缺了会误报 no_answers、collectionComplete=false
      models.readinessStageData.findAll({ where: { runId: String(run.id), isCurrent: true, status: 'succeeded' }, attributes: ['id', 'stage', 'personId', 'output'] })
    ]);
    /**
     * 确认邮件状态：每一封发送批次是独立事件。
     * 优先读批次上记录的 action；否则按「本封发送时间 → 下一封同目标发送时间」时间窗，
     * 把确认/驳回动作归到对应那一封，禁止用「同版本最后一次」去污染其它邮件。
     */
    const confirmOf = mail => {
      const empty = { confirmed: false, rejected: false, confirmedAt: null, rejectComment: '', rejectedByEmail: '', rejectedAt: null };
      const stored = mail.result?.action;
      if (stored && (stored.confirmed === true || stored.rejected === true)) {
        return {
          confirmed: stored.confirmed === true,
          rejected: stored.rejected === true,
          confirmedAt: stored.confirmedAt || null,
          rejectComment: stored.rejectComment || '',
          rejectedByEmail: stored.rejectedByEmail || '',
          rejectedAt: stored.rejectedAt || null
        };
      }
      const legacyKind = String(mail.kind || '').replace('confirm:', '');
      const targets =
        Array.isArray(mail.result?.targets) && mail.result.targets.length
          ? mail.result.targets.filter(item => !item.runId || String(item.runId) === String(run.id))
          : [
              {
                kind: legacyKind,
                personId: mail.result?.personId || null,
                questionnaireVersion: mail.result?.questionnaireVersion
              }
            ];
      if (!targets.length) {
        return empty;
      }
      const targetKey = target => `${target.kind}:${target.personId ? String(target.personId) : ''}:${Number(target.questionnaireVersion)}`;
      const mailKeys = new Set(targets.map(targetKey));
      const mailAtMs = mail.createdAt ? new Date(mail.createdAt).getTime() : 0;
      const nextMailAtMs = confirmMails
        .filter(other => {
          if (String(other.id) === String(mail.id) || !other.createdAt) {
            return false;
          }
          const otherAt = new Date(other.createdAt).getTime();
          if (!(otherAt > mailAtMs)) {
            return false;
          }
          const otherTargets =
            Array.isArray(other.result?.targets) && other.result.targets.length
              ? other.result.targets.filter(item => !item.runId || String(item.runId) === String(run.id))
              : [
                  {
                    kind: String(other.kind || '').replace('confirm:', ''),
                    personId: other.result?.personId || null,
                    questionnaireVersion: other.result?.questionnaireVersion
                  }
                ];
          return otherTargets.some(item => mailKeys.has(targetKey(item)));
        })
        .reduce((min, other) => Math.min(min, new Date(other.createdAt).getTime()), Infinity);

      let confirmedAt = null;
      let rejectedAt = null;
      const rejectComments = [];
      const rejectEmails = [];
      let allConfirmed = true;
      let anyRejected = false;
      for (const target of targets) {
        const info = QUESTIONNAIRE_KINDS[target.kind];
        if (!info) {
          return empty;
        }
        const personId = target.personId ? String(target.personId) : null;
        const version = Number(target.questionnaireVersion);
        const rows = confirmRows.filter(
          row => row.stage === info.confirmStage && (row.personId ? String(row.personId) : null) === personId && Number(row.output?.questionnaireVersion) === version
        );
        // 只认落在本封邮件时间窗内的动作（含回滚后 isCurrent=false 的历史记录）
        const inWindow = rows.filter(row => {
          const actionAt = new Date(row.output?.confirmedAt || row.output?.rejectedAt || row.createdAt).getTime();
          return actionAt >= mailAtMs && actionAt < nextMailAtMs;
        });
        const latest = inWindow[inWindow.length - 1];
        if (!latest) {
          allConfirmed = false;
          continue;
        }
        if (latest.output?.rejected === true) {
          allConfirmed = false;
          anyRejected = true;
          if (latest.output?.comment) {
            rejectComments.push(String(latest.output.comment).trim());
          }
          if (latest.output?.rejectedByEmail) {
            rejectEmails.push(String(latest.output.rejectedByEmail).trim());
          }
          rejectedAt = latest.output?.rejectedAt || rejectedAt;
          continue;
        }
        if (latest.output?.skipped === true) {
          allConfirmed = false;
          continue;
        }
        confirmedAt = latest.output?.confirmedAt || confirmedAt;
      }
      if (allConfirmed) {
        return { confirmed: true, rejected: false, confirmedAt, rejectComment: '', rejectedByEmail: '', rejectedAt: null };
      }
      if (anyRejected) {
        return {
          confirmed: false,
          rejected: true,
          confirmedAt: null,
          rejectComment: [...new Set(rejectComments.filter(Boolean))].join('；'),
          rejectedByEmail: [...new Set(rejectEmails.filter(Boolean))].join('；'),
          rejectedAt
        };
      }
      return empty;
    };
    const skippedIds = new Set(confirmRows.filter(row => row.output?.skipped === true).map(row => String(row.id)));
    // 当前仍停在确认阶段时的驳回意见（confirm 阶段数据且未真正确认）
    const rejectByKey = new Map(
      confirmRows
        .filter(row => row.isCurrent && row.output?.rejected === true)
        .map(row => [
          `${row.stage}:${row.personId ? String(row.personId) : ''}`,
          {
            comment: row.output?.comment || '',
            rejectedByEmail: row.output?.rejectedByEmail || '',
            rejectedByName: row.output?.rejectedByName || '',
            rejectedAt: row.output?.rejectedAt || null
          }
        ])
    );
    const summaries = new Map(outputRows.map(row => [String(row.id), summarizeStageOutput(row.stage, row.output)]));
    // 答卷阶段：按对应问卷的访谈题数判断 AI 数据采集是否齐套（只答问卷不算完成）
    const expectedVideosByAnswersKey = new Map();
    const answersOutputByKey = new Map();
    Object.values(QUESTIONNAIRE_KINDS).forEach(info => {
      outputRows.forEach(row => {
        const personKey = row.personId ? String(row.personId) : '';
        if (row.stage === info.questionnaireStage) {
          if (info.scope === 'role' && personKey) {
            return;
          }
          expectedVideosByAnswersKey.set(`${info.answersStage}:${info.scope === 'person' ? personKey : ''}`, expectedInterviewCountOf(row.output));
        }
        if (row.stage === info.answersStage) {
          answersOutputByKey.set(`${info.answersStage}:${personKey}`, row.output);
        }
      });
    });
    const answersMetaOf = (stage, personId) => {
      const personKey = personId ? String(personId) : '';
      const answersKind = Object.values(QUESTIONNAIRE_KINDS).find(info => info.answersStage === stage);
      if (!answersKind) {
        return { ready: true, blockers: [] };
      }
      const expectedKey = `${stage}:${answersKind.scope === 'person' ? personKey : ''}`;
      const expectedVideos = expectedVideosByAnswersKey.get(expectedKey) ?? 0;
      const output = answersOutputByKey.get(`${stage}:${personKey}`);
      // 手工录入会显式 answersReady=true；AI 同步须访谈题 ASR 齐套
      if (output?.answersReady === true) {
        return { ready: true, blockers: [] };
      }
      if (!output) {
        return { ready: false, blockers: answersCollectionBlockers({ expectedVideos, hasAnswers: false }) };
      }
      const blockers = answersCollectionBlockers({ expectedVideos, videoAnswers: output.videoAnswers });
      return { ready: blockers.length === 0, blockers };
    };
    return {
      run: run.toJSON(),
      persons: persons.map(item => item.toJSON()),
      // 不下发 output，只带计数摘要；人工跳过补充问卷的记录在这里带出标记，供前端把后续阶段置灰
      stageData: stageData.map(item => {
        const reject = rejectByKey.get(`${item.stage}:${item.personId ? String(item.personId) : ''}`);
        const answersKind = Object.values(QUESTIONNAIRE_KINDS).find(info => info.answersStage === item.stage);
        const answersMeta = answersKind && item.isCurrent && item.status === 'succeeded' ? answersMetaOf(item.stage, item.personId) : { ready: true, blockers: [] };
        return {
          ...item.toJSON(),
          skipped: skippedIds.has(String(item.id)),
          rejected: Boolean(item.isCurrent && reject),
          rejectComment: item.isCurrent && reject ? reject.comment : '',
          rejectedByEmail: item.isCurrent && reject ? reject.rejectedByEmail : '',
          rejectedByName: item.isCurrent && reject ? reject.rejectedByName : '',
          rejectedAt: item.isCurrent && reject ? reject.rejectedAt : null,
          summary: summaries.get(String(item.id)) || null,
          answersReady: answersMeta.ready,
          answersBlockers: answersMeta.blockers
        };
      }),
      // deletable：邀请对应的阶段未过才能删除；collectionComplete：已回答但访谈视频未齐时前端勿展示「已回答」
      invites: invites.map(item => {
        const info = QUESTIONNAIRE_KINDS[item.kind];
        const personKey = item.personId ? String(item.personId) : '';
        const expectedKey = info ? `${info.answersStage}:${info.scope === 'person' ? personKey : ''}` : '';
        const expectedVideos = info ? (expectedVideosByAnswersKey.get(expectedKey) ?? 0) : 0;
        const output = info ? answersOutputByKey.get(`${info.answersStage}:${personKey}`) : null;
        const collectionComplete = item.status !== 'answered' || output?.answersReady === true || answersCollectionReady({ expectedVideos, videoAnswers: output?.videoAnswers });
        return {
          ...item.toJSON(),
          deletable: !inviteDeleteBlock({ invite: item, run, person: persons.find(person => String(person.id) === String(item.personId)) }),
          collectionComplete
        };
      }),
      confirmMails: confirmMails.map(item => ({ ...item.toJSON(), ...confirmOf(item) })),
      flow: flowDescription(),
      allPersonsDone: persons.length > 0 && persons.every(person => person.stage === 'done')
    };
  };

  const stageDataDetail = async ({ tenantId }, { id }) => {
    const row = await models.readinessStageData.findOne({ where: { id: String(id), tenantId } });
    if (!row) {
      throw new Error('阶段数据不存在');
    }
    let task = null;
    if (row.taskId) {
      try {
        const current = await fastify.task.services.detail({ id: row.taskId });
        task = { id: current.id, status: current.status, error: current.error, logs: current.options?.logs || [], startedAt: current.startedAt, completedAt: current.completedAt };
      } catch (e) {
        task = null;
      }
    }
    // 答卷阶段附上对应问卷，前端把回答填回题目展示；员工采集档案若未写入 output 则从采集邀请回填
    const kindEntry = Object.entries(QUESTIONNAIRE_KINDS).find(([, item]) => item.answersStage === row.stage);
    const kindKey = kindEntry?.[0];
    const kind = kindEntry?.[1];
    let questionnaire = null;
    let output = row.output;
    if (kind) {
      const source = await models.readinessStageData.findOne({
        where: { runId: String(row.runId), stage: kind.questionnaireStage, personId: kind.scope === 'person' ? row.personId : null, isCurrent: true, status: 'succeeded' }
      });
      questionnaire = source ? questionnaireOf(source.output) : null;
      if (!output?.profileData && models.talentCollectInvite && models.readinessInvite) {
        const invite = await models.readinessInvite.findOne({
          where: {
            runId: String(row.runId),
            kind: kindKey,
            personId: idOrNull(row.personId),
            isCurrent: true,
            collectInviteId: { [Op.ne]: null }
          },
          order: [['id', 'DESC']]
        });
        if (invite?.collectInviteId) {
          const collect = await models.talentCollectInvite.findByPk(String(invite.collectInviteId));
          const profileData = collect?.profileData;
          if (profileData && typeof profileData === 'object' && Object.keys(profileData).length) {
            output = Object.assign({}, output || {}, { profileData });
          }
        }
      }
    }
    return Object.assign(row.toJSON(), { output, task, questionnaire });
  };

  // ---------- 人工动作 ----------

  const assertRoleStage = (run, stage) => {
    if (run.stage !== stage) {
      throw new Error(`当前阶段为 ${run.stage}，不能执行该操作`);
    }
  };

  const currentQuestionnaireVersion = async ({ run, kind, personId }) => {
    const info = QUESTIONNAIRE_KINDS[kind];
    const row = await models.readinessStageData.findOne({ where: { runId: String(run.id), stage: info.questionnaireStage, personId: idOrNull(info.scope === 'person' ? personId : null), isCurrent: true, status: 'succeeded' } });
    return row ? row.version : null;
  };

  /**
   * 确认问卷：逐个 Role/Person 独立确认。确认须同时填写问卷截止日期，确认后自动进入「发布」阶段（把题目写入 AI 面试并开启项目）。
   * 管理员在后台直接确认、收件人在邮件里的免登录页确认，都走这里；先到先得，后到的确认会因阶段已推进而被拒绝。
   * 邮件收件人侧：同版本若已有人驳回则视为已锁定（数据已过期）；管理员仍可直接确认覆盖驳回。
   * operator：{ userId, via: 'admin' | 'email', name, email }
   */
  const confirmQuestionnaire = async ({ tenantId, runId, kind, personId, deadline, digitalId, questionnaireVersion, operator }) => {
    const info = QUESTIONNAIRE_KINDS[kind];
    if (!info) {
      throw new Error('问卷类型不正确');
    }
    const normalizedDeadline = normalizeDeadline(deadline);
    if (!idOrNull(digitalId)) {
      throw new Error('请选择数字人');
    }
    const run = await findRun({ tenantId, id: runId });
    const person = info.scope === 'person' ? await findPerson({ run, personId }) : null;
    const version = await currentQuestionnaireVersion({ run, kind, personId: person?.id });
    if (version == null) {
      throw new Error('问卷尚未生成');
    }
    if (questionnaireVersion != null && Number(questionnaireVersion) !== Number(version)) {
      throw new Error('问卷已更新，请使用最新的确认邮件');
    }
    // 邮件确认：同版本已被驳回则锁定；若驳回后又重发过确认邮件则先解锁；后台管理员确认可覆盖驳回
    if ((operator?.via || 'admin') === 'email') {
      await unlockConfirmRejectIfResent({ run, kind, confirmStage: info.confirmStage, personId: person?.id, version });
      const rejectLock = await sameVersionRejectLock({ run, confirmStage: info.confirmStage, personId: person?.id, version });
      if (rejectLock) {
        throw new Error(DATA_EXPIRED_MESSAGE);
      }
    }
    const output = {
      confirmedAt: new Date().toISOString(),
      confirmedBy: idOrNull(operator?.userId),
      confirmedByName: operator?.name || '',
      confirmedByEmail: operator?.email || '',
      via: operator?.via || 'admin',
      questionnaireVersion: version,
      deadline: normalizedDeadline,
      digitalId: String(digitalId)
    };
    const nextStage = getDef(info.scope, info.confirmStage).next();
    // 原子抢占：只有仍停留在确认阶段的那一次能推进，避免多位收件人同时确认时重复发布
    const [moved] =
      info.scope === 'role'
        ? await models.readinessRun.update({ stage: nextStage }, { where: { id: run.id, stage: info.confirmStage } })
        : await models.readinessRunPerson.update({ stage: nextStage }, { where: { id: person.id, stage: info.confirmStage } });
    if (moved !== 1) {
      const current = info.scope === 'role' ? (await models.readinessRun.findByPk(run.id)).stage : (await models.readinessRunPerson.findByPk(person.id)).stage;
      throw new Error(stageIndex(info.scope, current) > stageIndex(info.scope, info.confirmStage) ? DATA_EXPIRED_MESSAGE : `当前阶段为 ${current}，不能确认`);
    }
    await createManualData({ run, personId: person?.id, stage: info.confirmStage, output, operatorId: operator?.userId });
    if (info.scope === 'role') {
      await enterRole(run, nextStage);
    } else {
      await enterPerson(run, person, nextStage);
    }
    return output;
  };

  const confirm = async ({ tenantId, userId }, { runId, kind, personId, deadline, digitalId }) => {
    await confirmQuestionnaire({ tenantId, runId, kind, personId, deadline, digitalId, operator: { userId, via: 'admin' } });
    return {};
  };

  /** 把 FormCreator schema 写回问卷阶段 output，保留原有 result 包装与 interview 等字段 */
  const patchQuestionnaireOutput = (original, schema) => {
    const wrap = original?.result && typeof original.result === 'object' && !Array.isArray(original.result);
    const data = Object.assign({}, wrap ? original.result : original || {});
    data.questionnaire = schema;
    return wrap ? Object.assign({}, original, { result: data }) : data;
  };

  /**
   * 确认阶段编辑问卷：仅当仍停在对应 confirm 阶段时可改；写入问卷阶段新版本（访谈题保持不变）。
   * 入参须为 FormCreator schema（不再接受旧题数组）。
   */
  const updateQuestionnaire = async ({ tenantId, userId }, { runId, kind, personId, schema }) => {
    const info = QUESTIONNAIRE_KINDS[kind];
    if (!info) {
      throw new Error('问卷类型不正确');
    }
    const run = await findRun({ tenantId, id: runId });
    const person = info.scope === 'person' ? await findPerson({ run, personId }) : null;
    const stage = info.scope === 'role' ? run.stage : person.stage;
    if (stage !== info.confirmStage) {
      throw new Error(`当前阶段为 ${stage}，只能在确认问卷阶段编辑`);
    }
    const row = await models.readinessStageData.findOne({
      where: { runId: String(run.id), stage: info.questionnaireStage, personId: idOrNull(info.scope === 'person' ? person.id : null), isCurrent: true, status: 'succeeded' }
    });
    if (!row) {
      throw new Error('问卷尚未生成');
    }
    if (!isFormCreatorSchema(schema)) {
      throw new Error('请提交问卷 Schema');
    }
    if (!countSchemaFields(schema)) {
      throw new Error('问卷题目不能为空');
    }
    const { interview } = questionnaireOf(row.output);
    const output = patchQuestionnaireOutput(row.output, buildQuestionnaireSchema({ questionnaire: schema }));
    if (interview.length) {
      const wrap = output?.result && typeof output.result === 'object' && !Array.isArray(output.result);
      if (wrap) {
        output.result.interview = interview;
      } else {
        output.interview = interview;
      }
    }
    const saved = await createManualData({ run, personId: person?.id, stage: info.questionnaireStage, output, operatorId: userId });
    return { version: saved.version, questionCount: countSchemaFields(schema) };
  };

  /** 确认阶段拉取 FormCreator 可编辑 schema（只读预览/编辑共用） */
  const questionnaireEditPayload = async ({ tenantId }, { runId, kind, personId }) => {
    const info = QUESTIONNAIRE_KINDS[kind];
    if (!info) {
      throw new Error('问卷类型不正确');
    }
    const run = await findRun({ tenantId, id: runId });
    const person = info.scope === 'person' ? await findPerson({ run, personId }) : null;
    const stage = info.scope === 'role' ? run.stage : person.stage;
    const row = await models.readinessStageData.findOne({
      where: { runId: String(run.id), stage: info.questionnaireStage, personId: idOrNull(info.scope === 'person' ? person?.id : null), isCurrent: true, status: 'succeeded' }
    });
    if (!row) {
      throw new Error('问卷尚未生成');
    }
    const { schema, interview } = questionnaireOf(row.output);
    if (!schema) {
      throw new Error('问卷 Schema 无效');
    }
    const rejectRow = await models.readinessStageData.findOne({
      where: { runId: String(run.id), stage: info.confirmStage, personId: idOrNull(info.scope === 'person' ? person?.id : null), isCurrent: true, status: 'succeeded' }
    });
    const rejected = rejectRow?.output?.rejected === true;
    return {
      kind,
      stage,
      editable: stage === info.confirmStage,
      version: row.version,
      schema: buildQuestionnaireSchema({ questionnaire: schema, language: languageForKind(run, kind) }),
      interview,
      rejected,
      rejectComment: rejected ? rejectRow.output?.comment || '' : '',
      rejectedByEmail: rejected ? rejectRow.output?.rejectedByEmail || '' : '',
      rejectedByName: rejected ? rejectRow.output?.rejectedByName || '' : '',
      rejectedAt: rejected ? rejectRow.output?.rejectedAt || null : null
    };
  };

  /**
   * 第三方驳回确认：仍停在 confirm 阶段，写入带 rejected 标记的确认阶段数据；须填写修改意见。
   * 不推进阶段；同版本驳回先到先得锁定，其他人再提交提示数据已过期。
   * 管理员可改题（升版本）后重发，或直接确认覆盖本版驳回。
   */
  const rejectQuestionnaire = async ({ tenantId, runId, kind, personId, comment, questionnaireVersion, operator }) => {
    const info = QUESTIONNAIRE_KINDS[kind];
    if (!info) {
      throw new Error('问卷类型不正确');
    }
    const trimmed = String(comment || '').trim();
    if (!trimmed) {
      throw new Error('驳回时必须填写修改意见');
    }
    const run = await findRun({ tenantId, id: runId });
    const person = info.scope === 'person' ? await findPerson({ run, personId }) : null;
    const stage = info.scope === 'role' ? run.stage : person.stage;
    if (stage !== info.confirmStage) {
      throw new Error(stageIndex(info.scope, stage) > stageIndex(info.scope, info.confirmStage) ? DATA_EXPIRED_MESSAGE : `当前阶段为 ${stage}，不能驳回`);
    }
    const version = await currentQuestionnaireVersion({ run, kind, personId: person?.id });
    if (version == null) {
      throw new Error('问卷尚未生成');
    }
    if (questionnaireVersion != null && Number(questionnaireVersion) !== Number(version)) {
      throw new Error('问卷已更新，请使用最新的确认邮件');
    }
    const output = {
      rejected: true,
      comment: trimmed,
      rejectedAt: new Date().toISOString(),
      rejectedBy: idOrNull(operator?.userId),
      rejectedByName: operator?.name || '',
      rejectedByEmail: operator?.email || '',
      via: operator?.via || 'email',
      questionnaireVersion: version
    };
    // IMMEDIATE 事务：并发驳回时只有第一个写入成功，其余看到同版本驳回后提示数据已过期
    await fastify.sequelize.transaction({ type: fastify.sequelize.Sequelize.Transaction.TYPES.IMMEDIATE }, async transaction => {
      const fresh = info.scope === 'role' ? await models.readinessRun.findByPk(run.id, { transaction }) : await models.readinessRunPerson.findByPk(person.id, { transaction });
      if (fresh.stage !== info.confirmStage) {
        throw new Error(stageIndex(info.scope, fresh.stage) > stageIndex(info.scope, info.confirmStage) ? DATA_EXPIRED_MESSAGE : `当前阶段为 ${fresh.stage}，不能驳回`);
      }
      // 驳回后重发过确认邮件：先解锁再允许新一轮驳回
      await unlockConfirmRejectIfResent({ run, kind, confirmStage: info.confirmStage, personId: person?.id, version, transaction });
      if (await sameVersionRejectLock({ run, confirmStage: info.confirmStage, personId: person?.id, version, transaction })) {
        throw new Error(DATA_EXPIRED_MESSAGE);
      }
      await createManualData({ run, personId: person?.id, stage: info.confirmStage, output, operatorId: operator?.userId, transaction });
    });
    return output;
  };

  /**
   * 人工跳过补充问卷：参与人停在「确认补充问卷」时，不发补卷、不收答卷，直接进入「更新个人评估」（补卷题与答卷均为空）。
   * 用原子抢占保证只推进一次；阶段数据记一条带 skipped 标记的人工版本，回退到此阶段时会被作废。
   */
  const skipReassessConfirm = async ({ tenantId, userId }, { runId, personId }) => {
    const run = await findRun({ tenantId, id: runId });
    const person = await findPerson({ run, personId });
    const info = QUESTIONNAIRE_KINDS.reassess;
    if (person.stage !== info.confirmStage) {
      throw new Error(`参与人当前阶段为 ${person.stage}，不能跳过补充问卷确认`);
    }
    // 跳过 = 越过发布、发送、回收三段，直接到 reassess_answers 的下一阶段（更新个人评估）
    const nextStage = getDef('person', info.answersStage).next();
    const [moved] = await models.readinessRunPerson.update({ stage: nextStage }, { where: { id: person.id, stage: info.confirmStage } });
    if (moved !== 1) {
      throw new Error('参与人阶段已变化，请刷新后重试');
    }
    await createManualData({
      run,
      personId: person.id,
      stage: info.confirmStage,
      output: { skipped: true, skippedAt: new Date().toISOString(), skippedBy: idOrNull(userId) },
      operatorId: userId
    });
    await enterPerson(run, person, nextStage);
    return {};
  };

  /** AI 面试客户已分配的数字人，确认问卷时从中选择（数字人已多语言，不再按流程语言重排） */
  const listDigitals = async ({ tenantId }, { runId } = {}) => {
    const { services } = fastify[options.name];
    const setting = await services.talentReviewSetting.detail({ tenantId });
    if (!setting.clientId) {
      throw new Error('AI面试设置中缺少客户信息，请在 AI面试设置里重新保存连接');
    }
    if (runId) {
      await findRun({ tenantId, id: runId });
    }
    let result;
    try {
      result = await services.aiInterview.adminListDigitals({ tenantId, clientId: setting.clientId });
    } catch (e) {
      const msg = errorText(e);
      throw new Error(/fetch failed/i.test(msg) ? '无法连接 AI 面试服务获取数字人列表，请检查该租户「AI面试设置」中的接口地址与密钥是否可用' : `获取数字人列表失败：${msg}`);
    }
    return { pageData: digitalsOf(result?.pageData) };
  };

  /** 录入/同步答卷后推进：manager → manager_claims；staff → assess；reassess → assess_update */
  /** 当前阶段是否已有成功的答卷（personId 为空表示 Role 级） */
  const hasCurrentAnswers = async ({ run, stage, personId }) => {
    const count = await models.readinessStageData.count({ where: { runId: String(run.id), stage, personId: idOrNull(personId), isCurrent: true, status: 'succeeded' } });
    return count > 0;
  };

  const loadExpectedVideos = async ({ run, kind, personId }) => {
    const info = QUESTIONNAIRE_KINDS[kind];
    const row = await models.readinessStageData.findOne({
      where: {
        runId: String(run.id),
        stage: info.questionnaireStage,
        personId: idOrNull(info.scope === 'person' ? personId : null),
        isCurrent: true,
        status: 'succeeded'
      },
      attributes: ['output']
    });
    return expectedInterviewCountOf(row?.output);
  };

  const assertAnswersCollectionReady = async ({ run, kind, personId, stage }) => {
    const row = await models.readinessStageData.findOne({
      where: { runId: String(run.id), stage, personId: idOrNull(personId), isCurrent: true, status: 'succeeded' },
      attributes: ['output']
    });
    if (row?.output?.answersReady === true) {
      return;
    }
    // 以当前问卷访谈题数为准，避免 output.expectedVideos 陈旧偏大卡住推进
    const expectedVideos = await loadExpectedVideos({ run, kind, personId });
    if (!row) {
      throw new Error(answersBlockersMessage([{ code: 'no_answers' }]));
    }
    const blockers = answersCollectionBlockers({ expectedVideos, videoAnswers: row.output?.videoAnswers });
    if (blockers.length) {
      throw new Error(answersBlockersMessage(blockers));
    }
  };

  /** 保存答卷到当前阶段，不推进；经理答卷只保留先到的一份，之后的收件人答卷报“已回收”（由调用方记为失败项） */
  const saveAnswers = async ({ tenantId, userId }, { runId, kind, personId, answers, videoAnswers, profileData }) => {
    const info = QUESTIONNAIRE_KINDS[kind];
    if (!info) {
      throw new Error('问卷类型不正确');
    }
    const hasQuestionnaire = answers != null && typeof answers === 'object' && Object.keys(answers).length > 0;
    const hasVideo = Array.isArray(videoAnswers) && videoAnswers.length > 0;
    if (!hasQuestionnaire && !hasVideo) {
      throw new Error('答卷不能为空');
    }
    const run = await findRun({ tenantId, id: runId });
    const expectedVideos = await loadExpectedVideos({ run, kind, personId });
    // 管理端手工录入视为齐套；AI 同步须问卷 + 访谈视频都齐
    const answersReady = userId != null || answersCollectionReady({ expectedVideos, videoAnswers });
    const output = { answers: answers || {}, videoAnswers: videoAnswers || [], expectedVideos, answersReady };
    if (profileData && typeof profileData === 'object' && Object.keys(profileData).length) {
      output.profileData = profileData;
    }
    if (kind === 'manager') {
      assertRoleStage(run, info.answersStage);
      if (await hasCurrentAnswers({ run, stage: info.answersStage })) {
        throw new Error('经理答卷已回收，不再重复保存');
      }
      await createManualData({ run, stage: info.answersStage, output, operatorId: userId });
      return { answersReady };
    }
    const person = await findPerson({ run, personId });
    if (person.stage !== info.answersStage) {
      throw new Error(`参与人当前阶段为 ${person.stage}，不能提交答卷`);
    }
    if (await hasCurrentAnswers({ run, stage: info.answersStage, personId: person.id })) {
      throw new Error('该参与人答卷已回收，不再重复保存');
    }
    // 采集档案写入 person.materials，供 /person/assess 计算档案完成度
    const materials = materialsFromProfileData(profileData);
    if (materials) {
      await person.update({ materials: Object.assign({ resume: '', projects: '', reviews: '' }, person.materials || {}, materials) });
    }
    await createManualData({ run, personId: person.id, stage: info.answersStage, output, operatorId: userId });
    return { answersReady };
  };

  /** 确认答卷并进入下一阶段：要求当前阶段已有答卷，且访谈视频采集齐套 */
  const advanceAnswers = async ({ tenantId }, { runId, kind, personId }) => {
    const info = QUESTIONNAIRE_KINDS[kind];
    if (!info) {
      throw new Error('问卷类型不正确');
    }
    const run = await findRun({ tenantId, id: runId });
    if (kind === 'manager') {
      assertRoleStage(run, info.answersStage);
      if (!(await hasCurrentAnswers({ run, stage: info.answersStage }))) {
        throw new Error('尚未回收到经理答卷，不能进入下一阶段');
      }
      await assertAnswersCollectionReady({ run, kind, personId: null, stage: info.answersStage });
      await enterRole(run, getDef('role', info.answersStage).next());
      return {};
    }
    const person = await findPerson({ run, personId });
    if (person.stage !== info.answersStage) {
      throw new Error(`参与人当前阶段为 ${person.stage}，不能确认答卷`);
    }
    if (!(await hasCurrentAnswers({ run, stage: info.answersStage, personId: person.id }))) {
      throw new Error('尚未回收到该参与人的答卷，不能进入下一阶段');
    }
    await assertAnswersCollectionReady({ run, kind, personId: person.id, stage: info.answersStage });
    await enterPerson(run, person, getDef('person', info.answersStage).next());
    return {};
  };

  /** 录入答卷并继续：保存后直接推进（手工录入的一步到位） */
  const submitAnswers = async (authenticatePayload, body) => {
    await saveAnswers(authenticatePayload, body);
    return advanceAnswers(authenticatePayload, body);
  };

  /** 发送完成：manager/reassess 推进阶段；staff 逐人进入 answers，Role 进入 await_persons */
  const completeSend = async ({ run: runInput, kind, personId, output, userId }) => {
    const info = QUESTIONNAIRE_KINDS[kind];
    const run = await models.readinessRun.findByPk(runInput.id);
    if (kind === 'manager') {
      assertRoleStage(run, info.sendStage);
      await createManualData({ run, stage: info.sendStage, output, operatorId: userId });
      await enterRole(run, getDef('role', info.sendStage).next());
      return;
    }
    if (kind === 'reassess') {
      const person = await findPerson({ run, personId });
      await createManualData({ run, personId: person.id, stage: info.sendStage, output, operatorId: userId });
      await enterPerson(run, person, getDef('person', info.sendStage).next());
      return;
    }
    const person = await findPerson({ run, personId });
    if (person.stage === 'pending') {
      await enterPerson(run, person, 'answers');
    }
    if (run.stage === 'staff_send') {
      await createManualData({ run, stage: 'staff_send', output, operatorId: userId });
      await enterRole(run, getDef('role', 'staff_send').next());
    }
  };

  /** 人工触发报告生成：要求全部参与人已完成 */
  const triggerReports = async ({ tenantId, userId }, { runId }) => {
    const run = await findRun({ tenantId, id: runId });
    assertRoleStage(run, 'await_persons');
    const persons = await loadPersons(run);
    const unfinished = persons.filter(person => person.stage !== 'done');
    if (unfinished.length) {
      throw new Error(`仍有 ${unfinished.length} 位参与人未完成：${unfinished.map(item => item.name).join('、')}`);
    }
    await createManualData({ run, stage: 'await_persons', output: { triggeredAt: new Date().toISOString() }, operatorId: userId });
    await enterRole(run, getDef('role', 'await_persons').next());
    return {};
  };

  /** 写回岗位后的人工任务发布：关联职位置为 published，随后进入 role_similarity（岗位相似度），完成后再 done */
  const publishPosition = async ({ tenantId, userId }, { runId }) => {
    const run = await findRun({ tenantId, id: runId });
    assertRoleStage(run, 'role_publish');
    if (!run.positionId) {
      throw new Error('流程未关联岗位，无法发布');
    }
    // 流程内发布后会进入 role_similarity，这里不要再从 setStatus 打一发
    await services.position.setStatus({ tenantId }, { id: String(run.positionId), status: 'published' }, { skipSimilarity: true });
    await createManualData({
      run,
      stage: 'role_publish',
      output: { publishedAt: new Date().toISOString(), positionId: String(run.positionId) },
      operatorId: userId
    });
    await enterRole(run, getDef('role', 'role_publish').next());
    return {};
  };

  // ---------- 退回 / 重试 ----------

  const invalidateInvites = async ({ run, kinds, personId }) => {
    const where = { runId: String(run.id), kind: { [Op.in]: kinds }, isCurrent: true };
    if (personId) {
      where.personId = String(personId);
    }
    await models.readinessInvite.update({ isCurrent: false }, { where });
  };

  /**
   * 退回到某阶段重新执行：目标阶段及其下游的当前版本置为历史，重新执行后版本 +1。
   * scope=role：退回到 staff_send 及更早，所有参与人一并重置；scope=person：只重置该人，Role 报告段若已开始则整体作废。
   */
  const rollback = async ({ tenantId }, { runId, scope = 'role', personId, stage }) => {
    const { run, person } = await resetToStage({ tenantId }, { runId, scope, personId, stage });
    if (person) {
      await enterPerson(run, person, stage);
    } else {
      await enterRole(run, stage);
    }
    return {};
  };

  /** 退回的校验与作废：目标阶段及其下游置为历史、重置关联邀请/参与人，但不进入目标阶段 */
  const resetToStage = async ({ tenantId }, { runId, scope, personId, stage }) => {
    const run = await findRun({ tenantId, id: runId });
    if (!['role', 'person'].includes(scope)) {
      throw new Error('scope 不正确');
    }
    const person = scope === 'person' ? await findPerson({ run, personId }) : null;
    const index = stageIndex(scope, stage);
    if (index < 0) {
      throw new Error('阶段不存在');
    }
    const currentIndex = stageIndex(scope, person ? person.stage : run.stage);
    if (index > currentIndex || (scope === 'person' && stage === 'pending')) {
      throw new Error('只能退回到已经到达过的阶段');
    }
    const plan = rollbackPlan({ scope, stage, runStage: run.stage });

    if (scope === 'role') {
      await supersede({ runId: run.id, stages: plan.roleStages, allPersons: true });
      if (plan.roleStages.includes('manager_send')) {
        await invalidateInvites({ run, kinds: ['manager'] });
      }
      if (plan.resetPersons) {
        const persons = await loadPersons(run);
        await supersede({ runId: run.id, stages: PERSON_STAGES, allPersons: true });
        await invalidateInvites({ run, kinds: ['staff', 'reassess'] });
        for (const item of persons) {
          await item.update({ stage: 'pending', status: 'pending', profileCompletionPct: null });
        }
      }
    } else {
      await supersede({ runId: run.id, personId: person.id, stages: plan.personStages });
      if (plan.personStages.includes('reassess_send')) {
        await invalidateInvites({ run, kinds: ['reassess'], personId: person.id });
      }
      // 退回到 answers 时保留员工邀请：与经理退回到 manager_answers 一致，便于同步答卷或按原邀请重发；作废邀请只走「重新回答」
      if (plan.roleStageTarget) {
        await supersede({ runId: run.id, stages: plan.roleStages, allPersons: true });
        await run.update({ stage: plan.roleStageTarget });
      }
    }
    return { run, person };
  };

  /** 可人工指定版本数据的阶段：调上游 AI 接口的自动阶段（不含按人展开的个人报告、发布与写回任务） */
  const isRestorableStage = (scope, stage) => {
    const def = getDef(scope, stage);
    return def.mode === 'auto' && !!def.path && !def.fanOut;
  };

  /**
   * 退回到某阶段并指定该阶段数据，生成新的当前版本后继续执行下游：
   * 不传 output → 用历史版本的数据（restore）；传 output → 用人工修改后的当前版本输出（edit）。
   */
  const applyStageVersion = async ({ tenantId, userId }, { runId, id, output }) => {
    const source = await models.readinessStageData.findOne({ where: { id: String(id), tenantId } });
    if (!source || (runId && String(source.runId) !== String(runId))) {
      throw new Error('阶段数据不存在');
    }
    const edited = output !== undefined;
    const scope = source.personId && PERSON_STAGES.includes(source.stage) ? 'person' : 'role';
    if (!isRestorableStage(scope, source.stage)) {
      throw new Error('该阶段不支持指定版本数据');
    }
    if (source.status !== 'succeeded') {
      throw new Error('只能使用执行成功的版本数据');
    }
    if (edited && !source.isCurrent) {
      throw new Error('只能修改当前版本的输出');
    }
    if (!edited && source.isCurrent) {
      throw new Error('该版本已是当前版本');
    }
    if (edited && (output === null || typeof output !== 'object')) {
      throw new Error('输出须为 JSON 对象或数组');
    }
    const current = await findRun({ tenantId, id: source.runId });
    if (current.status === 'canceled') {
      throw new Error('流程已取消');
    }
    const { run, person } = await resetToStage({ tenantId }, { runId: source.runId, scope, personId: source.personId, stage: source.stage });
    if (person) {
      await person.update({ stage: source.stage });
    } else {
      await run.update({ stage: source.stage });
    }
    const data = await createStageData({
      run,
      personId: person?.id,
      stage: source.stage,
      source: 'manual',
      input: source.input,
      output: edited ? output : source.output,
      status: 'succeeded',
      operatorId: userId,
      origin: { type: edited ? 'edit' : 'restore', fromId: String(source.id), fromVersion: source.version }
    });
    await advanceAfterSuccess(data, data.output);
    return { id: String(data.id), version: data.version };
  };

  /** 重试失败阶段：person_reports 只重跑该人的报告，其它阶段退回到该阶段重跑 */
  const retry = async (auth, { runId, scope = 'role', personId, stage }) => {
    if (stage === 'person_reports' && personId) {
      const run = await findRun({ tenantId: auth.tenantId, id: runId });
      const person = await findPerson({ run, personId });
      await startTask({ run, person, stage, def: getDef('role', 'person_reports') });
      await refreshStatus(run);
      return {};
    }
    return rollback(auth, { runId, scope, personId, stage });
  };

  /**
   * 重新回答：作废当前答卷并回退到发送阶段，再按原邀请收件人自动重发（无需人工再点发送）。
   * manager / staff / reassess 均支持。
   * 收件人优先当前有效邀请；若已被作废（历史退回）则回退到同 kind/person 的历史邀请。
   * 每次重新回答均须传 deadline（前端弹窗让用户设置新有效期），再按需延长项目后发送。
   */
  const reanswer = async ({ tenantId, userId }, { runId, kind, personId, deadline }) => {
    const info = QUESTIONNAIRE_KINDS[kind];
    if (!info) {
      throw new Error('问卷类型不正确');
    }
    const run = await findRun({ tenantId, id: runId });
    let person = null;
    if (kind === 'manager') {
      assertRoleStage(run, info.answersStage);
    } else {
      person = await findPerson({ run, personId });
      if (person.stage !== info.answersStage) {
        throw new Error(`参与人当前阶段为 ${person.stage}，不能重新回答`);
      }
    }

    const inviteWhere = { runId: String(run.id), kind };
    if (kind !== 'manager') {
      inviteWhere.personId = String(personId);
    }
    let invites = await models.readinessInvite.findAll({ where: { ...inviteWhere, isCurrent: true }, order: [['id', 'ASC']] });
    if (!invites.length) {
      // 旧版退回会作废邀请；仍按历史收件人重发，避免流程卡死成 500
      invites = await models.readinessInvite.findAll({ where: inviteWhere, order: [['id', 'DESC']] });
    }
    const seen = new Set();
    const recipients = [];
    for (const invite of invites) {
      const email = String(invite.email || '')
        .trim()
        .toLowerCase();
      if (!email || seen.has(email)) {
        continue;
      }
      seen.add(email);
      recipients.push({ name: invite.name || '', email });
    }
    if (!recipients.length) {
      throw new Error('没有可重新发送的收件人');
    }

    // 员工/补充：参与人邮箱为空时从邀请回填，否则 personIds 发送会找不到有效对象
    if (person) {
      const primary = recipients[0];
      const patch = {};
      if (!String(person.email || '').trim() && primary.email) {
        patch.email = primary.email;
      }
      if (!String(person.name || '').trim() && primary.name) {
        patch.name = primary.name;
      }
      if (Object.keys(patch).length) {
        await person.update(patch);
      }
    }

    // 经理/员工/补充一律须带 deadline；先按用户日期延长项目（若需要），再走 send
    await fastify[options.name].services.readinessSend.ensureProjectSendable({
      tenantId,
      run,
      kind,
      personId: kind === 'manager' ? null : personId,
      deadline
    });

    if (kind === 'manager') {
      await rollback({ tenantId, userId }, { runId, scope: 'role', stage: info.sendStage });
    } else if (kind === 'reassess') {
      await rollback({ tenantId, userId }, { runId, scope: 'person', personId, stage: info.sendStage });
    } else {
      // staff：rollback API 禁止退到 pending；作废 answers 及之后并回到 pending，以便在 await_persons 下重发
      const fromAnswers = PERSON_STAGES.slice(stageIndex('person', 'answers'));
      await supersede({ runId: run.id, personId: person.id, stages: fromAnswers });
      await invalidateInvites({ run, kinds: ['staff'], personId: person.id });
      const plan = rollbackPlan({ scope: 'person', stage: 'answers', runStage: run.stage });
      if (plan.roleStageTarget) {
        await supersede({ runId: run.id, stages: plan.roleStages, allPersons: true });
        await run.update({ stage: plan.roleStageTarget });
      }
      await enterPerson(run, person, 'pending');
    }

    const language = languageForKind(run, kind);
    // manager 按邀请邮箱重发；staff/reassess 按原参与人重发（发送逻辑用 personIds 选对象）
    const sendBody = kind === 'manager' ? { kind, runIds: [String(run.id)], recipients, language, deadline } : { kind, runIds: [String(run.id)], personIds: [String(personId)], language, deadline };
    const result = await fastify[options.name].services.readinessSend.send({ tenantId, userId }, sendBody);
    if (!(result.advanced || []).length) {
      const reason = result.skipped?.[0]?.reason || result.failed?.[0]?.reason || result.advanceFailed?.[0]?.reason || '重新安排问卷失败';
      throw new Error(reason);
    }
    return result;
  };

  Object.assign(fastify[options.name].services, {
    readiness: {
      onTaskSuccess,
      onTaskFailed,
      onTaskCanceled,
      createRun,
      cancel,
      cancelByPosition,
      list,
      detail,
      stageDataDetail,
      confirm,
      updateQuestionnaire,
      questionnaireEditPayload,
      rejectQuestionnaire,
      clearSameVersionConfirmReject,
      unlockConfirmRejectIfResent,
      skipReassessConfirm,
      submitAnswers,
      saveAnswers,
      advanceAnswers,
      reanswer,
      completeSend,
      triggerReports,
      publishPosition,
      enqueuePositionSimilarity,
      rollback,
      applyStageVersion,
      retry,
      findRun,
      findPerson,
      loadPersons,
      questionnaireVersion: currentQuestionnaireVersion,
      confirmQuestionnaire,
      listDigitals,
      ALREADY_CONFIRMED_MESSAGE,
      DATA_EXPIRED_MESSAGE
    }
  });
});
