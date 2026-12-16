const fp = require('fastify-plugin');
const omit = require('lodash/omit');
const { requestBailianResponsesJson } = require('../utils/llm-runner');
const {
  readTrainingPlanRefWorkbook,
  normalizeMapping,
  assertMappingReady,
  applyTrainingPlanRefMapping
} = require('../utils/parse-training-plan-ref-excel');

const PREVIEW_LIMIT = 100;
const IMPORT_CHUNK = 200;

const normalizeTags = value => {
  if (!Array.isArray(value)) {
    if (value == null || value === '') {
      return [];
    }
    return [
      ...new Set(
        String(value)
          .split(/[,;|/，；、\n\r]+/)
          .map(item => item.trim())
          .filter(Boolean)
      )
    ];
  }
  return [...new Set(value.map(item => String(item || '').trim()).filter(Boolean))];
};

const toPlain = row => (row && typeof row.get === 'function' ? row.get({ plain: true }) : row);

module.exports = fp(async (fastify, options) => {
  const { models } = fastify[options.name];
  const sequelize = fastify.sequelize.instance;
  const { Op, QueryTypes } = fastify.sequelize.Sequelize;

  const keywordWhere = keyword => {
    const like = `%${keyword}%`;
    return {
      [Op.or]: [
        { title: { [Op.iLike]: like } },
        { summary: { [Op.iLike]: like } },
        { url: { [Op.iLike]: like } },
        sequelize.where(sequelize.cast(sequelize.col('tags'), 'text'), { [Op.iLike]: like })
      ]
    };
  };

  const mapHeadersWithLlm = async headers => {
    const system =
      '你是表格列映射助手。只根据 Excel 表头名称，把列映射到目标字段。只返回 JSON 对象，不要 markdown。' +
      '目标字段：title(标题)、summary(简介)、tags(标签，可对应多列)、url(链接)。' +
      '输出格式：{"title":"表头名或null","summary":"表头名或null","tags":["表头名"],"url":"表头名或null"}。' +
      'tags 必须是数组；未匹配到的字段用 null 或空数组。表头名必须与输入完全一致。';
    const user = JSON.stringify({
      headers,
      targetFields: {
        title: '课程/培训标题',
        summary: '简介/描述',
        tags: '分类/标签/Metier 等，可多列',
        url: '学习内容链接 URL'
      }
    });
    const raw = await requestBailianResponsesJson(fastify, { system, user, maxOutputTokens: 1024 });
    return normalizeMapping(raw, headers);
  };

  const list = async (authenticatePayload, { filter = {}, perPage = 20, currentPage = 1 } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!tenantId) {
      throw new Error('租户不能为空');
    }
    const where = { tenantId };
    const keyword = filter.keyword != null ? String(filter.keyword).trim() : '';
    if (keyword) {
      Object.assign(where, keywordWhere(keyword));
    }
    if (filter.tag) {
      const tag = String(filter.tag).trim();
      if (tag) {
        where.tags = { [Op.contains]: [tag] };
      }
    }

    const pageSize = Math.min(Math.max(Number(perPage) || 20, 1), 100);
    const page = Math.max(Number(currentPage) || 1, 1);
    const { count, rows } = await models.trainingPlanRef.findAndCountAll({
      where,
      offset: pageSize * (page - 1),
      limit: pageSize,
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC']
      ]
    });

    return {
      pageData: rows.map(toPlain),
      totalCount: count
    };
  };

  // 该租户已用过的标签（含 Excel 导入的分类），供表单选择
  const tags = async (authenticatePayload, { keyword } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!tenantId) {
      throw new Error('租户不能为空');
    }
    const table = sequelize.getQueryInterface().queryGenerator.quoteTable(models.trainingPlanRef.getTableName());
    const text = keyword != null ? String(keyword).trim() : '';
    const rows = await sequelize.query(
      `SELECT DISTINCT t.tag AS tag
       FROM ${table} r
       CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(r.tags) = 'array' THEN r.tags ELSE '[]'::jsonb END) AS t(tag)
       WHERE r.tenant_id = :tenantId AND r.deleted_at IS NULL${text ? ' AND t.tag ILIKE :like' : ''}
       ORDER BY t.tag
       LIMIT 500`,
      {
        replacements: { tenantId, like: `%${text}%` },
        type: QueryTypes.SELECT
      }
    );
    return rows.map(row => row.tag).filter(Boolean);
  };

  const detail = async (authenticatePayload, { id } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!id) {
      throw new Error('ID不能为空');
    }
    const row = await models.trainingPlanRef.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new Error('未找到培训计划参考');
    }
    return toPlain(row);
  };

  const create = async (authenticatePayload, data = {}) => {
    const { tenantId } = authenticatePayload;
    const title = data.title != null ? String(data.title).trim() : '';
    const url = data.url != null ? String(data.url).trim() : '';
    const summary = data.summary != null ? String(data.summary).trim() : '';
    const tags = normalizeTags(data.tags);
    if (!title) {
      throw new Error('标题不能为空');
    }
    if (!url) {
      throw new Error('链接不能为空');
    }
    const exists = await models.trainingPlanRef.count({ where: { tenantId, url } });
    if (exists > 0) {
      throw new Error('该链接已存在');
    }
    const row = await models.trainingPlanRef.create({
      tenantId,
      title,
      summary,
      tags,
      url
    });
    return toPlain(row);
  };

  const save = async (authenticatePayload, data = {}) => {
    const { tenantId } = authenticatePayload;
    const id = data.id;
    if (!id) {
      throw new Error('ID不能为空');
    }
    const row = await models.trainingPlanRef.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new Error('未找到培训计划参考');
    }
    const patch = omit(data, ['id', 'tenantId', 'createdAt', 'updatedAt', 'deletedAt']);
    if (patch.title != null) {
      patch.title = String(patch.title).trim();
      if (!patch.title) {
        throw new Error('标题不能为空');
      }
    }
    if (patch.url != null) {
      patch.url = String(patch.url).trim();
      if (!patch.url) {
        throw new Error('链接不能为空');
      }
      const dup = await models.trainingPlanRef.count({
        where: {
          tenantId,
          url: patch.url,
          id: { [Op.ne]: id }
        }
      });
      if (dup > 0) {
        throw new Error('该链接已存在');
      }
    }
    if (patch.summary != null) {
      patch.summary = String(patch.summary).trim();
    }
    if (patch.tags != null) {
      patch.tags = normalizeTags(patch.tags);
    }
    await row.update(patch);
    return toPlain(row);
  };

  const remove = async (authenticatePayload, { id } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!id) {
      throw new Error('ID不能为空');
    }
    const row = await models.trainingPlanRef.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new Error('未找到培训计划参考');
    }
    await row.destroy();
    return {};
  };

  const importPreview = async (authenticatePayload, { file, mapping: mappingInput } = {}) => {
    const contentBase64 = file?.contentBase64 || file?.content || file;
    const { headers, rawRows } = readTrainingPlanRefWorkbook(contentBase64);

    let mapping;
    let mappingSource = 'manual';
    if (mappingInput && typeof mappingInput === 'object') {
      mapping = normalizeMapping(mappingInput, headers);
      mappingSource = 'manual';
    } else {
      mapping = await mapHeadersWithLlm(headers);
      mappingSource = 'llm';
    }
    assertMappingReady(mapping);

    const rows = applyTrainingPlanRefMapping(rawRows, mapping);
    const previewRows = rows.slice(0, PREVIEW_LIMIT);
    return {
      headers,
      mapping,
      mappingSource,
      total: rows.length,
      previewLimit: PREVIEW_LIMIT,
      previewRows,
      validCount: rows.filter(row => !row.error).length,
      errorCount: rows.filter(row => !!row.error).length
    };
  };

  const importBatch = async (authenticatePayload, { file, mapping: mappingInput } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!tenantId) {
      throw new Error('租户不能为空');
    }
    const contentBase64 = file?.contentBase64 || file?.content || file;
    const { headers, rawRows } = readTrainingPlanRefWorkbook(contentBase64);
    const mapping = normalizeMapping(mappingInput, headers);
    assertMappingReady(mapping);

    const rows = applyTrainingPlanRefMapping(rawRows, mapping);
    const created = [];
    const skipped = [];
    const errors = [];

    const validRows = [];
    for (const row of rows) {
      if (row.error) {
        errors.push({
          rowNumber: row.rowNumber,
          title: row.title,
          url: row.url,
          reason: row.error
        });
        continue;
      }
      validRows.push(row);
    }

    const urls = [...new Set(validRows.map(row => row.url).filter(Boolean))];
    const existing = urls.length
      ? await models.trainingPlanRef.findAll({
          where: { tenantId, url: { [Op.in]: urls } },
          attributes: ['url']
        })
      : [];
    const existingUrlSet = new Set(existing.map(item => String(item.url)));

    const toCreate = [];
    const seenInBatch = new Set();
    for (const row of validRows) {
      if (existingUrlSet.has(row.url) || seenInBatch.has(row.url)) {
        skipped.push({
          rowNumber: row.rowNumber,
          title: row.title,
          url: row.url,
          reason: '链接已存在，已跳过'
        });
        continue;
      }
      seenInBatch.add(row.url);
      toCreate.push({
        tenantId,
        title: row.title,
        summary: row.summary || '',
        tags: Array.isArray(row.tags) ? row.tags : [],
        url: row.url,
        _rowNumber: row.rowNumber
      });
    }

    for (let i = 0; i < toCreate.length; i += IMPORT_CHUNK) {
      const chunk = toCreate.slice(i, i + IMPORT_CHUNK);
      try {
        const inserted = await models.trainingPlanRef.bulkCreate(
          chunk.map(item => omit(item, ['_rowNumber'])),
          { returning: true }
        );
        inserted.forEach((row, index) => {
          const source = chunk[index];
          created.push({
            rowNumber: source._rowNumber,
            id: String(row.id),
            title: row.title,
            url: row.url
          });
        });
      } catch (e) {
        for (const item of chunk) {
          try {
            const row = await models.trainingPlanRef.create(omit(item, ['_rowNumber']));
            created.push({
              rowNumber: item._rowNumber,
              id: String(row.id),
              title: row.title,
              url: row.url
            });
          } catch (err) {
            const msg = err.message || '创建失败';
            if (/unique|duplicate|已存在/i.test(msg)) {
              skipped.push({
                rowNumber: item._rowNumber,
                title: item.title,
                url: item.url,
                reason: '链接已存在，已跳过'
              });
            } else {
              errors.push({
                rowNumber: item._rowNumber,
                title: item.title,
                url: item.url,
                reason: msg
              });
            }
          }
        }
      }
    }

    return {
      createdCount: created.length,
      skippedCount: skipped.length,
      errorCount: errors.length,
      created,
      skipped,
      errors
    };
  };

  Object.assign(fastify[options.name].services, {
    trainingPlanRef: {
      list,
      tags,
      detail,
      create,
      save,
      remove,
      importPreview,
      importBatch
    }
  });
});
