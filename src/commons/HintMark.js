import { ExclamationCircleOutlined } from '@ant-design/icons';
import Tooltip from './ResponsiveTooltip';
import style from './HintMark.module.scss';

/** 标题后的说明：感叹号，悬停显示 tooltip */
const HintMark = ({ title }) => {
  if (!title) {
    return null;
  }
  const label = typeof title === 'string' ? title : undefined;
  return (
    <Tooltip placement="top" styles={{ root: { maxWidth: 440 } }} title={<div className={style.tip}>{title}</div>}>
      <button type="button" className={style.mark} aria-label={label}>
        <ExclamationCircleOutlined />
      </button>
    </Tooltip>
  );
};

export default HintMark;
