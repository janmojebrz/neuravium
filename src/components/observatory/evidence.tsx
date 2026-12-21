"use client";
import { workTypeLabel } from "@/lib/genome/publication";
import { useState } from "react";
import type { AtlasPaper } from "@/lib/observatory/types";
export function PaperList({ papers, limit = 5 }: { papers: AtlasPaper[]; limit?: number }) {
  const [visible, setVisible] = useState(limit);
  return <div className="paper-list">{papers.slice(0, visible).map(p => <article key={p.id}><div className="paper-meta"><time>{p.date}{p.future ? " · Future-dated" : ""}</time><span>{p.type && `${workTypeLabel(p.type)} · `}{p.citations === null ? "Citations unavailable" : `${p.citations} citations`}</span></div><a href={p.doi?.startsWith("https://doi.org/") ? p.doi : `https://openalex.org/${p.id}`} target="_blank" rel="noreferrer">{p.title ?? "Untitled source publication"}<span aria-hidden="true"> ↗</span></a>{p.type === "retraction" && <p className="method-note">Source-classified retraction notice, not an original research finding. Check publisher context.</p>}</article>)}{!papers.length && <p className="muted">No publications for this selection.</p>}{visible < papers.length && <button className="subtle-action" onClick={() => setVisible(n => n + 50)}>Show next {Math.min(50, papers.length - visible)} publications</button>}</div>;
}
