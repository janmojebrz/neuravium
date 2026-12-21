import Link from "next/link";
import { BrandGlyph } from "@/components/interface/chrome";

export default function NotFound() {
  return <main className="vandy-ui product-recovery">
    <Link href="/" className="product-brand"><BrandGlyph/><span>Neura<span>vium</span><small>Research intelligence</small></span></Link>
    <section><span className="status-label">404 · View unavailable</span><h1>This view could not be found.</h1><p>Return to the research pilot to explore its observed connections and source evidence.</p><div><Link className="control-button" href="/">Open connectome</Link><Link className="control-button" href="/atlas">Open collaboration atlas</Link></div></section>
    <small>Independent, unofficial research project · Not affiliated with or endorsed by Vanderbilt University.</small>
  </main>;
}
