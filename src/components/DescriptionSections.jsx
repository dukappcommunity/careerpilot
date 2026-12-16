// A job posting re-organized into four sections by the AI step, from the original posting only.
// Shown on the public listing page and in the app. Sections the posting does not cover are left out.
import { Building2, Gift, ListChecks, UserCheck } from 'lucide-react';

const PARTS = [
  ['responsibilities', 'What you will be doing', ListChecks],
  ['requirements', 'What we are looking for', UserCheck],
  ['offer', 'What we offer', Gift],
];

export default function DescriptionSections({ sections, organization, headingLevel = 2 }) {
  if (!sections) return null;
  const H = `h${headingLevel}`;
  const parts = PARTS.filter(([k]) => sections[k]?.length);
  if (!sections.about_company && !parts.length) return null;
  return (
    <div className="desc-sections">
      {sections.about_company && (
        <section className="desc-section">
          <H className="desc-section__h"><Building2 size={17} aria-hidden="true" /> {`About ${organization || 'the company'}`}</H>
          <p>{sections.about_company}</p>
        </section>
      )}
      {parts.map(([k, title, Icon]) => (
        <section key={k} className="desc-section">
          <H className="desc-section__h"><Icon size={17} aria-hidden="true" /> {title}</H>
          <ul>{sections[k].map((item) => <li key={item}>{item}</li>)}</ul>
        </section>
      ))}
      {!sections.offer?.length && <p className="hint">The posting does not list pay or benefits. Check the official page.</p>}
    </div>
  );
}
