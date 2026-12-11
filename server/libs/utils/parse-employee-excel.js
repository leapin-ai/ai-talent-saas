const XLSX = require('xlsx');

const HEADER_ALIASES = {
  name: ['姓名', '姓名*', 'name', '员工姓名'],
  nameEn: ['英文名', '姓名(英文)', '姓名（英文）', 'nameen', 'english name', 'name (english)'],
  email: ['邮箱', '邮箱地址', 'email', 'e-mail'],
  phone: ['手机', '手机号', '电话', '电话号码', 'phone', 'mobile'],
  gender: ['性别', 'gender'],
  status: ['状态', '在职状态', 'status'],
  department: ['部门', '所属部门', 'department', 'org', '组织'],
  position: ['岗位', '职位', 'position', 'role'],
  hireDate: ['入职日期', '入职时间', 'hire date', 'hiredate', '入职']
};

const STATUS_MAP = {
  ACTIVE: 'ACTIVE',
  在职: 'ACTIVE',
  RESIGN: 'RESIGN',
  离职: 'RESIGN',
  RESIGNED: 'RESIGN',
  STOP_SALARY: 'STOP_SALARY',
  停薪留职: 'STOP_SALARY',
  RETIRE: 'RETIRE',
  退休: 'RETIRE',
  RETIRED: 'RETIRE',
  INTERN: 'INTERN',
  实习: 'INTERN',
  PRE_EMPLOYEE: 'PRE_EMPLOYEE',
  预入职: 'PRE_EMPLOYEE'
};

const GENDER_MAP = {
  M: 'M',
  男: 'M',
  MALE: 'M',
  F: 'F',
  女: 'F',
  FEMALE: 'F',
  N: 'N',
  未知: 'N',
  UNKNOWN: 'N'
};

const TEMPLATE_BY_LOCALE = {
  'zh-CN': {
    headers: ['姓名*', '英文名', '邮箱', '手机', '性别', '状态', '部门', '岗位', '入职日期'],
    note: [
      '填写说明：',
      '1. 姓名必填；邮箱与手机至少填一项。',
      '2. 性别填 男/女 或 M/F；状态填 ACTIVE/在职、RESIGN/离职 等，默认为在职。',
      '3. 部门、岗位可选；请与系统名称一致（部门可用「上级 / 下级」完整路径）。匹配不到或同名歧义则留空。入职日期 YYYY-MM-DD。'
    ].join('\n'),
    sample: ['张三', 'San Zhang', 'zhangsan@example.com', '13800000000', '男', '在职', '示例部门', '示例岗位', '2024-01-01'],
    sheetName: '员工导入',
    filename: 'employee-import-template-zh-CN.xlsx'
  },
  'en-US': {
    headers: ['Name*', 'Name (English)', 'Email', 'Phone', 'Gender', 'Status', 'Department', 'Position', 'Hire Date'],
    note: [
      'Instructions:',
      '1. Name is required; provide at least Email or Phone.',
      '2. Gender: Male/Female or M/F. Status: ACTIVE/Active, RESIGN/Resigned, etc. Default ACTIVE.',
      '3. Department and Position are optional; names must match the system (department may use full path like "Parent / Child"). Unmatched or ambiguous names are left empty. Hire Date: YYYY-MM-DD.'
    ].join('\n'),
    sample: ['Zhang San', 'San Zhang', 'zhangsan@example.com', '13800000000', 'Male', 'Active', 'Sample Department', 'Sample Position', '2024-01-01'],
    sheetName: 'Employee Import',
    filename: 'employee-import-template-en-US.xlsx'
  }
};

const normalizeLocale = locale => {
  const raw = String(locale || '').trim();
  if (!raw) {
    return 'zh-CN';
  }
  if (raw.toLowerCase().startsWith('en')) {
    return 'en-US';
  }
  return 'zh-CN';
};

const normalizeHeader = value =>
  String(value == null ? '' : value)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\*+$/, '');

const cellText = value => {
  if (value == null) {
    return '';
  }
  return String(value).trim();
};

const mapHeaderIndex = headerRow => {
  const indexMap = {};
  (headerRow || []).forEach((cell, index) => {
    const normalized = normalizeHeader(cell);
    if (!normalized) {
      return;
    }
    Object.keys(HEADER_ALIASES).forEach(key => {
      if (indexMap[key] != null) {
        return;
      }
      const hit = HEADER_ALIASES[key].some(alias => normalizeHeader(alias) === normalized);
      if (hit) {
        indexMap[key] = index;
      }
    });
  });
  return indexMap;
};

const findHeaderRowIndex = rawData => {
  for (let i = 0; i < Math.min(rawData.length, 10); i++) {
    const map = mapHeaderIndex(rawData[i]);
    if (map.name != null) {
      return i;
    }
  }
  return -1;
};

const parseHireDate = value => {
  if (value == null || value === '') {
    return null;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) {
      return null;
    }
    const date = new Date(Date.UTC(parsed.y, parsed.m - 1, parsed.d));
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  const text = cellText(value);
  if (!text) {
    return null;
  }
  const normalized = text.replace(/\./g, '-').replace(/\//g, '-');
  const match = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const mapGender = value => {
  const text = cellText(value);
  if (!text) {
    return null;
  }
  return GENDER_MAP[text.toUpperCase()] || GENDER_MAP[text] || null;
};

const mapStatus = value => {
  const text = cellText(value);
  if (!text) {
    return 'ACTIVE';
  }
  return STATUS_MAP[text.toUpperCase()] || STATUS_MAP[text] || null;
};

const isEmailLike = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/**
 * 生成员工导入模板（按系统语言）
 * @param {string} [locale]
 * @returns {{ buffer: Buffer, filename: string }}
 */
const buildEmployeeImportTemplate = (locale) => {
  const lang = normalizeLocale(locale);
  const tpl = TEMPLATE_BY_LOCALE[lang] || TEMPLATE_BY_LOCALE['zh-CN'];
  const sheet = XLSX.utils.aoa_to_sheet([[tpl.note], tpl.headers, tpl.sample]);
  sheet['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: tpl.headers.length - 1 } }];
  sheet['!cols'] = tpl.headers.map(() => ({ wch: 18 }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, tpl.sheetName);
  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  return {
    buffer,
    filename: tpl.filename
  };
};

/**
 * 解析员工导入 Excel
 * @param {Buffer|string} input
 * @returns {{ rows: Array<object> }}
 */
const parseEmployeeExcel = input => {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(String(input || ''), 'base64');
  if (!buffer.length) {
    throw new Error('请上传员工 Excel 文件');
  }

  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rawData = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
  const headerIndex = findHeaderRowIndex(rawData);
  if (headerIndex < 0) {
    throw new Error('未找到表头，请使用模板（需包含「姓名」列）');
  }

  const indexMap = mapHeaderIndex(rawData[headerIndex]);
  const rows = [];

  for (let i = headerIndex + 1; i < rawData.length; i++) {
    const raw = rawData[i] || [];
    const pick = key => (indexMap[key] == null ? '' : raw[indexMap[key]]);
    const name = cellText(pick('name'));
    const nameEn = cellText(pick('nameEn'));
    const email = cellText(pick('email'));
    const phone = cellText(pick('phone'));
    const department = cellText(pick('department'));
    const position = cellText(pick('position'));
    const genderRaw = cellText(pick('gender'));
    const statusRaw = cellText(pick('status'));
    const hireDateRaw = pick('hireDate');

    if (!name && !email && !phone && !department && !position && !genderRaw && !statusRaw && !nameEn) {
      continue;
    }

    const rowNumber = i + 1;
    const errors = [];
    if (!name) {
      errors.push('姓名不能为空');
    }
    if (!email && !phone) {
      errors.push('邮箱与手机至少填一项');
    }
    if (email && !isEmailLike(email)) {
      errors.push('邮箱格式无效');
    }
    const gender = genderRaw ? mapGender(genderRaw) : null;
    if (genderRaw && !gender) {
      errors.push('性别仅支持 男/女 或 M/F');
    }
    const status = mapStatus(statusRaw);
    if (statusRaw && !status) {
      errors.push('状态无效');
    }
    let hireDate = null;
    if (hireDateRaw !== '' && hireDateRaw != null) {
      hireDate = parseHireDate(hireDateRaw);
      if (!hireDate) {
        errors.push('入职日期格式无效');
      }
    }

    rows.push({
      rowNumber,
      name,
      nameEn,
      email,
      phone,
      gender,
      status: status || 'ACTIVE',
      department,
      position,
      hireDate,
      error: errors.length ? errors.join('；') : null
    });
  }

  if (!rows.length) {
    throw new Error('未解析到有效员工数据');
  }

  return { rows };
};

module.exports = {
  buildEmployeeImportTemplate,
  parseEmployeeExcel
};
