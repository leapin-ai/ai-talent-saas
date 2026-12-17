import { useMemo } from 'react';
import { useIntl } from '@kne/react-intl';
import withLocale from '../withLocale';
import { formatMixPercent, roundMixPercent } from '../aiMixFormat';
import { buildRoleAiMix } from './taskValueEffort';
import HintMark from '../../../commons/HintMark';
import style from './RoleAiMixBar.module.scss';

const SEGMENTS = [
  { key: 'automated', className: style.auto },
  { key: 'augmented', className: style.aug },
  { key: 'humanLed', className: style.human }
];

const RoleAiMixBar = ({ skills }) => {
  const { formatMessage } = useIntl();
  const mix = useMemo(() => buildRoleAiMix(skills), [skills]);

  return (
    <div
      className={style.root}
      title={
        mix.total
          ? `A${formatMixPercent(mix.percent.automated)}% / G${formatMixPercent(mix.percent.augmented)}% / H${formatMixPercent(mix.percent.humanLed)}%`
          : undefined
      }
    >
      <div className={style.head}>
        <span className={style.label}>
          {formatMessage({ id: 'position.roleAiMixTitle' })}
          <HintMark title={formatMessage({ id: 'position.roleAiMixTip' })} />
        </span>
        {mix.total ? (
          <div className={style.legend}>
            {SEGMENTS.map(item => (
              <span key={item.key}>
                <i className={item.className} />
                {formatMessage({ id: `position.aiMix.${item.key}` })}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      {mix.total ? (
        <div className={style.bar} aria-hidden="true">
          {SEGMENTS.map(item => {
            const pct = roundMixPercent(mix.percent[item.key]);
            if (!pct) {
              return null;
            }
            return (
              <span key={item.key} className={`${style.seg} ${item.className}`} style={{ width: `${pct}%` }}>
                {pct >= 8 ? `${formatMixPercent(pct)}%` : ''}
              </span>
            );
          })}
        </div>
      ) : (
        <div className={style.empty}>{formatMessage({ id: 'position.roleAiMixEmpty' })}</div>
      )}
    </div>
  );
};

export default withLocale(RoleAiMixBar);
