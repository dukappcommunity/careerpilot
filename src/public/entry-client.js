// Public pages ship as complete HTML with no JavaScript: React 19's react-dom alone (~60 KB gzipped) would exceed the
// 70 KB public budget, and these pages need no client-side interactivity (search is a plain GET form, the rest are links).
// This entry only carries the stylesheet; the components still render on the edge and at build time.
import '@/styles/tokens.css';
import '@/styles/base.css';
import './public.css';
