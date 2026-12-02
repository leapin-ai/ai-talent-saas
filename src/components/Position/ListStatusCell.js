import { Tag, Tooltip } from 'antd';
import style from './style.module.scss';

/**
 * 列表「状态」列：对齐设计稿 rr.status
 * - 职位已发布 → 已发布
 * - 分析已完成未发布 → 完成
 * - 进行中 / 待启动 → 评估 + 人数进度
 * - 失败 → 失败提示
 */
const ListStatusCell = ({ item, formatMessage }) => {
  const assessmentStatus = item?.assessmentStatus || 'pending';
  const total = Math.max(0, Number(item?.employeeCount) || 0);

  if (item?.status === 'published') {
    return (
      <Tag bordered={false} color="success">
        {formatMessage({ id: 'position.listStatus.published' })}
      </Tag>
    );
  }

  if (assessmentStatus === 'completed') {
    return (
      <Tag bordered={false} color="success">
        {formatMessage({ id: 'position.listStatus.complete' })}
      </Tag>
    );
  }

  if (assessmentStatus === 'error') {
    return (
      <Tooltip title={formatMessage({ id: 'position.assessmentStatus.errorTip' })}>
        <Tag bordered={false} color="error">
          {formatMessage({ id: 'position.assessmentStatus.error' })}
        </Tag>
      </Tooltip>
    );
  }

  const progress = total > 0 ? `—/${total}` : '—';
  return (
    <Tag bordered={false} color="processing" className={style.statusAssess}>
      <span>{formatMessage({ id: 'position.listStatus.assessing' })}</span>
      <span className={style.statusPeople}>{progress}</span>
    </Tag>
  );
};

export default ListStatusCell;
