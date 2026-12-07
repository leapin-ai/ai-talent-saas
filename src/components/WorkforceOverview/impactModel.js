const GOLDEN_CUT = (Math.sqrt(5) - 1) / 2;
const SCORE_X_MAX = 100;
const RADIUS_MIN = 8;
const RADIUS_MID = 15;
const RADIUS_MAX = 22;

export const magnitudeScore = level => {
  if (level === 'high') {
    return 85;
  }
  if (level === 'medium') {
    return 55;
  }
  if (level === 'low') {
    return 25;
  }
  return 0;
};

/** 优先用 role_report.impact_score（列表 impactScore）；无则回落合成分，兼容旧数据 */
export const computeImpactScore = role => {
  const fromReport = role?.impactScore ?? role?.impact_score;
  if (fromReport != null && fromReport !== '') {
    const num = Number(fromReport);
    if (Number.isFinite(num)) {
      return Math.round(Math.min(100, Math.max(0, num)) * 10) / 10;
    }
  }
  const mag = magnitudeScore(role.changeMagnitude);
  const capacity = Number(role.capacityRelease) || 0;
  const automated = Number(role.automatedPercent) || 0;
  const raw = 0.5 * mag + 0.3 * capacity + 0.2 * automated;
  return Math.round(Math.min(100, Math.max(0, raw)) * 10) / 10;
};

const yDomainMax = headcounts => {
  const max = Math.max(0, ...headcounts);
  if (max <= 0) {
    return 1;
  }
  const padded = max * 1.1;
  if (padded <= 5) {
    return Math.ceil(padded);
  }
  if (padded <= 20) {
    return Math.ceil(padded / 2) * 2;
  }
  if (padded <= 50) {
    return Math.ceil(padded / 5) * 5;
  }
  return Math.ceil(padded / 10) * 10;
};

const quadrantFor = (score, headcount, yMax) => {
  const xCut = SCORE_X_MAX * GOLDEN_CUT;
  const yCut = yMax * GOLDEN_CUT;
  const isRight = score >= xCut;
  const isTop = headcount >= yCut;
  if (isRight && isTop) {
    return 'critical';
  }
  if (!isRight && isTop) {
    return 'high';
  }
  if (!isRight && !isTop) {
    return 'watch';
  }
  return 'monitor';
};

const bubbleRadius = (headcount, minHc, maxHc) => {
  if (maxHc <= minHc) {
    return RADIUS_MID;
  }
  const t = (headcount - minHc) / (maxHc - minHc);
  return RADIUS_MIN + t * (RADIUS_MAX - RADIUS_MIN);
};

/** 重合点轻微打散，避免气泡与标签叠成一团；保留真实 score/headcount 供详情 */
const applyPlotJitter = (points, yMax) => {
  const groups = new Map();
  points.forEach((point, index) => {
    const key = `${Math.round(point.score)}_${point.headcount}`;
    const list = groups.get(key) || [];
    list.push(index);
    groups.set(key, list);
  });
  groups.forEach(indices => {
    if (indices.length < 2) {
      return;
    }
    const radiusScore = Math.min(6, 2.2 + indices.length * 0.6);
    const radiusHc = Math.max(0.4, yMax * 0.025);
    indices.forEach((index, n) => {
      const angle = (2 * Math.PI * n) / indices.length - Math.PI / 2;
      const point = points[index];
      point.plotScore = Math.min(SCORE_X_MAX, Math.max(0, point.score + Math.cos(angle) * radiusScore));
      point.plotHeadcount = Math.max(0, point.headcount + Math.sin(angle) * radiusHc);
    });
  });
  return points;
};

export const buildImpactPoints = roles => {
  // 仅展示已发布且评估已完成的岗位
  const published = (roles || []).filter(role => role.status === 'published' && role.assessmentStatus === 'completed');
  const headcounts = published.map(role => Number(role.employeeCount) || 0);
  const yMax = yDomainMax(headcounts.length ? headcounts : [0]);
  const minHc = headcounts.length ? Math.min(...headcounts) : 0;
  const maxHc = headcounts.length ? Math.max(...headcounts) : 0;

  const points = published.map(role => {
    const headcount = Number(role.employeeCount) || 0;
    const score = computeImpactScore(role);
    const changeMagnitude = ['low', 'medium', 'high'].includes(role.changeMagnitude) ? role.changeMagnitude : 'low';
    return {
      roleId: role.id,
      title: role.name || '-',
      department: role.departmentName || '-',
      changeMagnitude,
      capacityRelease: role.capacityRelease == null ? null : Number(role.capacityRelease),
      readiness: role.readiness == null ? null : Number(role.readiness),
      aiMix: {
        automated: Number(role.aiMix?.automated) || 0,
        augmented: Number(role.aiMix?.augmented) || 0,
        humanLed: Number(role.aiMix?.humanLed) || 0
      },
      score,
      headcount,
      plotScore: score,
      plotHeadcount: headcount,
      radius: bubbleRadius(headcount, minHc, maxHc),
      quadrant: quadrantFor(score, headcount, yMax)
    };
  });

  return {
    yMax,
    xCut: SCORE_X_MAX * GOLDEN_CUT,
    yCut: yMax * GOLDEN_CUT,
    points: applyPlotJitter(points, yMax)
  };
};

/** Lower weight = higher urgency. */
export const scoreActionForRole = (role, key) => {
  const magnitude = role.changeMagnitude || 'medium';
  const capacity = Number(role.capacityRelease) || 0;
  const incomplete = role.assessmentStatus !== 'completed';

  if (key === 'build') {
    if (incomplete) {
      return 1;
    }
    if (magnitude === 'high') {
      return 2;
    }
    return 6;
  }
  if (key === 'tech') {
    if (magnitude === 'high' && capacity >= 40) {
      return 2;
    }
    if (capacity >= 30) {
      return 4;
    }
    return 8;
  }
  if (key === 'move') {
    if (magnitude === 'high' && !incomplete) {
      return 3;
    }
    if (magnitude === 'medium') {
      return 5;
    }
    return 7;
  }
  if (magnitude === 'high' && incomplete) {
    return 3;
  }
  if (incomplete) {
    return 5;
  }
  return 8;
};

export const ACTION_KEYS = ['build', 'move', 'hire', 'tech'];

export const buildPriorityActions = (roles, limit = 6) => {
  const byType = new Map(ACTION_KEYS.map(key => [key, []]));
  (roles || []).forEach(role => {
    ACTION_KEYS.forEach(key => {
      byType.get(key).push({
        id: `${role.id}-${key}`,
        roleId: role.id,
        roleTitle: role.name || '-',
        department: role.departmentName || '-',
        reason: key,
        weight: scoreActionForRole(role, key),
        capacityRelease: Number(role.capacityRelease) || 0,
        changeMagnitude: role.changeMagnitude || 'low'
      });
    });
  });

  ACTION_KEYS.forEach(key => {
    byType.get(key).sort((a, b) => a.weight - b.weight || a.roleTitle.localeCompare(b.roleTitle));
  });

  const selected = [];
  const used = new Set();
  ACTION_KEYS.forEach(key => {
    const first = byType.get(key)[0];
    if (!first || used.has(first.id)) {
      return;
    }
    selected.push(first);
    used.add(first.id);
  });

  const leftovers = ACTION_KEYS.flatMap(key => byType.get(key))
    .filter(row => !used.has(row.id))
    .sort((a, b) => a.weight - b.weight || a.roleTitle.localeCompare(b.roleTitle));

  leftovers.forEach(row => {
    if (selected.length >= limit) {
      return;
    }
    selected.push(row);
    used.add(row.id);
  });

  return selected.sort((a, b) => a.weight - b.weight || a.roleTitle.localeCompare(b.roleTitle));
};
