"""Bounded deterministic intelligence over full-corpus disk indexes."""
from collections import Counter,defaultdict
from itertools import combinations
import json
import math
from functools import lru_cache

from .application import dumps

def person(row):
    return {'id':row['id'],'name':row['name'],'field':row['group'],'publications':len(row['publications']),'affiliation':row['affiliation']}

def intelligence(db,atlas,coverage,topics,as_of):
    print('Computing full-corpus topic similarity candidates',flush=True)
    rows={r['id']:r for (body,) in db.execute("SELECT body FROM people WHERE affiliation='vu' AND field!='unclassified' AND flagged=0") for r in [json.loads(body)]}
    sets={aid:set() for aid in rows};topic_people=defaultdict(list)
    for aid,tid in db.execute("SELECT t.person,t.topic FROM person_topic t JOIN people p ON p.id=t.person WHERE p.affiliation='vu' AND p.field!='unclassified' AND p.flagged=0"):
        sets[aid].add(tid);topic_people[tid].append(aid)
    worksets={aid:set(r['publications']) for aid,r in rows.items()}
    weight={t:1+math.log((len(rows)+1)/(len(ids)+1)) for t,ids in topic_people.items()}
    candidates=set();seeds=0;broad=0
    @lru_cache(maxsize=2048)
    def person_topic_evidence(aid):
        # Read each encountered person's indexed bylines once, rather than two
        # joined/sorted SQL queries for every candidate pair. LRU bounds memory.
        works={}
        for wid,tid,day in db.execute('SELECT t.work,t.topic,p.date FROM bylines b CROSS JOIN publications p CROSS JOIN topic_work t WHERE b.person=? AND p.id=b.work AND t.work=b.work AND p.eligible=1',(aid,)):
            if wid not in works:works[wid]=(day,set())
            works[wid][1].add(tid)
        return works

    def matching_evidence(aid,shared):
        works=person_topic_evidence(aid)
        ids=sorted(wid for wid,(_,ts) in works.items() if not ts.isdisjoint(shared))
        ids.sort(key=lambda wid:works[wid][0],reverse=True) # Stable ID asc within equal dates.
        return ids
    aids=sorted(rows);position={a:i for i,a in enumerate(aids)};size=len(aids)
    for ids in topic_people.values():
        if len(ids)>75:broad+=1;continue
        if len(ids)<2:continue
        seeds+=1
        for a,b in combinations(sorted(position[x] for x in ids),2):candidates.add(a*size+b)
    similar=[];cross=[]
    for key in candidates:
        a,b=aids[key//size],aids[key%size];ra,rb=rows[a],rows[b]
        if worksets[a]&worksets[b] or set(ra['orcids'])&set(rb['orcids']):continue
        shared=sets[a]&sets[b]
        if len(shared)<2:continue
        # Qualify with >=2 distinct eligible source papers on each side.
        ea,eb=matching_evidence(a,shared),matching_evidence(b,shared)
        if len(ea)<2 or len(eb)<2:continue
        score=sum(weight[t] for t in shared)/sum(weight[t] for t in sets[a]|sets[b])
        s={'a':person(ra),'b':person(rb),'score':score,'shared':sorted(shared,key=lambda t:(-weight[t],t)),'evidenceA':ea,'evidenceB':eb}
        similar.append(s)
        if ra['group']!=rb['group']:cross.append(s)
    def shortlist(values):
        seen=Counter();out=[]
        for s in sorted(values,key=lambda s:(-s['score'],-len(s['shared']),s['a']['id'],s['b']['id'])):
            if seen[s['a']['id']]>=2 or seen[s['b']['id']]>=2:continue
            out.append(s);seen[s['a']['id']]+=1;seen[s['b']['id']]+=1
            if len(out)==20:break
        return out
    pairs=shortlist(cross);similar=shortlist(similar)
    print('Computing full-corpus field connectors',flush=True)
    db.executescript('''
    CREATE TABLE connector_fields AS SELECT n.person,p.field,count(*) n FROM (
      SELECT a person,b other FROM links UNION ALL SELECT b person,a other FROM links
    ) n JOIN people p ON p.id=n.other JOIN people r ON r.id=n.person
    WHERE r.affiliation='vu' AND r.flagged=0 AND r.field!='unclassified' AND p.flagged=0 AND p.field!='unclassified'
    GROUP BY n.person,p.field;
    CREATE INDEX connector_person ON connector_fields(person);
    CREATE TABLE connector_rank AS SELECT person,sum(n) degree,count(*) fields, (1.0-sum(n*1.0*n)/(sum(n)*sum(n))) balance FROM connector_fields GROUP BY person HAVING sum(n)>=5 AND count(*)>=3;
    ''')
    ranked=[(aid,n,balance,balance*math.log1p(n)) for aid,n,balance in db.execute('SELECT person,degree,balance FROM connector_rank')]
    ranked.sort(key=lambda r:(-r[3],r[0]));connectors=[]
    for aid,n,balance,score in ranked[:200]:
        neighbors=[]
        for other,pubs,body in db.execute("SELECT p.id,l.papers,p.body FROM links l JOIN people p ON p.id=CASE WHEN l.a=? THEN l.b ELSE l.a END WHERE (l.a=? OR l.b=?) AND p.flagged=0 AND p.field!='unclassified' ORDER BY p.id",(aid,aid,aid)):
            neighbors.append((other,json.loads(pubs),json.loads(body)))
        found=None
        for i,(a,ea,ra) in enumerate(neighbors):
            sa=set(ra['publications'])
            for b,eb,rb in neighbors[i+1:]:
                if ra['group']!=rb['group'] and not sa.intersection(rb['publications']) and not set(ra['orcids']).intersection(rb['orcids']):found=(ra,ea,rb,eb);break
            if found:break
        if not found:continue
        ra,ea,rb,eb=found
        connectors.append({'person':person(rows[aid]),'score':score,'balance':balance,'degree':n,'fields':[{'id':f,'count':c} for f,c in db.execute('SELECT field,n FROM connector_fields WHERE person=? ORDER BY n DESC,field',(aid,))],'a':person(ra),'b':person(rb),'evidenceA':ea,'evidenceB':eb})
        if len(connectors)==20:break
    total=coverage['corpus']['eligible']
    fields=[{'id':f['id'],'name':f['name'],'field':f['id'],'count':f['count'],'share':f['count']/total,'papers':[]} for f in atlas['fields']]
    concentrations=[]
    for tid,fid,n in db.execute('SELECT primary_topic,field,count(*) FROM publications WHERE eligible=1 AND primary_topic IS NOT NULL GROUP BY primary_topic ORDER BY count(*) DESC,primary_topic LIMIT 30'):
        concentrations.append({'id':tid,'name':topics[tid]['name'],'field':fid,'count':n,'share':n/total,'papers':[]})
    # Full source corpus: adjacent complete five-year windows; exclude partial current year.
    year=int(as_of[:4]);early=list(range(year-10,year-5));late=list(range(year-5,year))
    totals={y:n for y,n in db.execute('SELECT year,count(*) FROM publications WHERE eligible=1 GROUP BY year')}
    et=sum(totals.get(y,0) for y in early);lt=sum(totals.get(y,0) for y in late)
    e=dict(db.execute('SELECT primary_topic,count(*) FROM publications WHERE year BETWEEN ? AND ? AND primary_topic IS NOT NULL AND eligible=1 GROUP BY primary_topic',(early[0],early[-1])))
    trends=[]
    supported=all(totals.get(y,0)>=100 for y in early+late)
    if supported:
        for tid,fid,n,years in db.execute('SELECT primary_topic,field,count(*),count(DISTINCT year) FROM publications WHERE year BETWEEN ? AND ? AND primary_topic IS NOT NULL AND eligible=1 GROUP BY primary_topic',(late[0],late[-1])):
            before=e.get(tid,0);es=before/et;ls=n/lt;gain=ls-es
            if n<10 or gain<.005 or ls<2*es or years<3:continue
            evidence=lambda ys:[r[0] for r in db.execute('SELECT id FROM publications WHERE primary_topic=? AND year BETWEEN ? AND ? AND eligible=1 ORDER BY date DESC,id',(tid,ys[0],ys[-1]))]
            trends.append({'id':tid,'name':topics[tid]['name'],'field':fid,'earlier':before,'later':n,'earlierShare':es,'laterShare':ls,'gain':gain,'ratio':ls/es if es else None,'years':years,'evidenceEarlier':evidence(early),'evidenceLater':evidence(late)})
    trends.sort(key=lambda t:(-t['gain'],-t['later'],t['id']));trends=trends[:20]
    intl=db.execute("SELECT count(DISTINCT work) FROM country_work WHERE country!='US'").fetchone()[0]
    countries=[{'code':c['code'],'name':c['name'],'count':c['count'],'share':c['count']/total,'papers':[]} for c in atlas['geography']['countries'] if c['code']!='US']
    recent=f'{year-2}-01-01'
    db.execute('CREATE TABLE mentors(person TEXT PRIMARY KEY,latest TEXT,works INTEGER)')
    db.execute("INSERT INTO mentors SELECT b.person,max(p.date),count(*) FROM bylines b JOIN publications p ON p.id=b.work JOIN people r ON r.id=b.person WHERE b.vu=1 AND p.eligible=1 AND r.flagged=0 AND r.field!='unclassified' GROUP BY b.person HAVING count(*)>=2 AND max(p.date)>=?",(recent,))
    db.execute('CREATE INDEX mentor_rank ON mentors(works DESC,latest DESC,person)')
    # Precompute the exact direct-VU eligible topic/work evidence once, not per query.
    db.executescript('''
    CREATE TABLE mentor_topic_work(topic TEXT,person TEXT,work TEXT,PRIMARY KEY(topic,person,work));
    INSERT INTO mentor_topic_work SELECT t.topic,b.person,b.work FROM mentors m JOIN bylines b ON b.person=m.person JOIN publications p ON p.id=b.work JOIN topic_work t ON t.work=b.work WHERE b.vu=1 AND p.eligible=1;
    CREATE INDEX mentor_person_work ON mentor_topic_work(person,work,topic);
    ''')
    db.commit()
    # Default leads use direct-VU evidence only; runtime supplies keyword/field queries.
    leads=[]
    for aid,last,n,body in db.execute('SELECT m.person,m.latest,m.works,p.body FROM mentors m JOIN people p ON p.id=m.person ORDER BY m.works DESC,m.latest DESC,m.person LIMIT 20'):
        ids=[r[0] for r in db.execute('SELECT b.work FROM bylines b JOIN publications p ON p.id=b.work WHERE b.person=? AND b.vu=1 AND p.eligible=1 ORDER BY p.date DESC,p.id',(aid,))]
        ts=[r[0] for r in db.execute('SELECT DISTINCT t.topic FROM topic_work t JOIN bylines b ON b.work=t.work JOIN publications p ON p.id=b.work WHERE b.person=? AND b.vu=1 AND p.eligible=1 LIMIT 8',(aid,))]
        leads.append({'person':person(json.loads(body)),'latestVu':last,'vuWorks':n,'matchedWorks':n,'matchedTopics':ts,'papers':ids})
    return {'snapshot':atlas['snapshot'],'version':'2.0.0-corpus','scope':{'indexed':coverage['researchers'],'vu':coverage['vu'],'renderCap':800,'identityFlagged':db.execute('SELECT count(*) FROM people WHERE flagged=1').fetchone()[0],'eligiblePeople':len(rows),'pairCandidates':len(candidates),'topicSeeds':seeds,'excludedBroadSeeds':broad},'methods':{
    'pairs':'Full accepted-index classified VU-byline identities without reported ORCID conflicts. Eligible dated works through the as-of date only. Candidate seeds occur in 2–75 eligible people; require >=2 shared topics supported by >=2 papers/person. IDF-weighted Jaccard = shared weights / union weights; weight=1+ln((N+1)/(topic people+1)). Exclude all joint accepted bylines, including consortium records, and shared ORCIDs. Top 20, at most two pairs/person. Cross-field mode requires different dominant fields. This is bounded metadata candidate generation, not a probability or proof of no collaboration elsewhere.',
    'connectors':'Full observed pairwise graph; classified, identity-unflagged neighbors. Require >=5 coauthors in >=3 fields. Balance=1-sum(field-coauthor share squared); score=balance*ln(1+degree). Inspect first 200 ranked VU candidates, return up to 20 with an explicit different-field witness pair with no joint accepted byline. Shared papers support both links. Not global betweenness, causality or proof that disciplines are disconnected.',
    'concentrations':'Distinct eligible accepted publications, one OpenAlex primary field/topic per work, divided by all eligible dated accepted works including unclassified ones. All indexed work types are included. No sampled-year weighting, institutional quality/department/funding claim, or claim of complete real-world output.',
    'trends':f'Full harvested corpus, {early[0]}–{early[-1]} versus {late[0]}–{late[-1]}; exclude partial {year}, future and quarantined dates. Denominator is all eligible works in each window; require >=100 works/year, >=10 later topic works, >=0.5 percentage-point gain, >=2x earlier share (or zero earlier) and >=3 later years. Primary-topic counts only. Exploratory descriptive source-index changes, not statistical significance, an audited institutional growth trend or a forecast; retrospective indexing/classification can shift shares.',
    'international':'Eligible accepted works with any non-US institutional country/territory code; distinct-work union. Each country counts distinct works/all eligible works, with overlapping shares. Consortium bylines included. No guessed coordinates, nationality, travel or formal-agreement inference.',
    'mentors':f'Potential undergraduate research leads only. Require >=2 eligible direct-VU byline papers, including one since {recent}, classified field and no reported ORCID conflict. Every keyword must occur in one source-topic name; evidence restricted to matching direct-VU papers. Rank matching count, latest direct-VU date, then ID. Current appointment, undergraduate supervision, availability and willingness are NOT verified. Verify an official lab/department page before outreach.'},'connections':pairs,'similar':similar,'connectors':connectors,'concentrations':{'fields':fields,'topics':concentrations},'trends':{'supported':supported,'reason':'Descriptive shifts in the harvested source corpus; partial current year and future dates excluded. Historical indexing is incomplete and retrospective.','earlierYears':early,'laterYears':late,'earlierTotal':et,'laterTotal':lt,'topics':trends},'international':{'count':intl,'share':intl/total,'papers':[],'countries':countries},'mentors':{'total':db.execute('SELECT count(*) FROM mentors').fetchone()[0],'query':'','field':'all','from':recent,'results':leads}}
