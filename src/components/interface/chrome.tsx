"use client";
import Link from "next/link";
import { Fragment } from "react";
import { Icon } from "@/components/genome/icons";

export const researchViews = [
  { id: "connectome", label: "Connectome", description: "Researchers & coauthors", href: "/", icon: "connectome", tone: "violet" },
  { id: "latest", label: "Latest research", description: "Publications & data freshness", href: "/latest", icon: "source", tone: "cyan" },
  { id: "atlas", label: "Collaboration atlas", description: "Connections across fields", href: "/atlas#atlas", icon: "chord", tone: "indigo" },
  { id: "footprint", label: "Global footprint", description: "Institutional bylines", href: "/atlas#footprint", icon: "globe", tone: "cyan" },
  { id: "evolution", label: "Evolution", description: "Publication dates & coverage", href: "/atlas#evolution", icon: "timeline", tone: "blue" },
  { id: "discovery", label: "Discovery", description: "Evidence for new connections", href: "/atlas#discovery", icon: "discovery", tone: "violet" },
] as const;
export type ResearchView = typeof researchViews[number]["id"];

export function BrandGlyph({ size = 28 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M16 16 8 8M16 16 25 7M16 16 27 24M16 16 8 26M8 8 3 9M8 8 9 3M25 7 29 8M8 26 3 24" stroke="currentColor" strokeWidth="1.15"/><circle cx="16" cy="16" r="3.6" fill="currentColor"/><circle cx="8" cy="8" r="1.7" fill="currentColor"/><circle cx="25" cy="7" r="1.5" fill="currentColor"/><circle cx="27" cy="24" r="1.7" fill="currentColor"/><circle cx="8" cy="26" r="1.5" fill="currentColor"/></svg>;
}

export function ProductHeader({ active, publications, coverageOpen, onCoverage, corpus = false }: { corpus?: boolean; active: ResearchView; publications: number; coverageOpen: boolean; onCoverage: () => void }) {
  const view = researchViews.find(v => v.id === active)!;
  return <>
    <header className="workspace-header">
      <Link href="/" className="product-brand" aria-label="Neuravium home"><BrandGlyph/><span>Neura<span>vium</span><small>Research intelligence</small></span></Link>
      <button className="workspace-coverage" aria-label="Dataset coverage and methodology" aria-expanded={coverageOpen} onClick={onCoverage} title="Read dataset scope, affiliations and data limitations"><span className="pilot-indicator"/><span>{corpus ? "Indexed corpus" : "Limited pilot"}<small>{publications.toLocaleString("en-US")} publications</small></span><Icon name="info" size={17}/></button>
    </header>
    <nav className="workspace-nav" aria-label="Research views">
      <div className="nav-heading">Explore research</div>
      {researchViews.map(v => <Fragment key={v.id}>{v.id === 'atlas' && <div className="nav-section">Analytical views</div>}<Link className={`nav-view tone-${v.tone}`} href={v.href} onClick={e => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && v.href.startsWith("/atlas#") && window.location.pathname.replace(/\/$/, "") === "/atlas") { e.preventDefault(); window.location.hash = v.href.split("#")[1]; } }} aria-label={v.label} aria-current={active === v.id ? "page" : undefined} title={v.description}><span className="nav-view-icon"><Icon name={v.icon} size={20}/></span><span className="nav-view-label">{v.label}<small>{v.description}</small></span></Link></Fragment>)}
      <div className="nav-guide"><button onClick={() => document.getElementById(active==='latest'?'publication-search':'researcher-search')?.focus()}><Icon name="search" size={16}/>{active==='latest'?'Search publications':'Find a researcher'}<kbd>⌘ K</kbd></button><p>{active==='latest'?'Titles, researchers and source topics.':'Search the full index, beyond the visible network.'}</p></div>
      <div className="nav-source"><span className={`nav-view-icon tone-${view.tone}`}><BrandGlyph size={20}/></span><span>Real data. Limited scope.<small>OpenAlex · {publications.toLocaleString("en-US")} {corpus ? "accepted records" : "work pilot"}</small></span><button aria-label="About this dataset" onClick={onCoverage}><Icon name="info" size={16}/></button></div>
    </nav>
  </>;
}

export function ViewHeading({ title, description, children }: { title: string; description: string; children?: React.ReactNode }) {
  return <header className="view-heading"><div><h1>{title}</h1><p>{description}</p></div><div className="view-actions">{children}</div></header>;
}
