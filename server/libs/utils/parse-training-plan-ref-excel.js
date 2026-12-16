const XLSX = require('xlsx');

const TARGET_FIELDS = ['title', 'summary', 'tags', 'url'];

const cellText = value => {
  if (value == null) {
    return '';
  }
  if (typeof value === 'string') {
    return value.trim();
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value).trim();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return String(value).trim();
};

const splitTags = value => {
  const text = cellText(value);
  if (!text) {
    return [];
  }
  return [
    ...new Set(
      text
        .split(/[,;|/，；、\n\r]+/)
        .map(item => item.trim())
        .filter(Boolean)
    )
  ];
};

/**
 * 读取 Excel：首个非空行作表头，其余为数据行
 * @returns {{ headers: string[], rawRows: Array<Record<string, string>>, sheetName: string }}
 */
const readTrainingPlanRefWorkbook = input => {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(String(input || ''), 'base64');
  if (!buffer.length) {
    throw new Error('请上传培训计划参考 Excel 文件');
  }

  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('Excel 中没有工作表');
  }
  const sheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });

  let headerIndex = -1;
  for (let i = 0; i < matrix.length; i++) {
    const row = matrix[i] || [];
    if (row.some(cell => cellText(cell))) {
      headerIndex = i;
      break;
    }
  }
  if (headerIndex < 0) {
    throw new Error('未找到表头');
  }

  const headerCells = matrix[headerIndex] || [];
  const headers = [];
  const headerIndexByName = new Map();
  headerCells.forEach((cell, index) => {
    const name = cellText(cell);
    if (!name) {
      return;
    }
    // 同名列保留首次出现
    if (!headerIndexByName.has(name)) {
      headers.push(name);
      headerIndexByName.set(name, index);
    }
  });
  if (!headers.length) {
    throw new Error('表头为空');
  }

  const rawRows = [];
  for (let i = headerIndex + 1; i < matrix.length; i++) {
    const raw = matrix[i] || [];
    const record = {};
    let hasValue = false;
    headers.forEach(name => {
      const colIndex = headerIndexByName.get(name);
      const text = cellText(raw[colIndex]);
      record[name] = text;
      if (text) {
        hasValue = true;
      }
    });
    if (!hasValue) {
      continue;
    }
    rawRows.push({
      rowNumber: i + 1,
      cells: record
    });
  }

  if (!rawRows.length) {
    throw new Error('未解析到有效数据行');
  }

  return { headers, rawRows, sheetName };
};

const normalizeMapping = (mapping, headers = []) => {
  const headerSet = new Set((headers || []).map(item => String(item)));
  const next = {
    title: null,
    summary: null,
    tags: [],
    url: null
  };
  if (!mapping || typeof mapping !== 'object') {
    return next;
  }
  const pickHeader = value => {
    const name = cellText(value);
    if (!name) {
      return null;
    }
    if (headers.length && !headerSet.has(name)) {
      return null;
    }
    return name;
  };
  next.title = pickHeader(mapping.title);
  next.summary = pickHeader(mapping.summary);
  next.url = pickHeader(mapping.url);
  const tagHeaders = Array.isArray(mapping.tags) ? mapping.tags : mapping.tags != null ? [mapping.tags] : [];
  next.tags = [...new Set(tagHeaders.map(pickHeader).filter(Boolean))];
  return next;
};

const assertMappingReady = mapping => {
  if (!mapping?.title) {
    throw new Error('未能映射标题列（title），请调整列对应关系');
  }
  if (!mapping?.url) {
    throw new Error('未能映射链接列（url），请调整列对应关系');
  }
};

/**
 * 按 mapping 把原始行映射为业务行
 */
const applyTrainingPlanRefMapping = (rawRows, mapping) => {
  assertMappingReady(mapping);
  const rows = [];
  for (const item of rawRows) {
    const cells = item.cells || {};
    const title = cellText(cells[mapping.title]);
    const url = cellText(cells[mapping.url]);
    const summary = mapping.summary ? cellText(cells[mapping.summary]) : '';
    const tags = [];
    (mapping.tags || []).forEach(header => {
      splitTags(cells[header]).forEach(tag => {
        if (!tags.includes(tag)) {
          tags.push(tag);
        }
      });
    });
    const errors = [];
    if (!title) {
      errors.push('标题不能为空');
    }
    if (!url) {
      errors.push('链接不能为空');
    }
    rows.push({
      rowNumber: item.rowNumber,
      title,
      summary,
      tags,
      url,
      error: errors.length ? errors.join('；') : null
    });
  }
  return rows;
};

module.exports = {
  TARGET_FIELDS,
  readTrainingPlanRefWorkbook,
  normalizeMapping,
  assertMappingReady,
  applyTrainingPlanRefMapping,
  cellText
};
