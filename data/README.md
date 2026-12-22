# Research data

[Explore Neuravium](https://neuravium.northcentralus.cloudapp.azure.com/) to use the hosted index. The repository contains the collector, application and supporting reference files. The generated index and processed snapshots stay outside Git.

## Which dataset am I looking at?

| Dataset | Purpose |
| --- | --- |
| Hosted research index | The December 2026 release contains 173,206 accepted OpenAlex records. Check the site's coverage panel for dates and exclusions. |
| Local expansion | A reproducible sampling procedure targets 10,000 works, 625 per year from 2010 through 2025. This sample supports development and may differ from earlier runs as OpenAlex changes. |
| Pilot | The original 500-work sample served as a small development and regression fixture. |

[active.json](active.json) records a snapshot identifier, a fallback and a validation report path. The checked-in pointer refers to a full corpus build. A fresh clone lacks those generated files. Building and activating a local sample replaces the pointer in your working tree.

## Build the local sample

From the repository root, follow the [setup instructions](../README.md#run-locally). The [pipeline guide](../scripts/data/README.md) describes sampling, quotas, interrupted runs and the separate full collection process. Keep local activation changes out of commits.

## Files on disk

- `processed/` holds generated snapshots. Preserve a validated snapshot before switching datasets.
- `raw/openalex/` stores response caches. The expansion and full collection keep separate progress records so interrupted runs can resume.
- [Location attribution](reference/PUBLIC_RELEASE_ATTRIBUTION.md) explains the geographic reference data.

A record can represent a journal article, preprint, notice or another work type. A researcher ID identifies an OpenAlex entry and can have identity conflicts. See the [methodology](../docs/DATA_METHODOLOGY.md) and [schema](../docs/DATA_SCHEMA.md) before interpreting counts.
