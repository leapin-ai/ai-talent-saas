import { textOf } from './batchRows';

export const SHEET_ACCEPT = ['.xlsx', '.xls'];

const HEADERS = {
  name: ['姓名', '候选人', '候选人姓名', 'name', 'fullname', 'candidate'],
  phone: ['手机', '手机号', '手机号码', '电话', '联系电话', '联系方式', 'phone', 'phonenumber', 'mobile', 'tel'],
  email: ['邮箱', '电子邮箱', '邮箱地址', '邮件', 'email', 'emailaddress', 'mail']
};
const HEADER_SCAN_ROWS = 10;

const headerKey = value =>
  textOf(value)
    .toLowerCase()
    .replace(/[\s*＊_-]/g, '');

const columnsOf = cells => Object.fromEntries(Object.entries(HEADERS).map(([field, names]) => [field, cells.findIndex(cell => names.includes(headerKey(cell)))]));

/** 表头要有姓名，以及手机或邮箱；找不到时返回 null */
export const listOfMatrix = matrix => {
  const headerIndex = matrix.slice(0, HEADER_SCAN_ROWS).findIndex(cells => {
    const { name, phone, email } = columnsOf(cells);
    return name >= 0 && (phone >= 0 || email >= 0);
  });
  if (headerIndex < 0) {
    return null;
  }
  const columns = columnsOf(matrix[headerIndex]);
  return matrix
    .map((cells, index) => Object.assign({ line: index + 1 }, Object.fromEntries(Object.entries(columns).map(([field, column]) => [field, column < 0 ? '' : textOf(cells[column])]))))
    .slice(headerIndex + 1)
    .filter(({ name, phone, email }) => name || phone || email);
};

export const readSheet = async file => {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return listOfMatrix(XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true, blankrows: true }));
};

export const downloadTemplate = async ({ headers, filename }) => {
  const XLSX = await import('xlsx');
  const sheet = XLSX.utils.aoa_to_sheet([headers]);
  sheet['!cols'] = [{ wch: 16 }, { wch: 20 }, { wch: 30 }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Sheet1');
  XLSX.writeFile(workbook, filename);
};
