// Pastel card (Image 2 pattern): coloured top with date chip, bookmark and score; white bottom with pay, place and "Details".
import { memo } from 'react';
import { Link } from 'react-router';
import { Bookmark, BookmarkCheck, MapPin, X } from 'lucide-react';
import { CATEGORY_LABEL, EMPLOYMENT_LABEL, LEVEL_LABEL, countryName, fmtDate, initials, payLabel, workLabel } from '@/lib/format';
import { DeadlineChip, ScoreBadge } from './ui';

function tagsFor(o) {
  if (o.type === 'scholarship') return [o.funding_type === 'full' ? 'Fully funded' : o.funding_type === 'partial' ? 'Partially funded' : null, ...(o.degree_levels ?? []).map((l) => LEVEL_LABEL[l])].filter(Boolean).slice(0, 4);
  return [workLabel(o), ['full_time', 'part_time'].includes(o.employment_type) ? null : EMPLOYMENT_LABEL[o.employment_type], o.seniority && o.seniority[0].toUpperCase() + o.seniority.slice(1), ...(o.skills ?? []).slice(0, 2)].filter(Boolean).slice(0, 4);
}

export const OpportunityCard = memo(function OpportunityCard({ o, score, reasons, matchState, onBookmark, onDismiss, onPrefetch, variant = 'grid', rates, currency }) {
  const href = `/app/opportunities/${o.id}`;
  const pay = o.type === 'job' ? payLabel(o, { currency, rates }) : null;
  const place = o.type === 'scholarship' ? countryName(o.host_country) : o.allowed_timezones?.length ? `${o.allowed_timezones[0]}${o.allowed_timezones.length > 1 ? ` to ${o.allowed_timezones.at(-1)}` : ''}` : (o.locations ?? [])[0];
  const saved = matchState === 'saved';
  const why = (reasons ?? []).join(' · ');

  if (variant === 'list') {
    return (
      <article className={`list-row cat-${o.category}`} onMouseEnter={() => onPrefetch?.(o.id)} onFocus={() => onPrefetch?.(o.id)}>
        <div className="logo-circle" style={{ background: 'var(--cat)', color: 'var(--pastel-ink)' }} aria-hidden="true">{initials(o.organization)}</div>
        <div style={{ minWidth: 0 }}>
          <Link to={href} className="card-title" style={{ fontSize: 17, textDecoration: 'none' }}>{o.title}</Link>
          <div className="muted small">{o.organization} · {place ?? 'Anywhere'} {pay ? `· ${pay.base}` : ''}</div>
        </div>
        <div className="row"><ScoreBadge score={score} title={why} /><DeadlineChip deadline={o.deadline} /></div>
      </article>
    );
  }

  return (
    <article className={`opp-card cat-${o.category}`} onMouseEnter={() => onPrefetch?.(o.id)} onFocus={() => onPrefetch?.(o.id)}>
      <div className="opp-card__top">
        <div className="spread">
          <span className="chip">{o.posted_at ? fmtDate(o.posted_at, undefined, 'd MMM') : CATEGORY_LABEL[o.category]}</span>
          <div className="row card-actions" style={{ gap: 6 }}>
            <ScoreBadge score={score} title={why || undefined} />
            {onBookmark && (
              <button className="btn icon-btn btn-sm bookmark" style={{ width: 36, height: 36, minHeight: 36 }} aria-pressed={saved} aria-label={saved ? 'Remove bookmark' : 'Bookmark'} onClick={() => onBookmark(o)}>
                {saved ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
              </button>
            )}
            {onDismiss && (
              <button className="btn icon-btn btn-sm bookmark" style={{ width: 36, height: 36, minHeight: 36 }} aria-label="Not relevant" onClick={() => onDismiss(o)}>
                <X size={16} />
              </button>
            )}
          </div>
        </div>
        <div className="spread" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
          <div style={{ minWidth: 0 }}>
            <div className="opp-card__org">{o.organization}</div>
            <h3 className="opp-card__title"><Link to={href}>{o.title}</Link></h3>
          </div>
          <div className="logo-circle" aria-hidden="true">{o.logo_url ? <img src={o.logo_url} alt="" width="40" height="40" loading="lazy" /> : initials(o.organization)}</div>
        </div>
        {why && <p className="small" title={why} style={{ opacity: 0.85 }}>{reasons[0]}</p>}
        <div className="tags">{tagsFor(o).map((t) => <span key={t} className="tag">{t}</span>)}</div>
      </div>
      <div className="opp-card__bottom">
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>{pay ? pay.base : o.type === 'scholarship' ? <DeadlineChip deadline={o.deadline} /> : 'Pay not listed'}</div>
          <div className="muted small row" style={{ gap: 4 }}><MapPin size={12} aria-hidden="true" />{place ?? 'Anywhere'}</div>
        </div>
        <Link to={href} className="btn btn-primary btn-sm" tabIndex={-1} aria-hidden="true">Details</Link>
      </div>
    </article>
  );
});
