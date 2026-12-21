"""Prepare source-evidenced reconciliation for review; NEVER activates it."""
import argparse
from pathlib import Path
import json
import re
import sqlite3
from contextlib import closing
from vandy_pipeline.application import build
from vandy_pipeline.client import Client,write_json
from vandy_pipeline.corpus import state
from vandy_pipeline.model import require
from vandy_pipeline.latest_index import prepare_latest
from vandy_pipeline.updates import check_missing_window,materialize
from vandy_pipeline.update_validation import validate_candidate

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('run');p.add_argument('--reuse-check-cache',type=Path)
    a=p.parse_args();root=Path(__file__).resolve().parents[2]
    require(bool(re.fullmatch(r'recent-[A-Za-z0-9_-]{1,60}',a.run)),'Invalid review run')
    directory=root/'data/raw/updates'/a.run
    # Same lock as collection/materialization; no two writers to a checkpoint.
    import fcntl
    with (directory/'run.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        ready=directory/'review-candidate.json'
        if ready.exists():
            report=json.loads(ready.read_text())
            report['validation']=validate_candidate(root,report['snapshot'])
            print(json.dumps(report,indent=2));return
        with closing(sqlite3.connect(directory/'delta.sqlite3')) as delta:config=state(delta,'config')
        cache=(a.reuse_check_cache or directory/'openalex').resolve()
        require(cache.is_relative_to(root/'data/raw'),'Check caches must remain project-local')
        checks=check_missing_window(Client(cache,offline=True),directory,root/'data/processed'/config['base']/'app.sqlite3',config)
        primary=json.loads((directory/'candidate.json').read_text())
        prior=json.loads((root/'data/processed'/primary['snapshot']/'manifest.json').read_text())
        result=materialize(directory,root/prior['source_database'],directory/'openalex',target_name='reconciled-source.sqlite3',prepare_exclusions=True)
        freshness={**prior['freshness'],'reviewRequired':checks['requires_exclusion_approval'],'sourceExclusions':checks['exclusions'],'verifiedDateCorrections':checks['accepted_metadata_corrections']}
        freshness.pop('lastSuccessfulUpdate',None)
        target=build(root,config['through'],source=Path(result['source']),freshness=freshness)
        prepare_latest(root,target.name);validation=validate_candidate(root,target.name)
        report={'snapshot':target.name,'base':config['base'],'checks':checks,'validation':validation,'activated':False}
        write_json(directory/'review-candidate.json',report)
        write_json(root/'data/raw/updates/status.json',{'run':a.run,'state':'exclusion_approval_required','scheduleEnabled':False,'activated':False})
        print(json.dumps(report,indent=2))

if __name__=='__main__':main()
