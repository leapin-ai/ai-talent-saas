import React from 'react';
import HintMark from '../../commons/HintMark';
import { PersonCell, ReadinessBar, CompletionRing, ProgressTag } from './PeopleReadinessCells';

const resolvePositionId = item => {
  const raw = item?.options?.position;
  if (raw == null || raw === '') {
    return null;
  }
  if (typeof raw === 'object') {
    return raw.id != null && raw.id !== '' ? raw.id : null;
  }
  return raw;
};

const resolveDepartmentName = (item, data = {}) => {
  const positionId = resolvePositionId(item);
  if (positionId) {
    const position = data.positionEnums?.find(target => String(target.value) === String(positionId));
    if (position?.tenantOrgId) {
      const org = data.orgEnums?.find(target => String(target.value) === String(position.tenantOrgId));
      if (org?.description) {
        return org.description;
      }
    }
  }
  // 无岗位或岗位未挂部门时，回退员工 tenantOrgIds（Excel 仅填部门时依赖此路径）
  const orgIds = Array.isArray(item.tenantOrgIds) ? item.tenantOrgIds : item.tenantOrgIds ? [item.tenantOrgIds] : [];
  const firstOrgId = orgIds.map(id => (typeof id === 'object' ? id.id || id.value : id)).find(id => id != null && id !== '');
  if (!firstOrgId) {
    return null;
  }
  const org = data.orgEnums?.find(target => String(target.value) === String(firstOrgId));
  return org?.description || null;
};

const resolvePositionMeta = (item, data = {}) => {
  const positionId = resolvePositionId(item);
  if (!positionId) {
    return { positionName: null, departmentName: resolveDepartmentName(item, data) };
  }
  const position = data.positionEnums?.find(target => String(target.value) === String(positionId));
  const positionName = position?.description || item.options?.position?.name || null;
  return { positionName, departmentName: resolveDepartmentName(item, data) };
};

const renderManagerName = (item, onFilterByManagerId) => {
  const name = item?.managerName;
  const managerId = item?.managerEmployeeId;
  if (!name) {
    return '-';
  }
  if (!managerId || typeof onFilterByManagerId !== 'function') {
    return name;
  }
  return (
    <a
      href={`#employee-${managerId}`}
      onClick={e => {
        e.preventDefault();
        e.stopPropagation();
        onFilterByManagerId({ id: String(managerId), name });
      }}
    >
      {name}
    </a>
  );
};

const getPeopleReadinessColumns = ({ onDetail, onFilterByManagerId, formatMessage, Avatar }) => {
  return [
    {
      name: 'person',
      title: formatMessage({ id: 'employee.peopleReadiness.col.name' }),
      type: 'other',
      width: 220,
      getValueOf: (item, { context } = {}) => {
        const { positionName, departmentName } = resolvePositionMeta(item, context?.data || {});
        const subtitle = [positionName, departmentName].filter(Boolean).join(' · ');
        return <PersonCell Avatar={Avatar} item={item} subtitle={subtitle || null} onOpen={row => onDetail && onDetail({ colItem: row })} />;
      }
    },
    {
      name: 'readiness',
      title: formatMessage({ id: 'employee.peopleReadiness.col.readiness' }),
      type: 'other',
      sort: true,
      getValueOf: item => {
        const show = (item.lastAssessment === 'assessed' || item.lastAssessment === 'outdated') && item.positionPublished !== false && item.readiness != null && item.readiness !== '';
        return <ReadinessBar value={item.readiness} show={show} />;
      }
    },
    {
      name: 'profileCompletion',
      title: (
        <span>
          {formatMessage({ id: 'employee.peopleReadiness.col.profile' })}
          <HintMark title={formatMessage({ id: 'employee.peopleReadiness.col.profileTip' })} />
        </span>
      ),
      type: 'other',
      width: 140,
      sort: true,
      getValueOf: item => {
        const show = item.lastAssessment !== 'never' && item.lastAssessment !== 'inProgress';
        return <CompletionRing value={item.profileCompletionPercent} show={show} />;
      }
    },
    {
      name: 'progress',
      title: formatMessage({ id: 'employee.peopleReadiness.col.progress' }),
      type: 'other',
      width: 120,
      getValueOf: item => <ProgressTag item={item} />
    },
    {
      name: 'readinessUpdatedAt',
      title: formatMessage({ id: 'employee.peopleReadiness.col.updatedAt' }),
      format: 'datetime',
      width: 180,
      sort: true
    },
    {
      name: 'managerName',
      title: formatMessage({ id: 'employee.managerName' }),
      type: 'other',
      width: 140,
      // 战略员工列表默认不展示，可在列设置中打开
      hidden: true,
      getValueOf: item => renderManagerName(item, onFilterByManagerId)
    }
  ];
};

const getColumns = ({ onDetail, onPositionDetail, onFilterByManagerId, addressRender, formatMessage, withPeopleReadiness, listMode, Avatar }) => {
  if (withPeopleReadiness) {
    return getPeopleReadinessColumns({ onDetail, onFilterByManagerId, formatMessage, Avatar });
  }

  const isMarket = listMode === 'market';

  return [
    {
      name: 'avatar',
      title: formatMessage({ id: 'employee.avatar' }),
      renderType: 'avatar',
      getValueOf: item => Object.assign({}, { gender: item.gender || 'M' }, { id: item.avatar })
    },
    {
      name: 'name',
      title: formatMessage({ id: 'employee.name' }),
      renderType: 'main',
      onClick: onDetail
    },
    {
      name: 'department',
      title: formatMessage({ id: 'employee.department' }),
      getValueOf: (item, { context } = {}) => resolveDepartmentName(item, context?.data || {})
    },
    {
      name: 'position',
      title: formatMessage({ id: 'employee.position' }),
      renderType: 'main',
      onClick: onPositionDetail,
      getValueOf: (item, { context } = {}) => {
        const data = context?.data || {};
        const positionId = resolvePositionId(item);
        if (!positionId) {
          return item.options?.position?.name || null;
        }
        const position = data.positionEnums?.find(target => String(target.value) === String(positionId));
        return position?.description || item.options?.position?.name || null;
      }
    },
    {
      name: 'managerName',
      title: formatMessage({ id: 'employee.managerName' }),
      type: 'other',
      getValueOf: item => renderManagerName(item, onFilterByManagerId)
    },
    {
      name: 'status',
      title: formatMessage({ id: 'employee.status' }),
      renderType: 'enum',
      moduleName: 'employeeStatus',
      hidden: !isMarket,
      getValueOf: item => item.status && { moduleName: 'employeeStatus', name: item.status }
    },
    {
      name: 'gender',
      title: formatMessage({ id: 'employee.gender' }),
      renderType: 'enum',
      moduleName: 'gender',
      hidden: true,
      getValueOf: item => item.gender && { moduleName: 'gender', name: item.gender }
    },
    {
      name: 'email',
      title: formatMessage({ id: 'employee.email' }),
      hidden: !isMarket
    },
    {
      name: 'phone',
      title: formatMessage({ id: 'employee.phone' }),
      hidden: !isMarket
    },
    {
      name: 'college',
      title: formatMessage({ id: 'employee.college' }),
      hidden: true
    },
    {
      name: 'degree',
      title: formatMessage({ id: 'employee.degree' }),
      renderType: 'enum',
      moduleName: 'degreeEnum',
      hidden: true,
      getValueOf: item => item.degree != null && item.degree !== '' && { moduleName: 'degreeEnum', name: item.degree }
    },
    {
      name: 'city',
      title: formatMessage({ id: 'employee.city' }),
      hidden: true,
      getValueOf: item => (item.city ? addressRender(item.city) : null)
    },
    {
      name: 'workLocation',
      title: formatMessage({ id: 'employee.workLocation' }),
      hidden: true,
      getValueOf: item => (item.options?.workLocation ? addressRender(item.options.workLocation) : null)
    },
    {
      name: 'hireDate',
      title: formatMessage({ id: 'employee.hireDate' }),
      format: 'date',
      hidden: !isMarket
    },
    {
      name: 'description',
      title: formatMessage({ id: 'employee.description' }),
      renderType: 'description',
      ellipsis: true,
      hidden: true
    }
  ];
};

export default getColumns;
