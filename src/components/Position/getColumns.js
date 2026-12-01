import React from 'react';
import ChangeMagnitude from './ChangeMagnitude';
import AiMixCell from './AiMixCell';
import AssessmentStatusTag from './AssessmentStatusTag';

const hasAiResults = item => item?.assessmentStatus === 'completed';

const getColumns = ({ onDetail, formatMessage }) => {
  return [
    {
      name: 'name',
      title: formatMessage({ id: 'position.name' }),
      renderType: 'main',
      onClick: onDetail
    },
    {
      name: 'department',
      title: formatMessage({ id: 'position.department' }),
      getValueOf: (item, { context } = {}) => {
        if (item.departmentName) {
          return item.departmentName;
        }
        const data = context?.data || {};
        const org = data.orgEnums?.find(target => target.value === item.tenantOrgId);
        return org?.description || '-';
      }
    },
    {
      name: 'changeMagnitude',
      title: formatMessage({ id: 'position.changeMagnitude' }),
      type: 'other',
      getValueOf: item => (hasAiResults(item) ? <ChangeMagnitude value={item.changeMagnitude} /> : '—')
    },
    {
      name: 'aiMix',
      title: formatMessage({ id: 'position.roleAiMixTitle' }),
      type: 'other',
      width: 140,
      getValueOf: item => <AiMixCell value={hasAiResults(item) ? item.aiMix : null} />
    },
    {
      name: 'employeeCount',
      title: formatMessage({ id: 'position.employeeCount' }),
      type: 'otherSmall',
      hidden: true,
      getValueOf: item => (item.employeeCount == null ? 0 : item.employeeCount)
    },
    {
      name: 'assessmentStatus',
      title: formatMessage({ id: 'position.assessmentStatus' }),
      type: 'other',
      getValueOf: item => <AssessmentStatusTag status={item.assessmentStatus} formatMessage={formatMessage} />
    },
    {
      name: 'status',
      title: formatMessage({ id: 'position.status' }),
      renderType: 'enum',
      moduleName: 'positionStatus',
      hidden: true,
      getValueOf: item => item.status && { moduleName: 'positionStatus', name: item.status }
    },
    {
      name: 'language',
      title: formatMessage({ id: 'position.language' }),
      renderType: 'enum',
      moduleName: 'language',
      hidden: true,
      getValueOf: item => item.language && { moduleName: 'language', name: item.language }
    },
    {
      name: 'description',
      title: formatMessage({ id: 'position.description' }),
      renderType: 'description',
      ellipsis: true,
      hidden: true,
      getValueOf: target => {
        if (!target.description) {
          return '-';
        }
        return target.description.replace(/<[^>]*>/g, '');
      }
    },
    {
      name: 'publishAt',
      title: formatMessage({ id: 'position.publishAt' }),
      format: 'datetime',
      hidden: true
    },
    {
      name: 'createdAt',
      title: formatMessage({ id: 'position.createdAt' }),
      format: 'datetime',
      hidden: true
    }
  ];
};

export default getColumns;
