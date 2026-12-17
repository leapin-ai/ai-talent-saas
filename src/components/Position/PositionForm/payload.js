export const BASIC_FIELD_NAMES = ['name', 'tenantOrgId', 'language', 'locationType', 'location', 'capacity', 'salary'];

export const DETAILS_FIELD_NAMES = ['tenantOrgId', 'language', 'locationType', 'location', 'capacity', 'salary'];

export const CONTENT_FIELD_NAMES = ['description', 'requirement', 'developmentGoal'];

const normalizeTenantOrgIdForApi = value => {
  if (value == null || value === '') {
    return value;
  }
  if (typeof value === 'object' && value.id != null) {
    return value.id;
  }
  return value;
};

export const pickDetailsPayload = src => {
  const s = src || {};
  return {
    tenantOrgId: s.tenantOrgId,
    language: s.language,
    locationType: s.locationType,
    location: s.location,
    capacity: s.capacity,
    salary: s.salary
  };
};

export const pickBasicPayload = src => {
  const s = src || {};
  return {
    name: s.name,
    tenantOrgId: normalizeTenantOrgIdForApi(s.tenantOrgId),
    language: s.language,
    locationType: s.locationType,
    location: s.location,
    capacity: s.capacity,
    salary: s.salary
  };
};

export const pickContentPayload = src => {
  const s = src || {};
  return {
    description: s.description,
    requirement: s.requirement,
    developmentGoal: s.developmentGoal
  };
};

export const pickEditablePayload = src => Object.assign(pickBasicPayload(src), pickContentPayload(src));

const normalizeSuggestedRoleIds = value => {
  if (value == null || value === '') {
    return [];
  }
  const list = Array.isArray(value) ? value : [value];
  return [
    ...new Set(
      list
        .map(item => {
          if (item == null || item === '') {
            return '';
          }
          if (typeof item === 'object') {
            return item.id != null ? String(item.id) : item.value != null ? String(item.value) : '';
          }
          return String(item);
        })
        .filter(Boolean)
    )
  ];
};

/** 提交 save/create 前把表单对象字段转成接口字段 */
export const toSavePayload = src => {
  const payload = pickEditablePayload(src);
  if (payload.capacity != null && typeof payload.capacity === 'object') {
    payload.capacity = payload.capacity.id ?? payload.capacity.value ?? '';
  }
  const s = src || {};
  const suggestedRaw = s['options.suggestedRoleIds'] ?? s.options?.suggestedRoleIds;
  if (suggestedRaw !== undefined) {
    const suggestedRoleIds = normalizeSuggestedRoleIds(suggestedRaw);
    payload.options = Object.assign({}, typeof s.options === 'object' && s.options ? s.options : {}, {
      suggestedRoleIds
    });
  }
  return payload;
};

export const pickBasicFormData = src => pickBasicPayload(src);

export const pickDetailsFormData = src => pickDetailsPayload(src);
