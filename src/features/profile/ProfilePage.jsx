import { useEffect } from 'react';
import { useLocation } from 'react-router';
import ProfileEditor from './ProfileEditor';
import DocumentsPanel from './DocumentsPanel';
import { AnswerBank, PortfolioLinks } from './LinksAndAnswers';
import SkillGaps from '@/features/matches/SkillGaps';

export default function ProfilePage() {
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [hash]);
  return (
    <div className="stack">
      <h1 className="page-title">Your profile</h1>
      <p className="muted">Everything here powers your matches and applications. Nothing invented: drafts only use what you confirm here.</p>
      <section id="documents" className="section"><h2 className="card-title">Documents</h2><DocumentsPanel /></section>
      <section className="section"><ProfileEditor /></section>
      <section className="section"><SkillGaps /></section>
      <section id="links" className="section"><h2 className="card-title">Portfolio links</h2><PortfolioLinks /></section>
      <section id="answers" className="section"><h2 className="card-title">Answer bank</h2><AnswerBank /></section>
    </div>
  );
}
