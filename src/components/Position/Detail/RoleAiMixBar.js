import { useIntl } from '@kne/react-intl';
import withLocale from '../withLocale';
import { formatMixPercent, roundMixPercent } from '../aiMixFormat';
import HintMark from '../../../commons/HintMark';
import style from './RoleAiMixBar.module.scss';

const SEGMENTS = [
  { key: 'automated', className: style.auto },
  { key: 'augmented', className: style.aug },
  { key: 'humanLed', className: style.human }
];

/** value 为接口 aiMix：{ automated, augmented, humanLed, total } | null，只展示不计算 */
const RoleAiMixBar = ({ value }) => {
  const { formatMessage } = useIntl();
  const mix = value && value.total ? value : null;

  return (
    <div className={style.root} title={mix ? `A${formatMixPercent(mix.automated)}% / G${formatMixPercent(mix.augmented)}% / H${formatMixPercent(mix.humanLed)}%` : undefined}>
      <div className={style.head}>
        <span className={style.label}>
          {formatMessage({ id: 'position.roleAiMixTitle' })}
          <HintMark title={formatMessage({ id: 'position.roleAiMixTip' })} />
        </span>
        {mix ? (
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
      {mix ? (
        <div className={style.bar} aria-hidden="true">
          {SEGMENTS.map(item => {
            const pct = roundMixPercent(mix[item.key]);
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
