const XLSX = require('xlsx');
const { normalizeScoreScale } = require('./parse-performance-excel');

const TEMPLATE_COPY = {
  'zh-CN': {
    sheetName: scale => (scale === '5' ? '绩效评估表（5分制）' : '绩效评估表（100分制）'),
    headers: ['工号', '姓名', '部门', '职位', '工龄', '2021年Q1', '2021年Q2', '2021年Q3', '2021年Q4', '绩效总分(平均分）'],
    notes: scale => [
      '说明：',
      '1. 工号、姓名、部门必填，否则无法匹配/导入相应员工的绩效',
      '2. 请填写最后一列「绩效总分」后再上传；也可只填 Q1–Q4，总分列已用公式自动计算平均分（可手动覆盖）',
      '3. 未填写绩效总分（且季度分也为空）的行不导入',
      scale === '5'
        ? '4.评估表采用5分量表制，其中1分代表不合格，2分代表需要改善，3分代表合格，4分良好，5分优秀'
        : '4.评估表采100分量表制，其中50分以下（不含50分）代表不合格；50-60分(不含60分）需要改善；60-80分（含80分）合格；80-90分（不含90分）良好；90分以上优秀'
    ],
    filename: scale => (scale === '5' ? '绩效模版-5分制.xlsx' : '绩效模版-100分制.xlsx')
  },
  'en-US': {
    sheetName: scale => (scale === '5' ? 'Performance (5-point)' : 'Performance (100-point)'),
    headers: [
      'Employee No.',
      'Name',
      'Department',
      'Position',
      'Years of Service',
      '2021 Q1',
      '2021 Q2',
      '2021 Q3',
      '2021 Q4',
      'Total Score (Average)'
    ],
    notes: scale => [
      'Notes:',
      '1. Employee No., Name and Department are required.',
      '2. Fill the last Total Score column before upload. You may fill Q1–Q4 only; the Total Score column uses a formula to average them (you can override it).',
      '3. Rows without a total score (and without quarter scores) are not imported.',
      scale === '5'
        ? '4. The form uses a 5-point scale: 1 = Unsatisfactory, 2 = Needs Improvement, 3 = Qualified, 4 = Good, 5 = Excellent.'
        : '4. The form uses a 100-point scale: below 50 = Unsatisfactory; 50–60 (excl. 60) = Needs Improvement; 60–80 (incl. 80) = Qualified; 80–90 (excl. 90) = Good; 90+ = Excellent.'
    ],
    filename: scale => (scale === '5' ? 'performance-template-5.xlsx' : 'performance-template-100.xlsx')
  }
};

const resolveLocale = locale => {
  const raw = String(locale || '')
    .toLowerCase()
    .trim();
  return raw.startsWith('zh') ? 'zh-CN' : 'en-US';
};

/** 从盘点组织树 org 节点构建 organizationId → 部门路径 */
const buildOrgPathMap = orgs => {
  const byId = new Map(
    (orgs || []).map(org => {
      const id = String(org.organizationId != null ? org.organizationId : org.id);
      return [id, org];
    })
  );
  const pathCache = new Map();
  const parentIdOf = org => {
    if (org == null || org.parentId == null || org.parentId === '') {
      return null;
    }
    const raw = String(org.parentId);
    // org 树节点 parentId 可能带 org: 前缀
    const stripped = raw.replace(/^org:/, '');
    return byId.has(stripped) ? stripped : byId.has(raw) ? raw : stripped;
  };
  const getPath = orgId => {
    if (orgId == null || orgId === '') {
      return '';
    }
    const key = String(orgId);
    if (pathCache.has(key)) {
      return pathCache.get(key);
    }
    const parts = [];
    let current = byId.get(key);
    const guard = new Set();
    while (current && !guard.has(String(current.organizationId || current.id))) {
      const id = String(current.organizationId != null ? current.organizationId : current.id);
      guard.add(id);
      parts.unshift(current.name);
      const parentKey = parentIdOf(current);
      current = parentKey ? byId.get(parentKey) : null;
    }
    const path = parts.filter(Boolean).join('/');
    pathCache.set(key, path);
    return path;
  };
  return getPath;
};

/**
 * 生成绩效上传模版 xlsx（与 flowup 列一致）
 * @param {{ scale?: string, locale?: string, members?: Array, getPath?: Function, blankDataRows?: number }} options
 * @returns {{ contentBase64: string, filename: string }}
 */
const buildPerformanceTemplate = ({ scale, locale, members = [], getPath, blankDataRows = 10 } = {}) => {
  const resolvedScale = normalizeScoreScale(scale == null || String(scale).trim() === '' ? '100' : scale);
  const lang = resolveLocale(locale);
  const copy = TEMPLATE_COPY[lang];
  const aoa = [[copy.sheetName(resolvedScale)], copy.headers];
  const resolveDept = member => {
    if (typeof getPath === 'function' && member.organizationId != null) {
      return getPath(member.organizationId) || member.department || '';
    }
    return member.department || '';
  };

  if (members.length) {
    members.forEach(member => {
      aoa.push([
        member.employeeNo || '',
        member.name || '',
        resolveDept(member),
        member.position || '',
        member.tenure || '',
        '',
        '',
        '',
        '',
        ''
      ]);
    });
  } else {
    for (let i = 0; i < blankDataRows; i++) {
      aoa.push(['', '', '', '', '', '', '', '', '', '']);
    }
  }

  const dataRowCount = members.length || blankDataRows;
  aoa.push([]);
  copy.notes(resolvedScale).forEach(line => aoa.push([line]));

  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  for (let i = 0; i < dataRowCount; i++) {
    const excelRow = 3 + i;
    sheet[XLSX.utils.encode_cell({ r: 2 + i, c: 9 })] = {
      t: 'n',
      f: `IF(COUNT(F${excelRow}:I${excelRow})=0,"",ROUND(AVERAGE(F${excelRow}:I${excelRow}),2))`
    };
  }
  XLSX.utils.book_append_sheet(workbook, sheet, copy.sheetName(resolvedScale).slice(0, 31));
  const file = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  return {
    contentBase64: Buffer.from(file).toString('base64'),
    filename: copy.filename(resolvedScale)
  };
};

module.exports = {
  buildPerformanceTemplate,
  buildOrgPathMap,
  resolveLocale,
  TEMPLATE_COPY
};
