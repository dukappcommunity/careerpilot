// Tiny Markdown renderer for public listing pages (keeps the public JS budget small). It understands exactly the subset
// our ingestion produces: ## / ### headings, "- " lists, **bold**, *italic*, [links](https://...) and paragraphs.
// Output is React elements only: raw HTML is never rendered.

const INLINE = /(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\((?:https?:|mailto:)[^)\s]+\))/g;

function inline(text, keyBase) {
  return text.split(INLINE).filter(Boolean).map((part, i) => {
    const k = `${keyBase}-${i}`;
    if (part.startsWith('**')) return <strong key={k}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return <em key={k}>{part.slice(1, -1)}</em>;
    const m = part.match(/^\[([^\]]+)\]\(((?:https?:|mailto:)[^)\s]+)\)$/);
    if (m) return <a key={k} href={m[2]} rel="noopener noreferrer nofollow" target="_blank">{m[1]}</a>;
    return part;
  });
}

export default function MiniMarkdown({ children = '' }) {
  const blocks = String(children).split(/\n{2,}/);
  const out = [];
  blocks.forEach((block, bi) => {
    const lines = block.split('\n').filter((l) => l.trim());
    if (!lines.length) return;
    if (lines.every((l) => l.trim().startsWith('- '))) {
      out.push(<ul key={bi}>{lines.map((l, li) => <li key={li}>{inline(l.trim().slice(2), `${bi}-${li}`)}</li>)}</ul>);
      return;
    }
    for (const [li, l] of lines.entries()) {
      const t = l.trim();
      if (t.startsWith('### ')) out.push(<h3 key={`${bi}-${li}`}>{inline(t.slice(4), `${bi}-${li}`)}</h3>);
      else if (t.startsWith('## ')) out.push(<h2 key={`${bi}-${li}`}>{inline(t.slice(3), `${bi}-${li}`)}</h2>);
      else if (t.startsWith('- ')) out.push(<ul key={`${bi}-${li}`}><li>{inline(t.slice(2), `${bi}-${li}`)}</li></ul>);
      else out.push(<p key={`${bi}-${li}`}>{inline(t, `${bi}-${li}`)}</p>);
    }
  });
  return <div className="prose">{out}</div>;
}
