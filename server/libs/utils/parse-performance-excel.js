const XLSX = require('xlsx');

/**
 * 与 ai-interview-flowup project-performance.parsePerformanceExcelFile 保持一致：
 * 模版第 1 行标题、第 2 行表头、其后为数据；
 * 总分列优先；为空或公式未缓存时按模版公式用已填 Q1–Q4 平均。
 */
const normalizeScoreScale = value => {
  const raw = String(value == null ? '100' : value).trim();
  if (raw === '5' || raw === '100') {
    return raw;
  }
  throw new Error('不支持的评分制度，仅支持 5 或 100');
};

const parseTotalScore = (value, scoreScale, rowNumber) => {
  if (value == null || value === '') {
    throw new Error(`第 ${rowNumber} 行缺少绩效总分`);
  }
  const num = Number(value);
  if (Number.isNaN(num)) {
    throw new Error(`第 ${rowNumber} 行绩效总分无效`);
  }
  if (scoreScale === '5') {
    if (num < 1 || num > 5) {
      throw new Error(`第 ${rowNumber} 行绩效总分须在 1–5 之间`);
    }
  } else if (num < 0 || num > 100) {
    throw new Error(`第 ${rowNumber} 行绩效总分须在 0–100 之间`);
  }
  return Math.round(num * 100) / 100;
};

const resolveRowTotalScore = (row, scale, rowNumber) => {
  const raw = row[9];
  const asStr = raw == null ? '' : String(raw).trim();
  const looksLikeFormula = asStr.startsWith('=') || /^IF\(/i.test(asStr) || /^ROUND\(/i.test(asStr);
  if (asStr !== '' && !looksLikeFormula) {
    return parseTotalScore(raw, scale, rowNumber);
  }
  const qs = [row[5], row[6], row[7], row[8]]
    .map(v => (v === '' || v == null ? null : Number(v)))
    .filter(n => n != null && !Number.isNaN(n));
  if (!qs.length) {
    return null;
  }
  const avg = Math.round((qs.reduce((a, b) => a + b, 0) / qs.length) * 100) / 100;
  return parseTotalScore(avg, scale, rowNumber);
};

/**
 * 解析绩效 Excel（与 flowup 模版列一致），返回可直接提交 open-api performance-import 的 rows
 * @param {Buffer|string} input buffer 或 base64
 * @param {string|number} scoreScale 5 | 100
 */
const parsePerformanceExcel = (input, scoreScale) => {
  const scale = normalizeScoreScale(scoreScale);
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(String(input || ''), 'base64');
  if (!buffer.length) {
    throw new Error('请上传绩效 Excel 文件');
  }

  const workbook = XLSX.read(buffer, { type: 'buffer', cellFormula: true });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rawData = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });

  const rows = [];
  const employeeNoSet = new Set();
  for (let i = 1; i < rawData.length; i++) {
    const row = rawData[i];
    if (!row || row.length === 0) {
      continue;
    }
    const firstCell = String(row[0] || '').trim();
    if (!firstCell || firstCell.startsWith('说明') || firstCell.startsWith('Notes')) {
      continue;
    }
    if (firstCell === '工号' || firstCell === 'Employee No.' || /绩效评估|Performance \(/i.test(firstCell)) {
      continue;
    }
    const totalScore = resolveRowTotalScore(row, scale, i + 1);
    if (totalScore == null) {
      continue;
    }
    const employeeNo = firstCell;
    const name = String(row[1] || '').trim();
    const department = String(row[2] || '').trim();
    const position = String(row[3] || '').trim();
    const tenure = String(row[4] || '').trim();
    if (!name && !department) {
      continue;
    }
    if (!employeeNo) {
      throw new Error(`第 ${i + 1} 行缺少工号`);
    }
    if (!name) {
      throw new Error(`第 ${i + 1} 行缺少姓名`);
    }
    if (!department) {
      throw new Error(`第 ${i + 1} 行缺少部门`);
    }
    if (employeeNoSet.has(employeeNo)) {
      throw new Error(`第 ${i + 1} 行工号重复：${employeeNo}`);
    }
    employeeNoSet.add(employeeNo);

    rows.push({
      rowNumber: i + 1,
      employeeNo,
      name,
      department,
      position: position || null,
      tenure: tenure || null,
      periodScores: {
        q1: row[5] === '' || row[5] == null ? null : Number(row[5]),
        q2: row[6] === '' || row[6] == null ? null : Number(row[6]),
        q3: row[7] === '' || row[7] == null ? null : Number(row[7]),
        q4: row[8] === '' || row[8] == null ? null : Number(row[8])
      },
      totalScore
    });
  }

  if (!rows.length) {
    throw new Error('Excel 中没有有效的绩效数据');
  }
  return { rows, scoreScale: scale };
};

module.exports = { parsePerformanceExcel, normalizeScoreScale };
