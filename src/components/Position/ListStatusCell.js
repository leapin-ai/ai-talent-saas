import { Tag, Tooltip } from 'antd';
import style from './style.module.scss';

/**
 * 列表「状态」列：对齐设计稿 rr.status
 * - 评估失败 → 失败
 * - 访谈进行中 → 评估 + 人数进度
 * - 已发布且分析已完成 → 已发布
 * - 分析已完成未发布 → 已完成
 * - 未做过 readiness / 待启动 → 未评估（勿因 status 误显示已发布）
 */
const ListStatusCell = ({ item, formatMessage }) => {
  const assessmentStatus = item?.assessmentStatus || 'pending';
  const total = Math.max(0, Number(item?.employeeCount) || 0);

  if (assessmentStatus === 'error') {
    return (
      <Tooltip title={formatMessage({ id: 'position.assessmentStatus.errorTip' })}>
        <Tag bordered={false} color="error">
          {formatMessage({ id: 'position.assessmentStatus.error' })}
        </Tag>
      </Tooltip>
    );
  }

  if (assessmentStatus === 'interviews_in_progress') {
    const progress = total > 0 ? `—/${total}` : '—';
    return (
      <Tag bordered={false} color="warning" className={style.statusAssess}>
        <span>{formatMessage({ id: 'position.listStatus.assessing' })}</span>
        <span className={style.statusPeople}>{progress}</span>
      </Tag>
    );
  }

  if (assessmentStatus === 'completed' && item?.status === 'published') {
    return (
      <Tag bordered={false} color="success">
        {formatMessage({ id: 'position.listStatus.published' })}
      </Tag>
    );
  }

  if (assessmentStatus === 'completed') {
    return (
      <Tag bordered={false} color="processing">
        {formatMessage({ id: 'position.listStatus.complete' })}
      </Tag>
    );
  }

  return (
    <Tag bordered={false} color="default">
      {formatMessage({ id: 'position.listStatus.unassessed' })}
    </Tag>
  );
};

export default ListStatusCell;
