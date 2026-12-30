import { ReactComponent as AiIcon } from './ai.svg';
import { isReportFailed } from './helpers';
import style from './style.module.scss';

/** 有 AI 面试分，或报告不可用（此时没有分数和排名） */
export const hasAiResult = item => isReportFailed(item) || item?.aiScore != null;

const scoreText = score => String(Math.round(Number(score) * 10) / 10);

/** AI 面试结果的统一样式，凡展示 AI 面试分都用它 */
const AiScoreBadge = ({ item, formatMessage }) => {
  if (!hasAiResult(item)) {
    return null;
  }
  const failed = isReportFailed(item);
  return (
    <span className={`${style.aiBadge} ${failed ? style.aiBadgeFailed : ''}`}>
      <span className={style.aiBadgeIcon} aria-hidden="true">
        <AiIcon />
      </span>
      {failed ? (
        <span>{formatMessage({ id: 'aiReportFailed' })}</span>
      ) : (
        <>
          <span className={style.aiBadgeScore}>
            {scoreText(item.aiScore)}
            <span className={style.aiBadgeUnit}>{formatMessage({ id: 'aiScoreUnit' })}</span>
          </span>
          {item.aiRank ? <span className={style.aiBadgeRank}>{formatMessage({ id: 'aiScoreRank' }, { rank: item.aiRank })}</span> : null}
        </>
      )}
    </span>
  );
};

export default AiScoreBadge;
