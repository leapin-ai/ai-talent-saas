import { isValidElement } from 'react';
import classnames from 'classnames';
import dayjs from 'dayjs';
import { createWithRemoteLoader } from '@kne/remote-loader';
import ChangeMagnitude from './ChangeMagnitude';
import AiMixCell from './AiMixCell';
import style from './positionListCards.module.scss';

// 与 ai-interview-flowup 项目列表 DEFAULT_CARD_COLUMNS 一致
const DEFAULT_CARD_COLUMNS = [
  { width: 576, col: 1 },
  { width: 992, col: 2 },
  { width: 1400, col: 3 },
  { width: 1800, col: 4 }
];

/** TablePage options 的 getValueOf 可能是数组 / {list} / {children} / ReactNode */
const getOptionsList = (columns, item) => {
  const column = (columns || []).find(col => col.name === 'options' || col.renderType === 'options');
  if (typeof column?.getValueOf !== 'function') {
    return null;
  }
  const value = column.getValueOf(item, { place: 'end', className: style['card-button-group'] });
  if (value == null) {
    return null;
  }
  if (isValidElement(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    return value;
  }
  if (Array.isArray(value.list)) {
    return value.list;
  }
  if (Array.isArray(value.children)) {
    return value.children;
  }
  return null;
};

const CardActions = createWithRemoteLoader({
  modules: ['components-core:ButtonGroup']
})(({ remoteModules, value }) => {
  const [ButtonGroup] = remoteModules;
  if (!value) {
    return null;
  }
  if (isValidElement(value)) {
    return value;
  }
  if (!Array.isArray(value) || value.length === 0) {
    return null;
  }
  return <ButtonGroup className={style['card-button-group']} list={value} moreType="link" place="end" placement="bottomRight" getPopupContainer={() => document.body} />;
});

const getCardExtra = (columns, item) => {
  const value = getOptionsList(columns, item);
  if (!value) {
    return null;
  }
  if (isValidElement(value)) {
    return <CardActions value={value} />;
  }
  if (!Array.isArray(value) || !value.some(action => action && action.hidden !== true)) {
    return null;
  }
  return <CardActions value={value} />;
};

const resolveDepartment = (item, orgEnums) => {
  if (item.departmentName) {
    return item.departmentName;
  }
  const org = (orgEnums || []).find(target => String(target.value) === String(item.tenantOrgId));
  return org?.description || '-';
};

const plainText = value => {
  if (!value) {
    return '';
  }
  return String(value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

const formatUpdatedAt = value => {
  if (!value) {
    return '';
  }
  const parsed = dayjs(value);
  return parsed.isValid() ? parsed.format('YYYY-MM-DD HH:mm') : String(value);
};

/** 与 ListStatusCell / 设计稿 rr.status 一致 */
const resolveListStatus = item => {
  const assessmentStatus = item?.assessmentStatus || 'pending';
  if (assessmentStatus === 'error') {
    return 'error';
  }
  if (assessmentStatus === 'interviews_in_progress') {
    return 'assess';
  }
  if (assessmentStatus === 'completed' && item?.status === 'published') {
    return 'publish';
  }
  if (assessmentStatus === 'completed') {
    return 'complete';
  }
  return 'unassessed';
};

const LIST_STATUS_META = {
  publish: { labelKey: 'position.listStatus.published', tone: 'stage-publish' },
  complete: { labelKey: 'position.listStatus.complete', tone: 'stage-complete' },
  assess: { labelKey: 'position.listStatus.assessing', tone: 'stage-assess' },
  unassessed: { labelKey: 'position.listStatus.unassessed', tone: 'stage-unassessed' },
  error: { labelKey: 'position.assessmentStatus.error', tone: 'stage-error' }
};

const PositionListCard = ({ item, columns, orgEnums, onDetail, formatMessage }) => {
  const department = resolveDepartment(item, orgEnums);
  const listStatus = resolveListStatus(item);
  const statusMeta = LIST_STATUS_META[listStatus] || LIST_STATUS_META.assess;
  const showResults = item.assessmentStatus === 'completed';
  const magnitude = ['low', 'medium', 'high'].includes(item.changeMagnitude) ? item.changeMagnitude : 'low';
  const description = plainText(item.description);
  const updatedAt = formatUpdatedAt(item.updatedAt || item.publishAt);
  const extra = getCardExtra(columns, item);
  const employeeCount = Math.max(0, Number(item.employeeCount) || 0);
  const peopleProgress = listStatus === 'assess' ? (employeeCount > 0 ? `—/${employeeCount}` : '—') : null;
  const timeReleased = item.timeReleased;
  const isAssessmentError = listStatus === 'error';

  return (
    <article
      className={classnames(style.card, onDetail && style['card-clickable'], isAssessmentError && style['card-assessment-error'])}
      onClick={
        onDetail
          ? () => {
              onDetail({ colItem: item });
            }
          : undefined
      }
    >
      <div className={style['card-body']}>
        <header className={style['card-head']}>
          <div className={style['card-head-main']}>
            <h3 className={style['card-title']}>{item.name || '-'}</h3>
            <div className={style['card-meta']}>
              <span>{department}</span>
              {peopleProgress ? (
                <>
                  <span className={style.dot} aria-hidden>
                    ·
                  </span>
                  <span>{peopleProgress}</span>
                </>
              ) : null}
            </div>
            <div className={style['card-updated-row']}>{updatedAt ? <div className={style['card-updated']}>{updatedAt}</div> : null}</div>
          </div>
          <div className={style['card-head-side']}>
            <span className={classnames(style.stage, style[statusMeta.tone])}>{formatMessage({ id: statusMeta.labelKey })}</span>
            {showResults ? <ChangeMagnitude value={magnitude} /> : <span className={style.na}>—</span>}
          </div>
        </header>

        <div className={style['card-metrics']}>
          <div className={classnames(style['card-metric'], style['card-metric-mix'])}>
            <div className={style['card-metric-label']}>{formatMessage({ id: 'position.roleAiMixTitle' })}</div>
            <div className={style['card-metric-value']}>{showResults ? <AiMixCell value={item.aiMix} stretch /> : <span className={style.na}>—</span>}</div>
          </div>
          <div className={classnames(style['card-metric'], style['card-metric-stat'])}>
            <div className={style['card-metric-label']}>{formatMessage({ id: 'position.timeReleased' })}</div>
            <div className={style['card-metric-value']}>
              {showResults && timeReleased != null ? (
                <>
                  {timeReleased}
                  <span className={style['card-metric-unit']}>%</span>
                </>
              ) : (
                <span className={style.na}>—</span>
              )}
            </div>
          </div>
        </div>

        {description ? (
          <p className={style['card-desc']} title={description}>
            {description}
          </p>
        ) : null}

        {extra ? (
          <div
            className={style['card-actions']}
            onClick={e => {
              e.stopPropagation();
            }}
          >
            {extra}
          </div>
        ) : null}
      </div>
    </article>
  );
};

const CardGrid = createWithRemoteLoader({
  modules: ['components-core:FlexBox']
})(({ remoteModules, dataSource, columns, orgEnums, onDetail, formatMessage }) => {
  const [FlexBox] = remoteModules;
  const list = Array.isArray(dataSource) ? dataSource : [];
  if (list.length === 0) {
    return null;
  }

  return (
    <FlexBox
      outerClassName={style.grid}
      dataSource={list}
      gutter={12}
      rowKey={item => item.id}
      columns={DEFAULT_CARD_COLUMNS}
      defaultColumns={DEFAULT_CARD_COLUMNS}
      renderItem={item => (
        <FlexBox.Item className={style['grid-item']}>
          <PositionListCard item={item} columns={columns} orgEnums={orgEnums} onDetail={onDetail} formatMessage={formatMessage} />
        </FlexBox.Item>
      )}
    />
  );
});

/**
 * TablePage renderCard / renderMobile 共用卡片列表。
 * 列数断点对齐 AI 面试项目列表（≤576→1 / ≤992→2 / ≤1400→3 / 更宽→4）。
 */
export const createPositionListCardsRender =
  ({ onDetail, formatMessage }) =>
  ({ dataSource = [], columns, renderToolbar, data }) => {
    const orgEnums = data?.orgEnums || [];

    return (
      <div className={style.root}>
        {typeof renderToolbar === 'function' ? <div className={style.toolbar}>{renderToolbar()}</div> : null}
        <CardGrid dataSource={dataSource} columns={columns} orgEnums={orgEnums} onDetail={onDetail} formatMessage={formatMessage} />
      </div>
    );
  };

export default PositionListCard;
