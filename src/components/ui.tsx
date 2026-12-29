import type { ReactNode } from 'react';
import { BAND_LABEL } from '../domain/scoring';
import type { CheckStatus, ExceptionStatus, ScoreBand, Severity } from '../domain/types';
import { EXCEPTION_LABEL, SEVERITY_LABEL, STATUS_LABEL } from '../lib/format';

export function Panel({
  title,
  meta,
  actions,
  children,
  className = '',
  flush = false,
  id,
}: {
  title: string;
  meta?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  flush?: boolean;
  id?: string;
}) {
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section className={`panel ${className}`} aria-labelledby={headingId} id={id}>
      <header className="panel-head">
        <h2 className="panel-title" id={headingId}>
          {title}
        </h2>
        <div className="row">
          {meta && <span className="panel-meta">{meta}</span>}
          {actions}
        </div>
      </header>
      <div className={`panel-body ${flush ? 'flush' : ''}`}>{children}</div>
    </section>
  );
}

export function PageHead({
  kicker,
  title,
  sub,
  actions,
}: {
  kicker: string;
  title: string;
  sub?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        <div className="page-kicker">{kicker}</div>
        <h1>{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export const SeverityChip = ({ severity }: { severity: Severity }) => (
  <span className={`chip sev-${severity}`}>{SEVERITY_LABEL[severity]}</span>
);
export const BandChip = ({ band }: { band: ScoreBand }) => (
  <span className={`chip band-${band}`}>{BAND_LABEL[band]}</span>
);
export const StatusChip = ({ status }: { status: CheckStatus }) => (
  <span className={`chip st-${status}`}>{STATUS_LABEL[status]}</span>
);
export const ExceptionChip = ({ status }: { status: ExceptionStatus }) => (
  <span className={`chip st-${status}`}>{EXCEPTION_LABEL[status]}</span>
);

export function BandBar({ bands, total }: { bands: Record<ScoreBand, number>; total: number }) {
  const order: ScoreBand[] = ['healthy', 'watch', 'at-risk', 'critical'];
  return (
    <div
      className="bandbar"
      role="img"
      aria-label={order.map((b) => `${BAND_LABEL[b]} ${bands[b]}`).join(', ')}
    >
      {order.map((b) => (
        <i key={b} className={`b-${b}`} style={{ width: `${total ? (bands[b] / total) * 100 : 0}%` }} />
      ))}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children}
    </div>
  );
}
