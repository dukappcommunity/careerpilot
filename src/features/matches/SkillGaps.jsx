// Skill-gap insights: skills your matches ask for most that your profile lacks, with free resources.
import { useMemo } from 'react';
import { Link } from 'react-router';
import { GraduationCap } from 'lucide-react';
import { skillGaps } from '@core/skillgaps.js';
import { useMatches } from '@/hooks/useMatches';
import { useProfile } from '@/hooks/useProfile';

export default function SkillGaps({ compact = false }) {
  const { data: matches } = useMatches({ minScore: 50, limit: 100 });
  const { data: profile } = useProfile();
  const gaps = useMemo(() => skillGaps(matches ?? [], profile?.data ?? {}, compact ? 3 : 6), [matches, profile, compact]);
  if (!gaps.length) return null;
  return (
    <section className="card stack-sm" aria-labelledby="gaps-h">
      <h2 id="gaps-h" className="row" style={{ fontSize: 17 }}><GraduationCap size={18} aria-hidden="true" /> Skills to grow</h2>
      <p className="small muted">Asked for most often in your matches, and not on your profile yet. If you already have one, <Link className="link" to="/app/profile#skills">add it to your profile</Link>.</p>
      <ul className="list-plain stack-sm">
        {gaps.map((g) => (
          <li key={g.skill} className="spread">
            <span><strong style={{ textTransform: 'capitalize' }}>{g.skill}</strong> <span className="muted small">in {g.count} of your matches</span></span>
            <a className="btn btn-sm" href={g.resource.url} target="_blank" rel="noopener noreferrer">{g.resource.label}</a>
          </li>
        ))}
      </ul>
    </section>
  );
}
