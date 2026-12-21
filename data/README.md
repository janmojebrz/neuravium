# Research data

`active.json` selects `processed/expansion-20261205T034639386550Z`: 10,000 real publications, 625 per year in 2010–2025. Validated counts, source inventory and limitations: [expansion report](../docs/DATA_EXPANSION.md). This is a limited year-stratified pilot, not total university output. Manual source/identity review is pending.

- `processed/pilot-20261204T154929495326Z/`: original immutable 500-work recent pilot and regression fixture.
- `processed/expansion-20261205T034433232908Z/`: immutable uncompressed expansion recovery.
- `processed/expansion-20261205T034639386550Z/`: active, semantically identical expansion using optional gzip JSON tables; 26.5 MB instead of 260.2 MB. Hashes cover stored bytes.
- `raw/openalex/`: ignored cached public responses, checksums and preserved versions; credentials are never stored.
- `raw/expansion/`: ignored transactional SQLite download ledger, inventory, quotas and completion checkpoint. Preserve it for resumption.
- `reference/institution_locations.json`: seven independently sourced representative coordinates; other institutions remain unmapped.

Visualization code never edits snapshots. Activation validates and atomically changes only the pointer. Recovery: `python3 scripts/data/collect.py --activate-snapshot data/processed/pilot-20261204T154929495326Z`, then restart development or rebuild production. [Pipeline instructions](../scripts/data/README.md), [methodology](../docs/DATA_METHODOLOGY.md), [schema](../docs/DATA_SCHEMA.md).
