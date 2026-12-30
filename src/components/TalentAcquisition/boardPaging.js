import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Spin } from 'antd';
import style from './style.module.scss';

const NO_STAGES = {};

/** 看板每列的分页：首屏来自 board，之后按列追加；board 刷新后回到第一页 */
export const useBoardPaging = ({ board, fetchPage }) => {
  const [more, setMore] = useState({ board, stages: {} });
  const loadingRef = useRef({ board, stages: new Set() });
  const boardRef = useRef(board);
  boardRef.current = board;
  const stages = more.board === board ? more.stages : NO_STAGES;

  const columns = useMemo(
    () =>
      (board?.columns || []).map(column => {
        const extra = stages[column.stage] || {};
        const seen = new Set();
        const items = [...(column.items || []), ...(extra.items || [])].filter(item => !seen.has(String(item.id)) && seen.add(String(item.id)));
        const total = column.total ?? items.length;
        return Object.assign({}, column, { items, total, loading: !!extra.loading, failed: !!extra.failed, hasMore: !extra.done && items.length < total });
      }),
    [board, stages]
  );

  const patch = (stage, next) => {
    if (boardRef.current !== board) {
      return;
    }
    setMore(current => {
      const base = current.board === board ? current.stages : {};
      return { board, stages: Object.assign({}, base, { [stage]: Object.assign({}, base[stage], next) }) };
    });
  };

  const loadMore = async stage => {
    if (loadingRef.current.board !== board) {
      loadingRef.current = { board, stages: new Set() };
    }
    const pending = loadingRef.current.stages;
    if (pending.has(stage)) {
      return;
    }
    pending.add(stage);
    const extra = stages[stage] || {};
    const page = (extra.page || 1) + 1;
    patch(stage, { loading: true, failed: false });
    const result = await fetchPage({ stage, currentPage: page }).catch(() => null);
    pending.delete(stage);
    if (!result) {
      patch(stage, { loading: false, failed: true });
      return;
    }
    const items = result.items || [];
    patch(stage, { loading: false, page, items: [...(extra.items || []), ...items], done: items.length < (board?.perPage || 20) });
  };

  return { columns, loadMore };
};

export const LoadMore = ({ column, formatMessage, onLoad }) => {
  const ref = useRef(null);
  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;
  const { hasMore, loading, failed } = column;
  const count = column.items.length;

  useEffect(() => {
    if (!ref.current || !hasMore || loading || failed) {
      return undefined;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting) {
        onLoadRef.current();
      }
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [hasMore, loading, failed, count]);

  if (!hasMore) {
    return null;
  }
  return (
    <div ref={ref} className={style.boardLoadMore}>
      {failed ? (
        <Button type="link" size="small" onClick={onLoad}>
          {formatMessage({ id: 'boardLoadRetry' })}
        </Button>
      ) : (
        <Spin size="small" />
      )}
    </div>
  );
};
