export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    present: <><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><path d="M8 8h8v8H8z"/></>,
    external: <><path d="M14 3h7v7m0-7L10 14M10 5H4v15h15v-6"/></>,
    connectome: <><path d="m12 12-6-6m6 6 6-7m-6 7 7 6m-7-6-7 7"/><circle cx="12" cy="12" r="2.5"/><circle cx="6" cy="6" r="1.3"/><circle cx="18" cy="5" r="1.3"/><circle cx="19" cy="18" r="1.3"/><circle cx="5" cy="19" r="1.3"/></>,
    chord: <><circle cx="12" cy="12" r="8.5"/><path d="M7 5c0 8 6 6 10 14M4 12c9 0 6-6 14-6M7 19c1-6 9-1 13-7"/></>,
    timeline: <><path d="M4 4v16h17M7 15l4-6 4 3 5-7"/><path d="M7 20v-2m6 2v-2m6 2v-2"/></>,
    discovery: <><circle cx="9" cy="12" r="6"/><circle cx="15" cy="12" r="6"/><path d="m10 10 4 4m0-4-4 4"/></>,
    source: <><path d="M6 3h9l4 4v14H6V3Zm8 0v5h5M9 12h7M9 16h5"/></>,
    layers: <><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></>,
    close: <path d="m6 6 12 12M6 18 18 6"/>,
    plus: <path d="M12 5v14M5 12h14"/>, minus: <path d="M5 12h14"/>,
    focus: <><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><circle cx="12" cy="12" r="3"/></>,
    sliders: <><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/></>,
    pause: <path d="M8 5v14M16 5v14"/>, play: <path d="m8 5 11 7-11 7Z"/>,
    arrow: <path d="M5 12h14m-6-6 6 6-6 6"/>,
    chevron: <path d="m9 5 7 7-7 7"/>, info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/></>,
    globe: <><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></>,
    list: <path d="M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1"/>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] || paths.globe}</svg>;
}
