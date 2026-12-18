import React from 'react';
import { useIntl } from '@kne/react-intl';
import { CHANGE_META } from './skillModel';
import style from './style.module.scss';

const ChangeTag = ({ change }) => {
  const { formatMessage } = useIntl();
  const meta = CHANGE_META[change] || CHANGE_META.stable;
  // 与顶部筛选条同一套文案（filterLabelKey），避免表内 Increasing/Decreasing 与 Rising/Decline 不一致
  const label = formatMessage({ id: meta.filterLabelKey || meta.labelKey });
  return (
    <span className={style['change-tag']} style={{ background: meta.bg, color: meta.color }} title={label}>
      {label}
    </span>
  );
};

export default ChangeTag;
