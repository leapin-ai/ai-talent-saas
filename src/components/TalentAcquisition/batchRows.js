export const DONE_STATUSES = ['invited', 'joined', 'alreadyInvited', 'laterStage', 'screeningFailed'];
const SELECTABLE = ['ready', 'duplicate', 'inJob', 'failed'];
const AUTO_SELECTED = ['ready', 'failed'];
const EMAIL = /^\S+@\S+\.\S+$/;

export const textOf = value => String((value && typeof value === 'object' ? value.phone || value.number || value.value : value) || '').trim();

const CALLING_CODE = /^\+(1|7|2[07]|3[0-469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58]|\d{3})(\d+)$/;

/** 统一成 PhoneNumber(format="string") 的「+86 13800138000」；它靠空格区分区号，连写的号码要先拆开 */
export const phoneText = value => {
  const text = textOf(value);
  const compact = text.replace(/[\s()-]/g, '').replace(/^00/, '+');
  const matched = compact.match(CALLING_CODE);
  if (matched) {
    return `+${matched[1]} ${matched[2]}`;
  }
  const domestic = compact.match(/^(?:86)?(1\d{10})$/);
  return domestic ? `+86 ${domestic[1]}` : text;
};

const phoneKey = value => {
  const digits = textOf(value).replace(/\D/g, '');
  return /^86\d{11}$/.test(digits) ? digits.slice(2) : digits;
};

const samePerson = (a, b) => {
  const email = textOf(a.email).toLowerCase();
  const phone = phoneKey(a.phone);
  return (!!email && email === textOf(b.email).toLowerCase()) || (!!phone && phone === phoneKey(b.phone));
};

export const contactKey = row => `${textOf(row.email)}|${textOf(row.phone)}`;

export const isDone = row => DONE_STATUSES.includes(row.result);

/** 缺什么就返回对应文案 id；为空表示信息完整 */
export const missingOf = row => {
  if (!textOf(row.name)) {
    return textOf(row.phone) || textOf(row.email) ? 'batchNeedName' : 'batchNeedAll';
  }
  if (!textOf(row.phone) && !textOf(row.email)) {
    return 'batchNeedContact';
  }
  return textOf(row.email) && !EMAIL.test(textOf(row.email)) ? 'batchBadEmail' : '';
};

const statusOf = (row, index, rows) => {
  if (isDone(row) || row.result === 'submitting') {
    return row.result;
  }
  if (row.phase !== 'ready') {
    return row.phase;
  }
  if (missingOf(row)) {
    return row.parseError ? 'parseFailed' : 'needInfo';
  }
  if (row.stage === 'archived') {
    return 'archived';
  }
  if (row.result === 'failed') {
    return 'failed';
  }
  if (rows.slice(0, index).some(item => samePerson(row, item))) {
    return 'duplicate';
  }
  return row.stage ? 'inJob' : 'ready';
};

/** 补上每行的状态和勾选；没手动勾选过的按状态给默认值 */
export const viewRows = rows =>
  rows.map((row, index) => {
    const status = statusOf(row, index, rows);
    const selectable = SELECTABLE.includes(status);
    return Object.assign({}, row, { status, selectable, selected: selectable && (row.checked ?? AUTO_SELECTED.includes(status)) });
  });
