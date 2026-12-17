'use strict';

/**
 * 员工 ↔ 租户用户综合匹配（姓名 + 联系方式），供 ensure / 批量自动关联使用。
 * 手机规范化对齐 @kne/fastify-tenant normalizePhone 算法；匹配失败不抛错。
 */

const normalizeName = raw => {
  if (raw == null) {
    return '';
  }
  return String(raw).trim().replace(/\s+/g, ' ');
};

const normalizeEmail = raw => {
  if (raw == null || String(raw).trim() === '') {
    return '';
  }
  return String(raw).trim().toLowerCase();
};

/** 与 tenant phone.normalizePhone 同算法；非法输入返回空串（匹配用，不抛） */
const normalizePhone = raw => {
  if (raw == null || String(raw).trim() === '') {
    return '';
  }
  let s = String(raw).trim().replace(/[\s-]/g, '');
  if (!s) {
    return '';
  }
  try {
    if (s.startsWith('+')) {
      const digits = s.slice(1).replace(/\D/g, '');
      if (!digits) {
        return '';
      }
      if (digits.startsWith('86')) {
        const national = digits.slice(2);
        if (!national) {
          return '';
        }
        return `+86 ${national}`;
      }
      const cc = digits.length > 11 ? digits.slice(0, digits.length - 11) : digits.slice(0, 2);
      const rest = digits.slice(cc.length);
      return `+${cc} ${rest}`;
    }
    let digits = s.replace(/\D/g, '');
    if (digits.startsWith('0086')) {
      digits = digits.slice(4);
    } else if (digits.startsWith('86') && digits.length > 11) {
      digits = digits.slice(2);
    }
    if (digits.startsWith('0') && digits.length > 10) {
      digits = digits.slice(1);
    }
    if (!digits) {
      return '';
    }
    return `+86 ${digits}`;
  } catch (_) {
    return '';
  }
};

const hasContact = ({ email, phone }) => !!(normalizeEmail(email) || normalizePhone(phone));

const namesMatch = (employee, tenantUser) => {
  const userName = normalizeName(tenantUser && tenantUser.name);
  if (!userName) {
    return false;
  }
  if (normalizeName(employee && employee.name) === userName) {
    return true;
  }
  if (normalizeName(employee && employee.nameEn) === userName) {
    return true;
  }
  return false;
};

const contactsMatch = (employee, tenantUser) => {
  const empEmail = normalizeEmail(employee && employee.email);
  const userEmail = normalizeEmail(tenantUser && tenantUser.email);
  if (empEmail && userEmail && empEmail === userEmail) {
    return true;
  }
  const empPhone = normalizePhone(employee && employee.phone);
  const userPhone = normalizePhone(tenantUser && tenantUser.phone);
  if (empPhone && userPhone && empPhone === userPhone) {
    return true;
  }
  return false;
};

/** 姓名命中且（邮箱或手机至少一项命中） */
const matchEmployeeToTenantUser = (employee, tenantUser) => {
  if (!employee || !tenantUser) {
    return false;
  }
  if (!hasContact(tenantUser)) {
    return false;
  }
  return namesMatch(employee, tenantUser) && contactsMatch(employee, tenantUser);
};

module.exports = {
  normalizeName,
  normalizeEmail,
  normalizePhone,
  hasContact,
  namesMatch,
  contactsMatch,
  matchEmployeeToTenantUser
};
