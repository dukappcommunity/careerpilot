// Numbered pagination shared by the public site and the app: 1 … 4 5 [6] 7 8 … 20.

/** Page numbers to show, with '…' for gaps. Always includes the first and last page. */
export function pageNumbers(current, last, around = 2) {
  if (!last || last < 1) return [1];
  const shown = new Set([1, last]);
  for (let p = current - around; p <= current + around; p++) if (p >= 1 && p <= last) shown.add(p);
  const sorted = [...shown].sort((a, b) => a - b);
  const out = [];
  for (const p of sorted) {
    const prev = out.at(-1);
    if (typeof prev === 'number' && p - prev === 2) out.push(prev + 1); // a one-page gap shows the number, not '…'
    else if (typeof prev === 'number' && p - prev > 2) out.push('…');
    out.push(p);
  }
  return out;
}

export const lastPage = (total, size) => Math.max(1, Math.ceil((Number(total) || 0) / size));
