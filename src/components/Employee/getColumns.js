import React from 'react';
import { PersonCell, ReadinessBar, CompletionRing, ProgressTag } from './PeopleReadinessCells';

const resolvePositionMeta = (item, data = {}) => {
  const positionId = item.options?.position?.id || item.options?.position;
  if (!positionId) {
    return { positionName: null, departmentName: null };
  }
  const position = data.positionEnums?.find(target => String(target.value) === String(positionId));
  const positionName = position?.description || item.options?.position?.name || null;
  if (!position?.tenantOrgId) {
    return { positionName, departmentName: null };
  }
  const org = data.orgEnums?.find(target => String(target.value) === String(position.tenantOrgId));
  return { positionName, departmentName: org?.description || null };
};

const getPeopleReadinessColumns = ({ onDetail, formatMessage, Avatar }) => {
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
      getValueOf: item => {
        const show = (item.lastAssessment === 'assessed' || item.lastAssessment === 'outdated') && item.positionPublished !== false && item.readiness != null && item.readiness !== '';
        return <ReadinessBar value={item.readiness} show={show} />;
      }
    },
    {
      name: 'profileCompletion',
      title: formatMessage({ id: 'employee.peopleReadiness.col.profile' }),
      type: 'other',
      width: 140,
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
    }
  ];
};

const getColumns = ({ onDetail, onPositionDetail, addressRender, formatMessage, withPeopleReadiness, listMode, Avatar }) => {
  if (withPeopleReadiness) {
    return getPeopleReadinessColumns({ onDetail, formatMessage, Avatar });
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
      getValueOf: (item, { context } = {}) => {
        const data = context?.data || {};
        const positionId = item.options?.position?.id || item.options?.position;
        if (!positionId) {
          return null;
        }
        const position = data.positionEnums?.find(target => String(target.value) === String(positionId));
        if (!position?.tenantOrgId) {
          return null;
        }
        const org = data.orgEnums?.find(target => String(target.value) === String(position.tenantOrgId));
        return org?.description;
      }
    },
    {
      name: 'position',
      title: formatMessage({ id: 'employee.position' }),
      renderType: 'main',
      onClick: onPositionDetail,
      getValueOf: (item, { context } = {}) => {
        const data = context?.data || {};
        const position = item.options && data.positionEnums?.find(target => String(target.value) === String(item.options.position));
        return position?.description;
      }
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
