// "Applications" stacked bar chart by month with the current month outlined (Image 1 pattern). Loaded lazily.
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis } from 'recharts';

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export default function ApplicationsChart({ data = [], year }) {
  const now = new Date();
  const current = year === now.getFullYear() ? now.getMonth() + 1 : null;
  const rows = data.map((d) => ({ ...d, label: MONTHS[d.month - 1] }));
  const total = rows.reduce((a, r) => a + r.submitted + r.progressing + r.closed, 0);
  return (
    <figure style={{ margin: 0 }}>
      <div style={{ height: 160 }} aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 0, left: 0, bottom: 0 }} barCategoryGap={4}>
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--ink-2)' }} interval={0} />
            <Tooltip cursor={{ fill: 'transparent' }} contentStyle={{ borderRadius: 12, border: '1px solid var(--line)', background: 'var(--surface)' }} labelFormatter={(_, p) => FULL[(p?.[0]?.payload?.month ?? 1) - 1]} />
            <Bar dataKey="submitted" name="Submitted" stackId="a" fill="#111111" radius={[0, 0, 6, 6]}>
              {rows.map((r) => <Cell key={r.month} stroke={r.month === current ? 'var(--accent)' : undefined} strokeWidth={r.month === current ? 2 : 0} />)}
            </Bar>
            <Bar dataKey="progressing" name="Interview / offer" stackId="a" fill="#7CC4F5" />
            <Bar dataKey="closed" name="Closed" stackId="a" fill="#D9D5FA" radius={[6, 6, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="small muted">
        {total ? `${total} applications sent in ${year}.` : `No applications sent in ${year} yet.`}
        <table className="sr-only">
          <thead><tr><th>Month</th><th>Submitted</th><th>Interview or offer</th><th>Closed</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.month}><td>{FULL[r.month - 1]}</td><td>{r.submitted}</td><td>{r.progressing}</td><td>{r.closed}</td></tr>)}</tbody>
        </table>
      </figcaption>
    </figure>
  );
}
