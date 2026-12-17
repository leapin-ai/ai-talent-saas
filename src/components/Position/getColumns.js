import React from 'react';
import ChangeMagnitude from './ChangeMagnitude';
import AiMixCell from './AiMixCell';
import ListStatusCell from './ListStatusCell';
import style from './style.module.scss';

const hasAiResults = item => item?.assessmentStatus === 'completed';

const nameColumn = ({ onDetail, formatMessage }) => ({
  name: 'name',
  title: formatMessage({ id: 'position.name' }),
  type: 'other',
  width: 400,
  getValueOf: item => (
    <div className={style.roleMeta}>
      <button
        type="button"
        className={style.roleName}
        onClick={() => {
          onDetail && onDetail({ colItem: item });
        }}
      >
        {item.name || '-'}
      </button>
      <span className={style.roleSub} title={item.departmentName || undefined}>
        {item.departmentName || '-'}
      </span>
    </div>
  )
});

const departmentColumn = ({ formatMessage }) => ({
  name: 'department',
  title: formatMessage({ id: 'position.department' }),
  hidden: true,
  getValueOf: (item, { context } = {}) => {
    if (item.departmentName) {
      return item.departmentName;
    }
    const data = context?.data || {};
    const org = data.orgEnums?.find(target => target.value === item.tenantOrgId);
    return org?.description || '-';
  }
});

const renderLeaderName = (item, onOpenLeaderEmployee) => {
  const name = item?.leaderName;
  const leaderId = item?.leaderEmployeeId;
  if (!name) {
    return '-';
  }
  if (!leaderId || typeof onOpenLeaderEmployee !== 'function') {
    return name;
  }
  return (
    <a
      href={`#employee-${leaderId}`}
      onClick={e => {
        e.preventDefault();
        e.stopPropagation();
        onOpenLeaderEmployee({ id: String(leaderId), name });
      }}
    >
      {name}
    </a>
  );
};

/** 内部人才市场：运营列，不含战略侧 AI 转型指标 */
const leaderColumn = ({ formatMessage, onOpenLeaderEmployee, hidden }) => ({
  name: 'leaderName',
  title: formatMessage({ id: 'position.leader' }),
  hidden: !!hidden,
  getValueOf: item => renderLeaderName(item, onOpenLeaderEmployee)
});

const getMarketColumns = ({ onDetail, onOpenLeaderEmployee, formatMessage }) => [
  nameColumn({ onDetail, formatMessage }),
  leaderColumn({ formatMessage, onOpenLeaderEmployee }),
  {
    name: 'status',
    title: formatMessage({ id: 'position.status' }),
    renderType: 'enum',
    moduleName: 'positionStatus',
    getValueOf: item => item.status && { moduleName: 'positionStatus', name: item.status }
  },
  {
    name: 'employeeCount',
    title: formatMessage({ id: 'position.employeeCount' }),
    type: 'otherSmall',
    getValueOf: item => (item.employeeCount == null ? 0 : item.employeeCount)
  },
  {
    name: 'language',
    title: formatMessage({ id: 'position.language' }),
    renderType: 'enum',
    moduleName: 'language',
    getValueOf: item => item.language && { moduleName: 'language', name: item.language }
  },
  {
    name: 'updatedAt',
    title: formatMessage({ id: 'position.updatedAtShort' }),
    format: 'date'
  },
  departmentColumn({ formatMessage }),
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

const getColumns = ({ onDetail, onOpenLeaderEmployee, formatMessage, listMode }) => {
  if (listMode === 'market') {
    return getMarketColumns({ onDetail, onOpenLeaderEmployee, formatMessage });
  }
  return [
    nameColumn({ onDetail, formatMessage }),
    leaderColumn({ formatMessage, onOpenLeaderEmployee, hidden: true }),
    {
      name: 'changeMagnitude',
      title: formatMessage({ id: 'position.changeMagnitude' }),
      type: 'other',
      sort: true,
      getValueOf: item => (hasAiResults(item) ? <ChangeMagnitude value={item.changeMagnitude} /> : '—')
    },
    {
      name: 'aiMix',
      title: formatMessage({ id: 'position.roleAiMixTitle' }),
      type: 'other',
      // 条形 + 三段百分比；设计稿 ≥160 才展示 nums，拖窄下限对齐该阈值
      width: 200,
      min: 160,
      getValueOf: item => <AiMixCell value={hasAiResults(item) ? item.aiMix : null} stretch />
    },
    {
      name: 'timeReleased',
      title: formatMessage({ id: 'position.timeReleased' }),
      type: 'otherSmall',
      sort: true,
      getValueOf: item => (item.timeReleased == null ? '—' : `${item.timeReleased}%`)
    },
    {
      name: 'listStatus',
      title: formatMessage({ id: 'position.listStatus' }),
      type: 'other',
      getValueOf: item => <ListStatusCell item={item} formatMessage={formatMessage} />
    },
    {
      name: 'updatedAt',
      title: formatMessage({ id: 'position.updatedAtShort' }),
      format: 'date',
      sort: true
    },
    departmentColumn({ formatMessage }),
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
      hidden: true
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
