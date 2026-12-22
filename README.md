# Neuravium

**Explore Vanderbilt research through 173,206 OpenAlex records.**

[Open the interactive map](https://neuravium.northcentralus.cloudapp.azure.com/) · [How the data works](data/README.md) · [Run locally](#run-locally)

![Neuravium research connectome](docs/screenshot.jpg)

**Try it.** Search for a researcher, select a coauthor and inspect the papers they share. The 3D view shows a subset of the network so it stays responsive. Name search covers the full index.

Coauthorship links come from [OpenAlex](https://openalex.org) bylines. The Discovery views rank potential connections separately and show the evidence behind each suggestion.

## What it does

- **Research connectome.** An interactive 3D network of researchers and their coauthorship links (Three.js, WebGL). It shows 240 to 800 researchers at a time, with a limit of 2,400 visible links.
- **Researcher profiles.** Publications, topics, affiliations and coauthors, loaded on demand from a local SQLite index.
- **Collaboration atlas.** Chord diagram of which fields publish together, with the papers behind every ribbon.
- **Global footprint, Evolution and Latest research.** Country-level collaboration, topic trends over time, and recent papers with source dates.
- **Discovery.** Explainable suggestions: researchers with similar interests and no shared work in this index, cross-field connectors, and mentor leads for undergraduates. Each suggestion shows its formula and supporting papers.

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
- **Counting honestly.** The 173,206 records in this release include multiple work types, including retraction notices. The coverage panel distinguishes work types and flags date limitations so readers can interpret the total.

## Data and rights

- Publication metadata comes from OpenAlex under CC0. Researcher names and bylines are shown only for bibliographic discovery. Labels reflect historical bylines, not current appointments.
- Map coordinates include only sources cleared for reuse; see [attribution](data/reference/PUBLIC_RELEASE_ATTRIBUTION.md).
- The full research corpus is not included in this repository. Build it yourself with the pipeline in [`scripts/data/`](scripts/data/README.md).
- Third-party software notices: [`public/THIRD_PARTY_NOTICES.txt`](public/THIRD_PARTY_NOTICES.txt).

Independent, unofficial project. Not affiliated with or endorsed by Vanderbilt University or VUMC.

## Run locally

Use Node.js 24, npm 11 and Python 3.10+ from the repository root. The hosted index is too large to include here. On a fresh clone, generate a local sample before starting the app. This updates the local dataset pointer in [data/active.json](data/active.json).

```sh
npm ci
python3 scripts/data/collect.py --expand --activate
npm run dev
```

Open [localhost:3000](http://localhost:3000). The sample targets 10,000 records. Collection needs network access and is subject to OpenAlex limits. See the [pipeline guide](scripts/data/README.md) for resuming a run and the separate full collection process.

**Validation.** `npm run validate` runs Python tests, ESLint, strict TypeScript, a production build and Node tests. Some tests need a local data snapshot.

## Built with

I designed and directed this project and built it with OpenAI Codex as my coding agent.

**Author:** Mojeb Rahman Zameeri · Vanderbilt University, Class of 2030
