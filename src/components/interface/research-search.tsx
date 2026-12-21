"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { GenomeData, Researcher } from "@/lib/genome/types";
import { searchResearchers } from "@/lib/genome/graph";
import { Icon } from "@/components/genome/icons";
import { affiliationLabel } from "@/components/genome/profile";
import { researchViews } from "./chrome";

type Props = { data: GenomeData | null; onSelect: (id: string) => void; onActivate?: () => void; children?: React.ReactNode; error?: string; remote?: boolean };
export function ResearchSearch({ data, onSelect, onActivate, children, error, remote = false }: Props) {
  const router = useRouter(), input = useRef<HTMLInputElement>(null), host = useRef<HTMLDivElement>(null);
  const id = useId().replaceAll(":", "");
  const [query, setQuery] = useState(""), [open, setOpen] = useState(false), [active, setActive] = useState(0);
  const [response, setResponse] = useState<{ query: string; rows: Researcher[]; error?: string }>({ query: "", rows: [] });
  const local = useMemo(() => !remote && data ? searchResearchers(data.researchers, query, 10) : [], [data, query, remote]);
  const results = remote ? response.query === query ? response.rows : [] : local;
  const ready = remote ? response.query === query : !!data;
  useEffect(() => {
    if (!remote || !query.trim()) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/genome/search?q=${encodeURIComponent(query)}`, { signal: abort.signal }).then(async r => {
        if (!r.ok) throw new Error("Search unavailable");
        const value = await r.json(); setResponse({ query, rows: value.researchers });
      }).catch(e => { if (e.name !== "AbortError") setResponse({ query, rows: [], error: "Search could not be loaded. Type again to retry." }); });
    }, 120);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [remote, query]);
  const commands = !query.trim(), count = commands ? researchViews.length : results.length;
  function choose(index: number) {
    if (commands) { const view = researchViews[index]; if (view) { setOpen(false); input.current?.blur(); if (view.href.startsWith("/atlas#") && window.location.pathname.replace(/\/$/, "") === "/atlas") window.location.hash = view.href.split("#")[1]; else router.push(view.href); } }
    else if (results[index]) { const person = results[index]; setQuery(""); setOpen(false); input.current?.blur(); onSelect(person.id); }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.matches("input,textarea,select") || e.target.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" || !typing && e.key === "/") { e.preventDefault(); input.current?.focus(); }
      if (e.key === "Escape") { setOpen(false); setQuery(""); }
    };
    const outside = (e: PointerEvent) => { if (!host.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", key); window.addEventListener("pointerdown", outside);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("pointerdown", outside); };
  }, []);
  useEffect(() => { host.current?.querySelector(`#${id}-option-${active}`)?.scrollIntoView({ block: "nearest" }); }, [active, id]);
  return <div className="research-search" ref={host}>
    <div className="research-search-field"><Icon name="search" size={19}/><input ref={input} id="researcher-search" role="combobox" aria-label="Search researcher names" aria-expanded={open} aria-autocomplete="list" aria-controls={`${id}-results`} aria-activedescendant={open && count ? `${id}-option-${active}` : undefined} placeholder="Find a researcher by name or ID…" maxLength={128} value={query} autoComplete="off" onFocus={() => { setActive(0); setOpen(true); onActivate?.(); }} onChange={e => { setQuery(e.target.value); setActive(0); setOpen(true); }} onKeyDown={e => {
      if (e.key === "ArrowDown") { e.preventDefault(); setActive(i => Math.max(0, Math.min(count - 1, i + 1))); setOpen(true); }
      if (e.key === "ArrowUp") { e.preventDefault(); setActive(i => Math.max(0, i - 1)); }
      if (e.key === "Enter" && open && count) { e.preventDefault(); choose(active); }
      if (e.key === "Escape") { e.stopPropagation(); setOpen(false); setQuery(""); input.current?.blur(); }
    }}/>{query ? <button className="icon-button" aria-label="Clear search" onClick={() => { setQuery(""); setActive(0); input.current?.focus(); }}><Icon name="close" size={14}/></button> : <kbd>⌘ K</kbd>}{children}</div>
    {open && <div className="research-palette" role="region" aria-label="Researcher search results"><div className="palette-caption"><span>{commands ? "Jump to a research view" : "Researchers in the full index"}</span><small role="status" aria-live="polite">{commands ? `${researchViews.length} views` : ready ? `${results.length} matches shown` : "Searching…"}</small></div>
      <div id={`${id}-results`} role="listbox" aria-label={commands ? "Research views" : "Researcher matches"}>
        {commands ? researchViews.map((view, i) => <button role="option" tabIndex={-1} aria-selected={active === i} id={`${id}-option-${i}`} key={view.id} onMouseEnter={() => setActive(i)} onClick={() => choose(i)}><span className="palette-icon"><Icon name={view.icon} size={18}/></span><span><strong>{view.label}</strong><small>Open research view</small></span><Icon name="arrow" size={14}/></button>) : results.map((person, i) => <button role="option" tabIndex={-1} aria-selected={active === i} id={`${id}-option-${i}`} key={person.id} onMouseEnter={() => setActive(i)} onClick={() => choose(i)}><span className={`palette-person ${person.affiliation}`}>{person.name.split(" ").filter(Boolean).map(s => s[0]).slice(0, 2).join("")}</span><span><strong>{person.name}</strong><small>{affiliationLabel[person.affiliation]}</small></span><span className="palette-count">{person.publications.length}<small>works</small></span></button>)}
      </div>
      {!commands && !results.length && <div className="palette-empty"><Icon name="search" size={24}/><strong>{ready ? "No researcher found" : "Loading the researcher index"}</strong><p>{ready ? "Try a surname or another observed name variant." : "Search covers the entire indexed population, beyond the visible network."}</p></div>}
      {(error || response.query === query && response.error) && <p className="palette-error" role="alert">{error || response.error}</p>}
      <footer><span><kbd>↑</kbd><kbd>↓</kbd> navigate <kbd>↵</kbd> open</span><span>Esc to close</span></footer>
    </div>}
  </div>;
}
