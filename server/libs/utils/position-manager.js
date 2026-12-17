const text = value => (value == null ? '' : String(value).trim());

const asOptions = options => (options && typeof options === 'object' && !Array.isArray(options) ? options : {});

/** 从岗位 options 读出已落库的经理 */
const positionManagerFromOptions = options => {
  const data = asOptions(options);
  const employeeId = data.managerEmployeeId != null && data.managerEmployeeId !== '' ? String(data.managerEmployeeId) : '';
  return {
    name: text(data.managerName || data.manager),
    email: text(data.managerEmail),
    employeeId,
    participated: data.managerParticipated === true
  };
};

/** 注入入参是否带了可落库的经理身份 */
const hasManagerIdentity = manager => {
  if (!manager || typeof manager !== 'object' || Array.isArray(manager)) {
    return false;
  }
  const employeeId = manager.employeeId != null && manager.employeeId !== '' ? String(manager.employeeId) : '';
  return Boolean(text(manager.name) || text(manager.email) || employeeId);
};

/** 注入的参与经理覆盖 options 里的旧经理，并标为已参与 */
const nextParticipatingManagerOptions = (options, manager) => {
  const name = text(manager?.name);
  const email = text(manager?.email);
  const employeeId = manager?.employeeId != null && manager.employeeId !== '' ? String(manager.employeeId) : '';
  return Object.assign({}, asOptions(options), {
    managerName: name,
    managerEmail: email,
    managerEmployeeId: employeeId || null,
    managerParticipated: true
  });
};

/**
 * 注入写过参与经理时，经理条用这个人，状态为已参与。
 * 姓名可从员工档案补；只有邮箱时用邮箱当展示名。
 */
const explicitParticipatingManager = (options, employees = []) => {
  const manager = positionManagerFromOptions(options);
  if (!manager.participated || (!manager.name && !manager.email && !manager.employeeId)) {
    return null;
  }
  let name = manager.name;
  let email = manager.email;
  const employeeId = manager.employeeId;
  if (employeeId) {
    const matched = employees.find(item => item && String(item.id) === employeeId);
    if (matched) {
      if (!name) {
        name = text(matched.name || matched.nameEn);
      }
      if (!email) {
        email = text(matched.email);
      }
    }
  }
  if (!name && email) {
    name = email;
  }
  if (!name) {
    return null;
  }
  return {
    name,
    employeeId: employeeId || null,
    status: 'done'
  };
};

module.exports = {
  positionManagerFromOptions,
  hasManagerIdentity,
  nextParticipatingManagerOptions,
  explicitParticipatingManager
};
