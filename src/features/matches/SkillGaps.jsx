// Skill-gap insights: skills your matches ask for most that your profile lacks, with free resources.
// "I have this" adds the skill to the profile (it was simply missing); "Learn free" opens a free course.
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Check, ExternalLink, Plus, TrendingUp } from 'lucide-react';
import { toast } from '@/lib/toast';
import { skillGaps } from '@core/skillgaps.js';
import { canonicalSkills } from '@core/skills.js';
import { useMatches } from '@/hooks/useMatches';
import { useProfile, useSaveProfile } from '@/hooks/useProfile';

export default function SkillGaps({ compact = false }) {
  const { data: matches } = useMatches({ minScore: 50, limit: 100 });
  const { data: profile } = useProfile();
  const saveProfile = useSaveProfile();
  const [added, setAdded] = useState([]);
  const gaps = useMemo(() => skillGaps(matches ?? [], profile?.data ?? {}, compact ? 3 : 6), [matches, profile, compact]);
  if (!gaps.length) return null;
  const pool = (matches ?? []).filter((m) => m.state !== 'dismissed' && m.opportunity).length;
  const top = Math.max(...gaps.map((g) => g.count));

  const addSkill = (skill) => {
    const current = profile?.data?.skills ?? [];
    const names = canonicalSkills([...current.map((s) => s.name), skill]);
    const merged = names.map((n) => current.find((s) => s.name.toLowerCase() === n) ?? { name: n, level: null });
    setAdded((a) => [...a, skill]);
    saveProfile.mutate({ data: { ...profile.data, skills: merged } }, {
      onSuccess: () => toast.success(`Added ${skill} to your skills. Matches will update.`),
      onError: () => setAdded((a) => a.filter((x) => x !== skill)),
    });
  };

  return (
    <section className={`sg${compact ? ' sg--compact' : ''}`} aria-labelledby="gaps-h">
      <header className="sg__head">
        <span className="pf-group__icon" style={{ background: 'var(--lavender)' }} aria-hidden="true"><TrendingUp size={18} /></span>
        <div style={{ minWidth: 0 }}>
          <h2 id="gaps-h" className="sg__title">Skills to grow</h2>
          <p className="hint">{compact ? 'Most requested in your matches.' : `What your ${pool} recent matches ask for most that isn't on your profile yet.`}</p>
        </div>
        {compact && <Link className="link small sg__more" to="/app/profile#skills">See all</Link>}
      </header>
      <ol className="sg__list">
        {gaps.map((g, i) => {
          const isAdded = added.includes(g.skill);
          return (
            <li key={g.skill} className="sg__item" data-added={isAdded}>
              <span className="sg__rank" aria-hidden="true">{i + 1}</span>
              <div className="sg__body">
                <div className="sg__line">
                  <strong className="sg__skill">{g.skill}</strong>
                  <span className="hint">{g.count} of {pool} matches{pool ? ` · ${Math.round(g.share * 100)}%` : ''}</span>
                </div>
                <span className="sg__bar" aria-hidden="true"><span style={{ width: `${(g.count / top) * 100}%` }} /></span>
                {!compact && <span className="hint sg__res">Suggested course: {g.resource.label}</span>}
              </div>
              <div className="sg__actions">
                {isAdded
                  ? <span className="ab-status ab-status--ok"><Check size={12} strokeWidth={3} aria-hidden="true" /> Added</span>
                  : <button type="button" className="btn btn-sm" onClick={() => addSkill(g.skill)} disabled={saveProfile.isPending}><Plus size={14} aria-hidden="true" /> I have this<span className="sr-only">: {g.skill}</span></button>}
                <a className="btn btn-sm btn-primary" href={g.resource.url} target="_blank" rel="noopener noreferrer">Learn free<span className="sr-only">: {g.skill} ({g.resource.label}, opens in a new tab)</span> <ExternalLink size={13} aria-hidden="true" /></a>
              </div>
            </li>
          );
        })}
      </ol>
      {!compact && <p className="hint">Already know one of these? <strong>I have this</strong> adds it to your profile and re-scores your matches. Courses are free and open in a new tab.</p>}
    </section>
  );
}
