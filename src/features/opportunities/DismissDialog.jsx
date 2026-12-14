import { useState } from 'react';
import { Dialog } from '@/components/ui';

const REASONS = [
  ['wrong_skills', 'Not my skills'],
  ['wrong_level', 'Wrong level / experience'],
  ['wrong_location', 'Time zone or location does not work'],
  ['wrong_pay', 'Pay or funding too low'],
  ['company', "Don't show this organisation again"],
  ['not_interested', 'Just not interested'],
];

/** "Not relevant" with a reason; the reason tunes personal weights or the exclusion list. */
export default function DismissDialog({ target, onClose, onConfirm }) {
  const [reason, setReason] = useState('not_interested');
  return (
    <Dialog open={!!target} onClose={onClose} title="Not relevant?">
      <form className="stack" onSubmit={(e) => { e.preventDefault(); onConfirm(reason); }}>
        <p className="muted">Tell us why and we will tune your future matches.</p>
        <fieldset className="stack-sm">
          <legend className="sr-only">Reason</legend>
          {REASONS.map(([k, label]) => (
            <label key={k} className="checkbox"><input type="radio" name="reason" value={k} checked={reason === k} onChange={() => setReason(k)} /> {label}{k === 'company' && target ? ` (${target.organization})` : ''}</label>
          ))}
        </fieldset>
        <div className="row"><button className="btn btn-primary">Hide it</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
      </form>
    </Dialog>
  );
}
