import React from 'react';
import classnames from 'classnames';
import { useIntl } from '@kne/react-intl';
import { formatMixPercent, roundMixPercent } from './aiMixFormat';
import style from './aiMixCell.module.scss';

const SEGMENTS = [
  { key: 'automated', color: '#4F46E5' },
  { key: 'augmented', color: '#22d3ee' },
  { key: 'humanLed', color: '#f59e0b' }
];

const AiMixCell = ({ value, className, stretch }) => {
  const { formatMessage } = useIntl();
  if (!value || !value.total) {
    return <span className={style.empty}>—</span>;
  }

  const title = SEGMENTS.map(item => `${formatMessage({ id: `position.aiMix.${item.key}` })} ${formatMixPercent(value[item.key])}%`).join(' / ');

  const node = (
    <div className={classnames(style.root, stretch && style.stretch, className)} title={title}>
      <span className={style.bar}>
        {SEGMENTS.map(item => {
          const percent = roundMixPercent(value[item.key]);
          if (!percent) {
            return null;
          }
          return <span key={item.key} className={style.seg} style={{ width: `${percent}%`, background: item.color }} />;
        })}
      </span>
      <span className={style.nums} aria-hidden="true">
        {SEGMENTS.map(item => (
          <span key={item.key} style={{ color: item.color }}>
            {formatMixPercent(value[item.key])}%
          </span>
        ))}
      </span>
    </div>
  );

  return stretch ? <div className={style.stretchWrap}>{node}</div> : node;
};

export default AiMixCell;
