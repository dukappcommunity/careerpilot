import { GuidePage, GuidesIndexPage, LandingPage, HowItWorksPage, FaqPage, AboutPage, EditorialPolicyPage, PrivacyPage, TermsPage, NotFoundPage, GonePage } from './pages/StaticPages';
import { IndexPage, ListingPage } from './pages/ListingPages';

const PAGES = {
  landing: LandingPage, 'how-it-works': HowItWorksPage, faq: FaqPage, about: AboutPage, 'editorial-policy': EditorialPolicyPage, privacy: PrivacyPage, terms: TermsPage,
  index: IndexPage, listing: ListingPage, guides: GuidesIndexPage, guide: GuidePage, notfound: NotFoundPage, gone: GonePage,
};

/** Same component tree on the edge and at build time (public pages ship without client JS: see entry-client.js). */
export default function PublicApp({ page, data }) {
  const Page = PAGES[page] ?? NotFoundPage;
  return <Page data={data} />;
}
