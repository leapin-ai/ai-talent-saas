import { useMemo, useState } from 'react';
import classnames from 'classnames';
import style from './RoleSimilarityMap.module.scss';

const asArray = value => (Array.isArray(value) ? value : []);

/** 文档 band：≥30 high / ≥25 medium / else low（与 org_move_action 对齐） */
export const overlapBandOf = rate => {
  const n = Number(rate);
  if (!Number.isFinite(n)) {
    return 'low';
  }
  const pct = n <= 1 ? n * 100 : n;
  if (pct >= 30) {
    return 'high';
  }
  if (pct >= 25) {
    return 'medium';
  }
  return 'low';
};

/** 任务对档位：≥36 high / ≥24 medium / else low */
export const pairLevelOf = rate => {
  const score = Number(rate);
  if (!Number.isFinite(score)) {
    return 'low';
  }
  const pct = score <= 1 ? score * 100 : score;
  if (pct >= 36) {
    return 'high';
  }
  if (pct >= 24) {
    return 'medium';
  }
  return 'low';
};

const overlapNumber = rate => {
  const n = Number(rate);
  if (!Number.isFinite(n)) {
    return null;
  }
  return n <= 1 ? Math.round(n * 100) : Math.round(n);
};

const KNOWN_ACTIONS = ['merge', 'redesign', 'restructure', 'keep_separate'];

const actionLabelOf = (tr, action) => {
  const key = String(action || '').trim();
  if (!key) {
    return '—';
  }
  return KNOWN_ACTIONS.includes(key) ? tr(`similarityAction.${key}`) : key;
};

/**
 * 画布坐标（与 SCSS 同步）：
 * - 外环直径 400 → r=200；中 250；内 160
 * - 顶部/底部各留 LABEL_PAD，外置标签不会被裁切
 * - 节点避开正上方，避免压住 band 文案
 */
const LABEL_PAD = 52;
const OUTER_R = 200;
const MID_R = 125;
const INNER_R = 80;
const CY = LABEL_PAD + OUTER_R;
const ARTBOARD_H = LABEL_PAD * 2 + OUTER_R * 2;

/** 环带中段半径（高更靠圆心） */
const radiusForBand = band => {
  if (band === 'high') {
    return 68;
  }
  if (band === 'medium') {
    return 112;
  }
  return 172;
};

const dotSizeForPct = pct => {
  const n = pct == null ? 0 : Math.min(100, Math.max(0, pct));
  return Math.round(12 + (n / 100) * 14);
};

const placeNodes = edges => {
  const list = asArray(edges);
  const n = list.length || 1;
  return list.map((edge, index) => {
    const pct = overlapNumber(edge.overlap_rate ?? edge.overlapRate);
    const band = overlapBandOf(edge.overlap_rate ?? edge.overlapRate);
    // 从「正上方偏半格」起均匀分布，避免节点顶死在 12 点方向
    const angle = (-Math.PI / 2 + (2 * Math.PI * (index + 0.5)) / n) % (2 * Math.PI);
    const r = radiusForBand(band);
    const x = Math.cos(angle) * r;
    const y = CY + Math.sin(angle) * r;
    return {
      edge,
      band,
      pct,
      angle,
      r,
      x,
      y,
      above: Math.sin(angle) < 0,
      dotSize: dotSizeForPct(pct),
      id: String(edge.target_role_id || edge.targetRoleId || index)
    };
  });
};

const BANDS = [
  { key: 'outer', band: 'low', r: OUTER_R, cls: 'isOuter' },
  { key: 'mid', band: 'medium', r: MID_R, cls: 'isMid' },
  { key: 'inner', band: 'high', r: INNER_R, cls: 'isInner' }
];

/**
 * 岗位相似度 Role map：对齐 draft OrgRedesign / pd-org-grid
 */
const RoleSimilarityMap = ({ sourceName, edges = [], tr }) => {
  const nodes = useMemo(() => placeNodes(edges), [edges]);
  const [selectedId, setSelectedId] = useState(null);
  const selectedNode = nodes.find(item => item.id === selectedId) || nodes[0] || null;
  const selected = selectedNode?.edge || null;
  const selectedPct = selected ? overlapNumber(selected.overlap_rate ?? selected.overlapRate) : null;
  const action = selected?.org_move_action || selected?.orgMoveAction || '';
  const suggested = selected?.suggested_org_move || selected?.suggestedOrgMove || {};
  const openings = asArray(suggested.openings);
  const pairs = asArray(selected?.task_pairs || selected?.taskPairs);
  const highPairCount = pairs.filter(pair => pairLevelOf(pair.overlap_rate ?? pair.overlapRate) === 'high').length;

  return (
    <div className={style.grid}>
      <section className={style.mapPane}>
        <header className={style.mapHead}>
          <h3 className={style.mapLabel}>{tr('similarityMapTitle')}</h3>
        </header>

        <div className={style.mapChart}>
          <div
            className={style.artboard}
            style={{ height: ARTBOARD_H }}
            role="img"
            aria-label={tr('similarityMapTitle')}
          >
            {BANDS.map(item => (
              <div key={item.key} className={classnames(style.ring, style[item.cls])} style={{ top: CY }} />
            ))}
            <div className={style.sweep} style={{ top: CY }} aria-hidden="true" />

            {BANDS.map(item => (
              <span
                key={`band-${item.key}`}
                className={style.band}
                style={{
                  // 落在环带左侧内侧，避免顶边与节点抢位、避免画布左右裁切
                  top: CY,
                  left: `calc(50% - ${item.r * 0.72}px)`,
                  transform: 'translate(-50%, -50%)'
                }}
              >
                {tr(`similarityBand.${item.band}`)}
              </span>
            ))}

            {nodes.map(node => (
              <span
                key={`spoke-${node.id}`}
                className={classnames(style.spoke, { [style.isSelected]: selectedNode?.id === node.id })}
                style={{
                  top: CY,
                  left: '50%',
                  width: node.r,
                  transform: `translateY(-50%) rotate(${node.angle}rad)`
                }}
              />
            ))}

            <div className={style.hub} style={{ top: CY }}>
              {sourceName || tr('unknown')}
            </div>

            {nodes.map(node => {
              const active = selectedNode?.id === node.id;
              const name = node.edge.target_role_name || node.edge.targetRoleName || node.id;
              const pctLabel = node.pct == null ? '—' : `${node.pct}%`;
              return (
                <button
                  key={node.id}
                  type="button"
                  className={classnames(style.node, {
                    [style.isSelected]: active,
                    [style.isAbove]: node.above,
                    [style.isBelow]: !node.above
                  })}
                  style={{ left: `calc(50% + ${node.x}px)`, top: node.y }}
                  onClick={() => setSelectedId(node.id)}
                >
                  <span className={style.dot} style={{ width: node.dotSize, height: node.dotSize }} />
                  <span className={style.nodeLabel}>
                    <span className={style.nodeName}>{name}</span>
                    <span className={style.nodePct}>{pctLabel}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <ul className={style.list}>
          {nodes.map(node => {
            const active = selectedNode?.id === node.id;
            const name = node.edge.target_role_name || node.edge.targetRoleName || node.id;
            const move = node.edge.org_move_action || node.edge.orgMoveAction || '';
            return (
              <li key={node.id}>
                <button
                  type="button"
                  className={classnames(style.row, { [style.isSelected]: active })}
                  onClick={() => setSelectedId(node.id)}
                >
                  <span className={style.rowTitle}>{name}</span>
                  <span className={style.bar} aria-hidden="true">
                    <span style={{ width: `${node.pct == null ? 0 : Math.min(100, node.pct)}%` }} />
                  </span>
                  <span className={style.score}>{node.pct == null ? '—' : `${node.pct}%`}</span>
                  {move ? (
                    <span
                      className={classnames(style.badge, {
                        [style.isRestructure]: move === 'restructure'
                      })}
                    >
                      {actionLabelOf(tr, move)}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className={style.detailPane}>
        {!selected ? (
          <div className={style.detailEmpty}>{tr('similarityEmpty')}</div>
        ) : (
          <>
            <header className={style.detailHero}>
              <div className={style.detailHeroTop}>
                <span className={style.detailScore}>{selectedPct == null ? '—' : `${selectedPct}%`}</span>
                <p className={style.detailKicker}>{tr('similarityOverlapRate')}</p>
              </div>
              <p className={style.detailPair}>
                {sourceName || tr('unknown')}
                <span className={style.detailPairSep}>↔</span>
                {selected.target_role_name || selected.targetRoleName || selected.target_role_id || tr('unknown')}
              </p>
            </header>

            <table className={style.tasks}>
              <thead>
                <tr>
                  <th>{tr('similarityColSource')}</th>
                  <th>{tr('similarityColTarget')}</th>
                  <th>{tr('similarityColOverlap')}</th>
                </tr>
              </thead>
              <tbody>
                {pairs.length ? (
                  pairs.map((pair, index) => {
                    const level = pairLevelOf(pair.overlap_rate ?? pair.overlapRate);
                    return (
                      <tr key={`${pair.source_task_id || index}-${pair.target_task_id || index}`}>
                        <td>{pair.source_task || pair.sourceTask || pair.source_task_id || '—'}</td>
                        <td>{pair.target_task || pair.targetTask || pair.target_task_id || '—'}</td>
                        <td>
                          <span className={classnames(style.level, style[`is-${level}`])}>{tr(`similarityBand.${level}`)}</span>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={3} className={style.tableEmpty}>
                      {tr('similarityNoPairs')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            <div className={style.suggested}>
              <p className={style.suggestedKicker}>{tr('similaritySuggestedAction')}</p>
              <div className={style.suggestedTitleRow}>
                <span className={style.suggestedAction}>{actionLabelOf(tr, action)}</span>
                {highPairCount > 0 ? (
                  <p className={style.suggestedMeta}>{tr('similarityHighPairCount', { count: highPairCount })}</p>
                ) : null}
              </div>
              {suggested.summary ? <div className={style.suggestedBody}>{suggested.summary}</div> : null}
            </div>

            {openings.length ? (
              <div className={style.insight}>
                <p className={style.insightKicker}>{tr('similarityOpeningsTitle')}</p>
                <ul className={style.insightList}>
                  {openings.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
};

export default RoleSimilarityMap;
