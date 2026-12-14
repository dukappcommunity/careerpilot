// Listing descriptions: Markdown converted from source HTML at ingestion, rendered with raw HTML disabled.
import ReactMarkdown from 'react-markdown';

const safeUrl = (url) => (/^(https?:|mailto:)/i.test(url) ? url : '');

export default function Markdown({ children }) {
  return (
    <div className="prose">
      <ReactMarkdown
        skipHtml
        urlTransform={safeUrl}
        components={{
          a: ({ href, children: c }) => <a href={href} target="_blank" rel="noopener noreferrer nofollow">{c}</a>,
          img: () => null,
        }}
      >
        {children ?? ''}
      </ReactMarkdown>
    </div>
  );
}
