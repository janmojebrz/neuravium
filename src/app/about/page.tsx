import Link from 'next/link';
import styles from './about.module.css';
import { loadGenome } from '@/lib/genome/data';
import type { Metadata } from 'next';
export const metadata:Metadata={title:'Data rights & research accuracy | Neuravium'};
export const dynamic='force-dynamic';

export default async function About(){
 const {coverage}=await loadGenome();
 const corpus=coverage.corpus;
 const fmt=(n:number)=>n.toLocaleString("en-US");
 return <main className={`vandy-ui ${styles.page}`}>
  <header className={styles.header}><Link className={styles.brand} href="/">Neuravium<span>Research intelligence</span></Link><nav aria-label="Data rights navigation"><Link href="/">Connectome</Link><Link href="/latest">Latest research</Link><a href="#corrections">Corrections</a></nav></header>
  <article className={styles.document}>
   <h1>Data rights & research accuracy</h1>
   <p>Independent, unofficial research project. Not affiliated with, sponsored by or endorsed by Vanderbilt University, Vanderbilt University Medical Center or OpenAlex. Institutional names identify research sources and publication-time affiliations. Updated December 18, 2026.</p>
   <h2>What this dataset represents</h2>
   <p>The selected OpenAlex snapshot contains {fmt(coverage.publications)} accepted publication records and {fmt(coverage.researchers)} source researcher IDs. {corpus ? `Analyses use ${fmt(corpus.eligible)} records dated through ${corpus.asOf}; ${corpus.future} future-dated record is labelled and ${corpus.quarantined} records remain quarantined.` : "This is a limited sampled snapshot; see the coverage inspector for sampling allocation."} Eligible dates span {coverage.from}–{coverage.to}. This is incomplete source coverage, not a faculty directory or Vanderbilt’s entire research ecosystem.</p>
   <h2>Identity, affiliations & research leads</h2>
   <p>OpenAlex author profiles are automatically grouped publication records and can split one person or combine different people. Stable source IDs and reported ORCID-conflict warnings support review; they do not certify identity. VU and VUMC are distinct. All affiliations are historical publication evidence; current appointments are unverified.</p>
   <p>Collaboration suggestions use shared source topics and no joint accepted byline between source IDs. They are hypotheses, not observed collaborations, consent or proof that people have never worked together. Mentor leads reflect recent direct-VU publications, not verified faculty status, undergraduate supervision, openings or willingness. Check an official lab or department page and the underlying papers before acting. Retraction status is not captured by this projection and must be verified at the publisher.</p>
   <p>Shares, field balance and historical changes describe this source index. They are not quality rankings, causal findings, statistical significance or audited institutional growth. Methods, denominators and supporting publications appear in each analytical view.</p>
   <h2>Metadata & copyright</h2>
   <p>OpenAlex explicitly permits storing, indexing, displaying and redistributing its <a href="https://help.openalex.org/access/pricing/">CC0 metadata</a>, including commercial reuse without written consent; its service terms govern API access separately. This does not clear third-party rights in linked papers, PDFs, abstracts, publisher pages or trademarks. The application displays bibliographic metadata and links out; it does not serve raw caches or full-text copies.</p>
   <h2>Privacy</h2>
   <p>The application uses public research names, IDs, bylines and publication metadata. It has no application analytics, advertising, account registration or tracking cookies. Local search runs against the project database, not a live OpenAlex search. Server/framework logs may contain request URLs, search terms, IP addresses and technical information. Opening an external source link uses that site’s policies; outbound referrers are suppressed.</p>
   <p>Research topics and institutional countries must not be interpreted as a person’s health, protected traits, nationality, travel or private circumstances. No student records, patient data or private contact directories are part of the application.</p>
   <h2 id="corrections">Corrections, objections & rights requests</h2>
   <p>Privacy, correction and removal requests: <a href="mailto:rahmanmojebz@gmail.com">rahmanmojebz@gmail.com</a>, monitored by the independent project maintainer. Include the OpenAlex author/work IDs, what is inaccurate or objectionable, and a public supporting source when appropriate. Do not post private evidence or identity documents publicly. Handling targets are acknowledgement within 3 calendar days and a substantive decision within 20, subject to any shorter applicable legal deadline.</p>
   <p>Documented retention targets are 7 days for routine diagnostics, 30 for necessary security logs, and 90 days after closure for detailed request evidence; a minimal decision record is reviewed after one year. Raw provenance caches are reviewed every 30 days for minimization. The maintainer has reviewed this limited US-focused research-discovery use; privacy-law applicability and individual rights require case-specific assessment. No automatic deletion is enabled; necessary holds and legal rights require case-specific assessment.</p>
   <p>Upstream mistakes can also be reported using <a href="https://help.openalex.org/how-to/author-profile-privacy/">OpenAlex’s author correction process</a>. An upstream fix does not automatically update this pinned copy; the maintainer must evaluate local remediation separately. Applicable correction, objection, restriction or removal requests need review. Preserving provenance is not a reason to ignore legal obligations.</p>
   <h2 id="geography">Geographic sources & credits</h2>
   <p>Land outlines: <a href="https://www.naturalearthdata.com/about/terms-of-use/">Natural Earth, public domain</a>. Four reviewed institution positions: OpenAlex CC0 metadata (VU/VUMC); <a href="https://www.geonames.org/export/">GeoNames</a>, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> (Oxford, record 11524648 via Mapcarta; numeric coordinates unchanged); and Government of Canada NPRI facility 11865 (Toronto, 2022). Contains information licensed under the <a href="https://open.canada.ca/en/open-government-licence-canada">Open Government Licence – Canada</a>. No provider endorsement is implied.</p>
   <p>Melbourne, Imperial and Seoul positions are withheld pending separate reuse/export review; their institutional and country-level publication evidence remains included. Original references are retained for provenance. Coordinates are representative campus/city points, not researcher locations. Each map selection links its precise source. Coordinate reuse terms remain source-specific, not blanket CC0. <a href="/geo/ATTRIBUTION.md">Geographic attribution and selection details</a>.</p>
   <h2>Software & typography</h2>
   <p><a href="/THIRD_PARTY_NOTICES.txt">Third-party software copyright and licence notices</a> accompany the installed dependency inventory, including vendored and five supplemental upstream notices. Geist is unmodified font software under the <a href="/fonts/OFL.txt">SIL Open Font License 1.1</a>. LGPL/MPL obligations depend on the actual distributed artifact; a native binary or container release still requires corresponding-source and relinking review. These licences do not license the project’s own code, branding or research content.</p>
  </article>
 </main>;
}
