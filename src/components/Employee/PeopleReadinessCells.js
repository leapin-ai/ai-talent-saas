import { useIntl } from '@kne/react-intl';
import style from './peopleReadinessCells.module.scss';

const initialsOf = item => {
  const name = String(item?.name || item?.nameEn || '').trim();
  if (!name) {
    return '—';
  }
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
};

export const PersonCell = ({ Avatar, item, subtitle, onOpen }) => {
  const name = item.name || item.nameEn || '—';
  return (
    <div className={style.person}>
      {item.avatar && Avatar ? <Avatar className={style['person-avatar']} id={item.avatar} size={32} gender={item.gender || 'M'} /> : <span className={style.initials}>{initialsOf(item)}</span>}
      <div className={style['person-text']}>
        <button type="button" className={style['person-name-link']} onClick={() => onOpen && onOpen(item)}>
          {name}
        </button>
        {subtitle ? (
          <span className={style['person-sub']} title={subtitle}>
            {subtitle}
          </span>
        ) : null}
      </div>
    </div>
  );
};

export const ReadinessBar = ({ value, show }) => {
  if (!show || value == null || value === '') {
    return <span className={style['readiness-empty']}>—</span>;
  }
  const pct = Math.min(100, Math.max(0, Number(value) || 0));
  return (
    <div className={style.readiness}>
      <div className={style['readiness-track']}>
        <div className={style['readiness-fill']} style={{ width: `${pct}%` }} />
      </div>
      <span className={style['readiness-value']}>{pct}%</span>
    </div>
  );
};

export const CompletionRing = ({ value, show }) => {
  if (!show) {
    return <span className={style['readiness-empty']}>—</span>;
  }
  const pct = value == null || value === '' ? null : Math.max(0, Math.min(100, Math.round(Number(value))));
  if (pct == null || Number.isNaN(pct)) {
    return <span className={style['readiness-empty']}>—</span>;
  }
  const radius = 14;
  const circ = 2 * Math.PI * radius;
  const dash = (pct / 100) * circ;
  return (
    <span className={style.completion}>
      <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="4" />
        <circle cx="18" cy="18" r={radius} fill="none" stroke="var(--primary-color, #4183f0)" strokeWidth="4" strokeDasharray={`${dash} ${circ - dash}`} strokeLinecap="round" transform="rotate(-90 18 18)" />
      </svg>
      <span>{pct}%</span>
    </span>
  );
};

const PROGRESS_META = {
  ready: { id: 'employee.peopleReadiness.listProgress.ready', className: style['progress-ready'] },
  updating: { id: 'employee.peopleReadiness.listProgress.updating', className: style['progress-updating'] },
  in_progress: { id: 'employee.peopleReadiness.listProgress.in_progress', className: style['progress-in-progress'] },
  submitted: { id: 'employee.peopleReadiness.listProgress.submitted', className: style['progress-submitted'] },
  updated: { id: 'employee.peopleReadiness.listProgress.updated', className: style['progress-updated'] },
  not_started: { id: 'employee.peopleReadiness.listProgress.not_started', className: style['progress-not-started'] }
};

export const resolveListProgress = item => {
  const status = item?.lastAssessment;
  if (status === 'assessed') {
    return item?.positionPublished === false ? 'submitted' : 'ready';
  }
  if (status === 'outdated') {
    return 'updating';
  }
  if (status === 'inProgress') {
    return 'in_progress';
  }
  return 'not_started';
};

export const ProgressTag = ({ item }) => {
  const { formatMessage } = useIntl();
  const key = resolveListProgress(item);
  const meta = PROGRESS_META[key] || PROGRESS_META.not_started;
  return <span className={`${style.progress} ${meta.className}`}>{formatMessage({ id: meta.id })}</span>;
};
