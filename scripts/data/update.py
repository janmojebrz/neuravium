#!/usr/bin/env python3
"""Weekly recent-publication discovery. No schedule, activation or paid sync by default."""
import argparse
from contextlib import closing
from datetime import datetime, timezone
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import sys

from vandy_pipeline.application import build, file_hash
from vandy_pipeline.client import Client, PipelineError, now, write_json
from vandy_pipeline.corpus import reserve_daily, state
from vandy_pipeline.latest_index import prepare_latest
from vandy_pipeline.model import require
from vandy_pipeline.updates import configuration, collect_delta, materialize, check_missing_window, LIMITATION
from vandy_pipeline.update_validation import validate_candidate

ROOT=Path(__file__).resolve().parents[2]

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--through',default=datetime.now(timezone.utc).date().isoformat())
    parser.add_argument('--days',type=int,default=90,help='Inclusive publication-date overlap, 7–180 days; not an indexing watermark')
    parser.add_argument('--run-id',help='Stable checkpoint name; default recent-YYYY-MM-DD')
    parser.add_argument('--offline',action='store_true')
    parser.add_argument('--prepare',action='store_true',help='After complete discovery, build and validate a candidate; never activates')
    parser.add_argument('--status',action='store_true')
    parser.add_argument('--keyless',action='store_true',help='Official basic paging within a <=10,000-result recent window; also the default when no key is configured')
    args=parser.parse_args()
    run=args.run_id or 'recent-'+args.through
    require(bool(re.fullmatch(r'recent-[A-Za-z0-9_-]{1,60}',run)),'Invalid checkpoint name')
    directory=ROOT/'data/raw/updates'/run;directory.mkdir(parents=True,exist_ok=True)
    status_path=directory/'status.json'
    if args.status:
        print(status_path.read_text() if status_path.exists() else json.dumps({'state':'not_started','run':run}));return
    with (directory/'run.lock').open('a') as lock:
        try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:raise PipelineError('This update run is already locked') from None
        pointer=json.loads((ROOT/'data/active.json').read_text())
        base=pointer['snapshot'];manifest=json.loads((ROOT/'data/processed'/base/'manifest.json').read_text())
        require(manifest['format']=='corpus-app-2','Updates require a validated full-corpus baseline')
        source=(ROOT/manifest['source_database']).resolve()
        require(source.is_relative_to(ROOT/'data/raw'),'Invalid parent source path')
        require(source.stat().st_size==manifest['source_size'] and source.stat().st_mtime_ns==manifest['source_mtime_ns'],'Parent source fingerprint differs from validated projection')
        config=configuration(args.through,args.days,base)
        key=None if args.keyless else os.environ.get('OPENALEX_API_KEY')
        config['paging']='cursor' if key else 'basic'
        public_status={'run':run,'state':'starting','attemptedAt':now(),'window':{'from':config['from'],'through':config['through']},'limitations':LIMITATION,'scheduleEnabled':False,'activated':False}
        # Public status is a field whitelist, never the raw exception or a source response.
        def publish(report):
            public_status.update({k:report[k] for k in ('state','records','quarantined','expected','pages','lastRetrieved') if k in report})
            write_json(ROOT/'data/raw/updates/status.json',public_status)
        cache=directory/'openalex'
        client=Client(cache,offline=args.offline,api_key=key,max_requests=1000,max_cost_usd=.025,interval=.2,
                      reserve_request=lambda cost:reserve_daily(ROOT/'data/raw/updates/budget.sqlite3',cost,cap=.05))
        try:
            report=collect_delta(client,directory,config,progress=publish)
            publish(report)
            require(report['state']=='collected','Discovery is partial or needs reconciliation; resume the checkpoint or review it before preparation')
            checks=check_missing_window(client,directory,ROOT/'data/processed'/base/'app.sqlite3',config)
            if checks['requires_exclusion_approval']:
                publish({'state':'needs_review'})
                raise PipelineError('Verified missing-window source evidence needs exclusion review; window-reconciliation.json is preserved. No activation or automatic exclusion.')
            if args.prepare and report['state']=='collected':
                require(shutil.disk_usage(ROOT).free>source.stat().st_size+6_000_000_000,'Insufficient free space for preserved source fork and candidate; nothing removed')
                candidate_path=directory/'candidate.json'
                if candidate_path.exists():
                    candidate=json.loads(candidate_path.read_text());target=ROOT/'data/processed'/candidate['snapshot']
                    cm=json.loads((target/'manifest.json').read_text())
                    require(file_hash(target/'app.sqlite3')==cm['database_sha256'],'Saved candidate changed; preserve for review')
                else:
                    publish({'state':'building'})
                    materialized=materialize(directory,source,cache)
                    freshness={'mode':'bounded-publication-discovery','window':public_status['window'],'sourceCheckedAt':report['lastRetrieved'],'limitations':LIMITATION,'run':run,'base':base,'scheduleEnabled':False,'historicalIdentityAliases':True}
                    target=build(ROOT,args.through,source=Path(materialized['source']),freshness=freshness)
                    candidate={'snapshot':target.name,'base':base,'preparedAt':now(),'materialization':materialized,'activated':False}
                    write_json(candidate_path,candidate)
                prepare_latest(ROOT,target.name)
                validate_candidate(ROOT,target.name)
                publish({'state':'candidate_ready'})
                print(json.dumps(candidate,indent=2))
            else:print(json.dumps(report,indent=2))
        except (PipelineError,OSError,sqlite3.Error):
            if public_status['state']!='needs_review':publish({'state':'failed_checkpoint_preserved'})
            raise
        except KeyboardInterrupt:
            publish({'state':'interrupted_checkpoint_preserved'})
            raise

if __name__=='__main__':
    try:main()
    except KeyboardInterrupt:
        print('Update interrupted; committed pages and derived-source checkpoints are preserved. Resume the exact run command.',file=sys.stderr);sys.exit(130)
    except (PipelineError,OSError,sqlite3.Error) as exc:
        # PipelineError is already credential-redacted; filesystem errors may include local paths only.
        print('Update stopped: '+str(exc),file=sys.stderr);sys.exit(1)
