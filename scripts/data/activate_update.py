"""Explicitly opt-in local promotion after validation. Not invoked by the updater."""
import argparse
import fcntl
from pathlib import Path
import json
from vandy_pipeline.client import now,write_json
from vandy_pipeline.model import require
from vandy_pipeline.update_validation import validate_candidate

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('snapshot');p.add_argument('--approve-local-activation',action='store_true');p.add_argument('--validate-only',action='store_true')
    p.add_argument('--approve-new-exclusions',action='store_true',help='Only after owner approval of the exact reconciled source exclusions')
    a=p.parse_args();root=Path(__file__).resolve().parents[2]
    report=validate_candidate(root,a.snapshot)
    if a.validate_only:print(json.dumps(report,indent=2));return
    require(a.approve_local_activation,'Activation requires explicit --approve-local-activation; validation alone does not change the website')
    previous=json.loads((root/'data/active.json').read_text())
    manifest=json.loads((root/'data/processed'/a.snapshot/'manifest.json').read_text())
    require(manifest.get('freshness'),'Use this promotion command only for a reviewed bounded-update candidate')
    require(not manifest['freshness'].get('reviewRequired') or a.approve_new_exclusions,'New source exclusions require documented owner approval and --approve-new-exclusions; candidate remains inactive')
    require(previous['snapshot']==manifest['freshness']['base'],'Active baseline changed; review candidate against the current dataset')
    directory=root/'data/raw/updates/activations';directory.mkdir(parents=True,exist_ok=True)
    entry={'at':now(),'previous':previous,'next_snapshot':a.snapshot,'validation':report,'scope':'local activation; no public deployment authorized'}
    write_json(directory/(a.snapshot+'.json'),entry)
    write_json(root/'data/active.json',{'snapshot':a.snapshot,'previous_snapshot':previous['snapshot'],'fallback_snapshot':'expansion-20261205T034639386550Z','activated_at':entry['at'],'as_of':manifest['as_of'],'validation_report':str(Path('data/processed')/a.snapshot/'update-validation.json')})
    status_file=root/'data/raw/updates/status.json'
    status=json.loads(status_file.read_text()) if status_file.exists() else {}
    if status.get('run')==manifest['freshness']['run']:
        status.update(state='activated_locally',activated=True,activatedAt=entry['at']);write_json(status_file,status)
        run_status=root/'data/raw/updates'/status['run']/'status.json'
        if run_status.exists():
            local=json.loads(run_status.read_text());local.update(state='activated_locally',activated=True,activatedAt=entry['at']);write_json(run_status,local)
    print('Local candidate activated. Restart the application process to load it. Prior datasets and pointer audit preserved.')

if __name__=='__main__':
    root=Path(__file__).resolve().parents[2];directory=root/'data/raw/updates';directory.mkdir(parents=True,exist_ok=True)
    with (directory/'activation.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        main()
