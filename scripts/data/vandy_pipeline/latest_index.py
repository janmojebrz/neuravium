"""Offline bounded-query publication index, separate from immutable research snapshots."""
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import time
from .application import file_hash
from .client import write_json
from .model import require

def prepare_latest(root, snapshot):
    root=Path(root).resolve();target=root/'data/processed'/snapshot
    manifest=json.loads((target/'manifest.json').read_text())
    require(manifest['snapshot']==snapshot and manifest['format']=='corpus-app-2','Latest index requires a validated corpus projection')
    require(file_hash(target/'app.sqlite3')==manifest['database_sha256'],'Application hash mismatch before latest indexing')
    directory=root/'data/indexes'/snapshot;directory.mkdir(parents=True,exist_ok=True)
    output=directory/'latest.sqlite3'
    if output.exists():
        with closing(sqlite3.connect(output.as_uri()+'?mode=ro',uri=True)) as check:
            identity=check.execute("SELECT value FROM meta WHERE key='projection_hash'").fetchone()
            require(identity and identity[0]==manifest['database_sha256'],'Existing latest index belongs to another projection; preserve it for review')
            require(check.execute('PRAGMA quick_check').fetchone()[0]=='ok','Existing latest index failed integrity check')
        return output
    # Incomplete build files are deliberately kept; a retry uses another candidate.
    temporary=directory/f'latest-building-{time.time_ns()}.sqlite3'
    began=time.monotonic()
    with closing(sqlite3.connect(temporary)) as db:
        db.execute('PRAGMA cache_size=-32768');db.execute('PRAGMA temp_store=FILE')
        db.execute('ATTACH DATABASE ? AS app',((target/'app.sqlite3').as_uri()+'?mode=ro',))
        db.executescript('''CREATE TABLE papers(id TEXT PRIMARY KEY,title TEXT,names TEXT,topics TEXT,date TEXT,field TEXT,source_created TEXT,source_updated TEXT,observed TEXT,verified TEXT,type TEXT);
        CREATE INDEX paper_date ON papers(date DESC,id); CREATE INDEX paper_field ON papers(field,date DESC,id);
        CREATE VIRTUAL TABLE papers_fts USING fts5(title,names,topics,content='papers',content_rowid='rowid',tokenize='unicode61 remove_diacritics 2');
        CREATE TABLE meta(key TEXT PRIMARY KEY,value TEXT);
        INSERT INTO papers(id,title,date,field) SELECT id,json_extract(body,'$.title'),date,field FROM app.publications WHERE eligible=1;
        UPDATE papers SET names=(SELECT group_concat(p.name,' ') FROM app.bylines b JOIN app.people p ON p.id=b.person WHERE b.work=papers.id),
         topics=(SELECT group_concat(json_extract(e.body,'$.display_name'),' ') FROM app.topic_work t JOIN app.entity e ON e.id=t.topic WHERE t.work=papers.id);
        ''')
        has_stamps=db.execute("SELECT 1 FROM app.sqlite_master WHERE name='publication_metadata'").fetchone()
        if has_stamps:
            db.execute('UPDATE papers SET (source_created,source_updated,observed,verified,type)=(SELECT source_created,source_updated,observed,verified,type FROM app.publication_metadata m WHERE m.id=papers.id)')
        else:
            source=(root/manifest['source_database']).resolve()
            require(source.is_relative_to(root/'data/raw'),'Invalid source path')
            db.execute('ATTACH DATABASE ? AS original',(source.as_uri()+'?mode=ro',))
            db.execute("UPDATE papers SET type=(SELECT type FROM original.works w WHERE w.id='https://openalex.org/'||papers.id),source_updated=(SELECT json_extract(body,'$.updated_date') FROM original.works w WHERE w.id='https://openalex.org/'||papers.id)")
        db.execute("INSERT INTO papers_fts(papers_fts) VALUES('rebuild')")
        db.executemany('INSERT INTO meta VALUES(?,?)',[('projection_hash',manifest['database_sha256']),('snapshot',snapshot)])
        count=db.execute('SELECT count(*) FROM papers').fetchone()[0]
        require(count==db.execute('SELECT count(*) FROM app.publications WHERE eligible=1').fetchone()[0],'Latest eligibility mismatch')
        require(db.execute('PRAGMA quick_check').fetchone()[0]=='ok','Latest index integrity failure')
        db.commit()
    temporary.rename(output)
    report={'snapshot':snapshot,'projection_sha256':manifest['database_sha256'],'records':count,'bytes':output.stat().st_size,'seconds':time.monotonic()-began,'sha256':file_hash(output),'quick_check':'ok'}
    write_json(directory/'manifest.json',report)
    return output
