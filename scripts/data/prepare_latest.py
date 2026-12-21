"""Build a local publication search index; no network or activation."""
import json
from pathlib import Path
from vandy_pipeline.latest_index import prepare_latest

if __name__=='__main__':
    root=Path(__file__).resolve().parents[2]
    active=json.loads((root/'data/active.json').read_text())['snapshot']
    print(prepare_latest(root,active))
