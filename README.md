# Neuravium

**A 3D map of how Vanderbilt researchers connect, built from 173,206 real publications.**

**Live site:** https://neuravium.northcentralus.cloudapp.azure.com/

![Neuravium research connectome](docs/screenshot.jpg)

Search any researcher, click a node, and see their real papers, topics and coauthors. Every node and link comes from a source record in [OpenAlex](https://openalex.org). Nothing is invented or inferred.

## What it does

- **Research connectome.** An interactive 3D network of researchers and their coauthorship links (Three.js, WebGL). It shows 240 to 800 researchers at a time, and search covers all 423,302 researcher IDs in the index.
- **Researcher profiles.** Publications, topics, affiliations and coauthors, loaded on demand from a local SQLite index.
- **Collaboration atlas.** Chord diagram of which fields publish together, with the papers behind every ribbon.
- **Global footprint, Evolution and Latest research.** Country-level collaboration, topic trends over time, and recent papers with source dates.
- **Discovery.** Explainable suggestions: similar-interest researchers who have never published together, cross-field connectors, and mentor leads for undergraduates. Each suggestion shows its formula and supporting papers.

## How it works

| Layer | What it uses |
| --- | --- |
| Data pipeline | Python standard library. Collects OpenAlex metadata with caching, rate limits and a hard budget, then builds an immutable, validated snapshot |
| Storage | Read-only SQLite projection (about 2.4 GB, not in this repo) |
| App | Next.js 16, React 19, TypeScript, Three.js, D3 |
| Hosting | One 1 GiB ARM64 Linux VM on Azure, behind nginx with TLS |

More detail: [architecture](docs/ARCHITECTURE.md), [data methodology](docs/DATA_METHODOLOGY.md), [data schema](docs/DATA_SCHEMA.md), [visualization](docs/VISUALIZATION.md), [discovery methods](docs/INTELLIGENCE.md), [performance](docs/PERFORMANCE.md).

## What broke, and how I fixed it

- **Slow 3D camera.** Rotating and zooming ran at about 35 FPS. A demand-driven 60 Hz render scheduler, plus lower bloom resolution only while the camera moves, brought it to about 60 FPS on my laptop without removing any visual effect.
- **503 errors on a 1 GiB server.** The viewer fired too many parallel requests and the small VM ran out of headroom. Capping upstream requests at 8 at a time fixed it, and a 47-check live test now guards it.
- **Identity is messy.** OpenAlex can split one person into several IDs or merge two people into one. The app never merges people by name, labels source IDs as unverified, and flags 4,907 known ORCID conflicts instead of hiding them.
- **Counting honestly.** 173,175 records are not 173,175 peer-reviewed papers. The app shows the 25 work types, including 9 retraction notices, and separates undated and future-dated records instead of silently counting them.

## Data and rights

- Publication metadata comes from OpenAlex under CC0. Researcher names and bylines are shown only for bibliographic discovery. Labels reflect historical bylines, not current appointments.
- Map coordinates include only sources cleared for reuse; see [attribution](data/reference/PUBLIC_RELEASE_ATTRIBUTION.md).
- The full research corpus is not included in this repository. Build it yourself with the pipeline in [`scripts/data/`](scripts/data/README.md).
- Third-party software notices: [`public/THIRD_PARTY_NOTICES.txt`](public/THIRD_PARTY_NOTICES.txt).

Independent, unofficial project. Not affiliated with or endorsed by Vanderbilt University or VUMC.

## Run locally

Requires Node.js 24, npm 11 and Python 3.10+. The full 173k-publication corpus uses the `--full` mode described in [scripts/data/README.md](scripts/data/README.md).

```sh
npm ci
python3 scripts/data/collect.py --expand --activate   # builds a 10,000-work sample from OpenAlex, free, no key needed
npm run dev                                          # http://localhost:3000
```

Validation: `npm run validate` runs Python tests, ESLint, strict TypeScript, a production build and Node tests. Some tests need a local data snapshot.

## Built with

I designed and directed this project and built it with OpenAI Codex as my coding agent.

**Author:** Mojeb Rahman Zameeri · Vanderbilt University, Class of 2030
