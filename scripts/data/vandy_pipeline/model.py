"""Normalize source metadata; no inferred affiliations or author name matching."""

from collections import Counter, defaultdict
from datetime import date
from itertools import combinations
import re

from . import SCHEMA_VERSION, VU, VUMC
from .client import PipelineError

PAIRWISE_AUTHOR_LIMIT = 100
ID_PATTERN = re.compile(r"(?:https://openalex\.org/(?:works/|authors/|institutions/|topics/)?)?([WAIT]\d+)$")


def entity_id(value, kind):
    match = ID_PATTERN.fullmatch(value) if isinstance(value, str) else None
    return "https://openalex.org/" + match[1] if match and match[1].startswith(kind) else None


def affiliation_ids(work):
    return {entity_id(i.get("id"), "I") for a in work.get("authorships", [])
            for i in a.get("institutions", [])}


def pairwise_edges(publications):
    """Avoid quadratic expansion of consortium papers; keep their authorships."""
    links = defaultdict(set)
    omitted = []
    for work in publications:
        authors = sorted({a["researcher_id"] for a in work["authorships"] if a["researcher_id"]})
        if len(authors) > PAIRWISE_AUTHOR_LIMIT:
            omitted.append(work["id"])
            continue
        for left, right in combinations(authors, 2):
            links[left, right].add(work["id"])
    return [{"source": left, "target": right, "weight": len(works), "publication_ids": sorted(works)}
            for (left, right), works in sorted(links.items())], sorted(omitted)


def normalize(works):
    publications, researchers, institutions, topics = {}, {}, {}, {}
    quality = Counter()
    for work in works:
        wid = entity_id(work.get("id"), "W")
        if not wid or wid in publications:
            raise PipelineError("Invalid or duplicate work ID reached normalization.")
        if VU not in affiliation_ids(work):
            raise PipelineError("A publication lacks an explicit Vanderbilt University affiliation.")
        author_rows = []
        for a in work.get("authorships", []):
            author = a.get("author") or {}
            aid = entity_id(author.get("id"), "A")
            institution_ids = set()
            for institution in a.get("institutions", []):
                iid = entity_id(institution.get("id"), "I")
                if not iid:
                    quality["unresolved_institution_mentions"] += 1
                    continue
                institution_ids.add(iid)
                institutions.setdefault(iid, {"id": iid, "display_name": institution.get("display_name"),
                                              "ror": institution.get("ror"), "country_code": institution.get("country_code"),
                                              "type": institution.get("type")})
            if aid:
                researcher = researchers.setdefault(aid, {"id": aid, "display_names": set(), "orcids": set(),
                                                         "publication_ids": set(), "institution_ids": set()})
                if author.get("display_name"):
                    researcher["display_names"].add(author["display_name"])
                if author.get("orcid"):
                    researcher["orcids"].add(author["orcid"])
                researcher["publication_ids"].add(wid)
                researcher["institution_ids"].update(institution_ids)
            else:
                quality["unresolved_authorships"] += 1
            author_rows.append({"researcher_id": aid, "raw_author_name": a.get("raw_author_name"),
                                "author_position": a.get("author_position"), "is_corresponding": a.get("is_corresponding"),
                                "institution_ids": sorted(institution_ids)})
        topic_rows = []
        for topic in work.get("topics") or []:
            tid = entity_id(topic.get("id"), "T")
            if not tid:
                quality["unresolved_topic_mentions"] += 1
                continue
            topics.setdefault(tid, {"id": tid, "display_name": topic.get("display_name"),
                                    **{key: topic.get(key) for key in ("subfield", "field", "domain")}})
            topic_rows.append({"topic_id": tid, "score": topic.get("score")})
        primary = work.get("primary_topic") or {}
        publications[wid] = {"id": wid, "doi": work.get("doi"), "title": work.get("display_name"),
                             "publication_date": work.get("publication_date"), "publication_year": work.get("publication_year"),
                             "type": work.get("type"), "cited_by_count": work.get("cited_by_count"),
                             "referenced_work_ids": sorted({entity_id(r, "W") for r in work.get("referenced_works", [])
                                                            if entity_id(r, "W")}),
                             "updated_date": work.get("updated_date"),
                             "authors_count": work.get("authors_count", len(author_rows)),
                             "is_authors_truncated": work.get("is_authors_truncated"),
                             "has_vumc_affiliation": VUMC in affiliation_ids(work),
                             "authorships": author_rows, "topics": topic_rows,
                             "primary_topic_id": entity_id(primary.get("id"), "T")}
        if not topic_rows:
            quality["publications_without_topics"] += 1
        if not work.get("display_name"):
            quality["publications_without_titles"] += 1
    researcher_rows = []
    orcid_owners = defaultdict(set)
    for aid, researcher in sorted(researchers.items()):
        for key in ("display_names", "orcids", "publication_ids", "institution_ids"):
            researcher[key] = sorted(researcher[key])
        for orcid in researcher["orcids"]:
            orcid_owners[orcid].add(aid)
        researcher_rows.append(researcher)
    pubs = [publications[k] for k in sorted(publications)]
    edges, omitted = pairwise_edges(pubs)
    return {"schema_version": SCHEMA_VERSION, "publications": pubs, "researchers": researcher_rows,
            "institutions": [institutions[k] for k in sorted(institutions)],
            "topics": [topics[k] for k in sorted(topics)], "coauthorships": edges,
            "quality": {"counts": dict(sorted(quality.items())), "pairwise_omitted_publication_ids": omitted,
                        "orcid_conflicts": {o: sorted(ids) for o, ids in sorted(orcid_owners.items()) if len(ids) > 1}}}


def require(condition, message):
    if not condition:
        raise PipelineError("Dataset validation failed: " + message)


def validate(dataset, expected_count=None, start=None, end=None):
    require(dataset.get("schema_version") == SCHEMA_VERSION, "unsupported schema")
    indexes = {}
    for table, kind in (("publications", "W"), ("researchers", "A"), ("institutions", "I"), ("topics", "T")):
        rows = dataset.get(table)
        require(isinstance(rows, list), f"{table} must be a list")
        ids = [row.get("id") for row in rows]
        require(all(entity_id(i, kind) == i and i is not None for i in ids), f"invalid {table} ID")
        require(len(set(ids)) == len(ids), f"duplicate {table} IDs")
        indexes[table] = {row["id"]: row for row in rows}
    pubs, authors, insts, topics = (indexes[k] for k in ("publications", "researchers", "institutions", "topics"))
    require(bool(pubs), "empty publications")
    if expected_count is not None:
        require(len(pubs) == expected_count, "publication count differs from requested bound")
    require(VU in insts, "missing university institution")
    observed_pubs, observed_insts = defaultdict(set), defaultdict(set)
    for wid, work in pubs.items():
        try:
            pub_date = date.fromisoformat(work["publication_date"])
        except (TypeError, ValueError, KeyError):
            raise PipelineError("Dataset validation failed: invalid publication date") from None
        require(work.get("publication_year") == pub_date.year, "inconsistent publication year")
        require(not start or pub_date >= date.fromisoformat(start), "publication before date range")
        require(not end or pub_date <= date.fromisoformat(end), "publication after date range")
        citations = work.get("cited_by_count")
        require(citations is None or type(citations) is int and citations >= 0, "invalid citation count")
        require(work.get("title") is None or isinstance(work["title"], str), "invalid title")
        require(isinstance(work.get("authorships"), list), "authorships must be a list")
        represented_insts = set()
        represented_authors = set()
        for a in work["authorships"]:
            aid = a["researcher_id"]
            require(aid is None or aid in authors, "dangling researcher")
            require(set(a["institution_ids"]) <= insts.keys(), "dangling institution")
            represented_insts.update(a["institution_ids"])
            if aid:
                represented_authors.add(aid)
                observed_pubs[aid].add(wid)
                observed_insts[aid].update(a["institution_ids"])
        require(VU in represented_insts, "VUMC-only/non-university work included")
        require(work.get("has_vumc_affiliation") == (VUMC in represented_insts), "VUMC label mismatch")
        count = work.get("authors_count")
        require(type(count) is int and count >= len(work["authorships"]), "invalid authors_count")
        require(work.get("is_authors_truncated") in (None, False), "truncated authorships not resolved")
        require(count == len(work["authorships"]), "incomplete authorships")
        for topic in work["topics"]:
            require(topic["topic_id"] in topics, "dangling topic")
            score = topic["score"]
            require(score is None or type(score) in (float, int) and 0 <= score <= 1, "invalid topic score")
        primary = work.get("primary_topic_id")
        require(primary is None or primary in {t["topic_id"] for t in work["topics"]}, "missing primary topic")
        require(all(entity_id(r, "W") == r for r in work["referenced_work_ids"]), "invalid citation target")
    for aid, author in authors.items():
        require(author["publication_ids"] == sorted(observed_pubs[aid]), "researcher publication evidence mismatch")
        require(author["institution_ids"] == sorted(observed_insts[aid]), "researcher affiliation evidence mismatch")
    expected_edges, omitted = pairwise_edges(dataset["publications"])
    require(dataset.get("coauthorships") == expected_edges, "coauthorship evidence/weights mismatch")
    require(dataset["quality"]["pairwise_omitted_publication_ids"] == omitted, "missing consortium omissions")
    return {"valid": True, "counts": {key: len(dataset[key]) for key in (
        "publications", "researchers", "institutions", "topics", "coauthorships")}}
