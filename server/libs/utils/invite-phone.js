/** 面试开放接口用 libphonenumber 校验，不传默认国家；国内 11 位需补成「+86 号码」 */
const pickPhoneText = phone => {
  if (phone == null || phone === '') {
    return '';
  }
  if (typeof phone === 'object') {
    const number = phone.number ?? phone.phone ?? phone.value;
    if (number == null || String(number).trim() === '') {
      return '';
    }
    const national = String(number).trim();
    const code = phone.code ?? phone.countryCallingCode;
    if (code != null && String(code).trim() !== '') {
      return `+${String(code).replace(/^\+/, '').trim()} ${national}`;
    }
    return national;
  }
  return String(phone).trim();
};

const normalizeInvitePhone = phone => {
  const raw = pickPhoneText(phone);
  if (!raw) {
    return '';
  }
  const spaced = raw.match(/^\+(\d+)\s+(\d+)$/);
  if (spaced) {
    return `+${spaced[1]} ${spaced[2]}`;
  }
  const digits = raw.replace(/\D/g, '');
  if (!digits) {
    return raw;
  }
  if (/^86\d{11}$/.test(digits)) {
    return `+86 ${digits.slice(2)}`;
  }
  // 无 + 的纯国内 11 位才补 +86；已带 + 的国际号保持原样
  if (!raw.startsWith('+') && /^1\d{10}$/.test(digits)) {
    return `+86 ${digits}`;
  }
  return raw;
};

const isInvitePhoneReady = phone => {
  const value = normalizeInvitePhone(phone);
  return /^\+\d{1,4}\s+\d{6,14}$/.test(value) || /^\+[1-9]\d{9,14}$/.test(value);
};

module.exports = {
  normalizeInvitePhone,
  isInvitePhoneReady
};
