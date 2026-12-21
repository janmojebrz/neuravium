"""Bounded, cached HTTPS reads. Never persist authorization or raw error bodies."""

import hashlib
import json
import re
import time
from threading import Lock
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, quote_plus, unquote, urlencode, urlsplit, parse_qs
from urllib.request import HTTPRedirectHandler, Request, build_opener

API = "https://api.openalex.org"


class PipelineError(Exception):
    """An actionable error safe to print without secrets."""


SENSITIVE_FIELD = r"api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|authorization|cookie|mailto"


def redact(value, secret=None):
    """Redact structured credentials and echoed headers/URLs before printing."""
    if isinstance(value, dict):
        return {redact(str(k), secret): "[REDACTED]" if re.fullmatch(SENSITIVE_FIELD, str(k), re.I)
                else redact(v, secret) for k, v in value.items()}
    if isinstance(value, list):
        return [redact(v, secret) for v in value]
    if not isinstance(value, str):
        return value
    # Mask the known key before each decoding step, including percent signs in keys.
    for _ in range(4):
        if secret:
            for form in (secret, quote(secret, safe=""), quote_plus(secret),
                         json.dumps(secret)[1:-1]):
                value = value.replace(form, "[REDACTED]")
        value = unquote(value)
    value = re.sub(r"(?i)\bBearer\s+[^\s\"'<>,]+", "Bearer [REDACTED]", value)
    value = re.sub(
        rf"(?i)(\b(?:{SENSITIVE_FIELD})\b[\"']?\s*[:=]\s*)(?:\"[^\"]*\"|'[^']*'|[^&\s,;<>]+)",
        r"\1[REDACTED]", value)
    value = re.sub(r"(https?://)[^/\s@]+@", r"\1[REDACTED]@", value)
    return "".join(c if c.isprintable() or c in "\n\t" else f"\\u{ord(c):04x}" for c in value)


def error_details(error, url, secret=None):
    """Read a bounded error body once; return safe diagnostics and parsed data."""
    try:
        body = error.read(65537)
    except OSError:
        body = b""
    payload = None
    if len(body) > 65536:
        summary = "[response too large; body omitted]"
    elif not body:
        summary = "[empty response]"
    else:
        text = body.decode("utf-8", errors="replace")
        try:
            payload = json.loads(text)
            summary = json.dumps(redact(payload, secret), ensure_ascii=False)
        except (ValueError, RecursionError):
            summary = redact(text, secret)
        # Truncate only AFTER redaction, so a cut never exposes a partial secret.
        if len(summary) > 4096:
            summary = summary[:4096] + " [truncated]"
    return f"OpenAlex HTTP {error.code}\nURL: {redact(url, secret)}\nResponse: {summary}", payload


def metadata_request_cost(url):
    """Fail closed for operations outside this collector's verified metadata scope."""
    parsed = urlsplit(url)
    if parsed.scheme != "https" or parsed.netloc != "api.openalex.org":
        raise PipelineError("Only the official HTTPS OpenAlex API is allowed.")
    params = parse_qs(parsed.query, keep_blank_values=True)
    # Change-feed access is a paid service even when allowance remains. No fallback.
    sync_keys = {'from_created_date', 'to_created_date', 'from_updated_date', 'to_updated_date', 'created_date', 'updated_date'}
    filters = params.get('filter', [''])[0].lower()
    sorts = params.get('sort', [''])[0].lower()
    if (any(k.lower() in sync_keys for k in params)
            or any(part.split(':', 1)[0].lstrip('!') in sync_keys for part in filters.split(','))
            or any(part.split(':', 1)[0].lstrip('-+') in {'created_date','updated_date'} for part in sorts.split(','))):
        raise PipelineError('Creation/update-date sync filters and sorts require a paid OpenAlex plan; prohibited in free-only collection. Use bounded publication-date discovery, not a change-feed substitute.')
    if any(k in params for k in ("search", "rerank", "semantic_search")) or ".search:" in params.get("filter", [""])[0]:
        raise PipelineError("Search/rerank/content operations need a separate usage review; this collector supports metadata filters only.")
    if parsed.path == "/works":
        return 0.0001  # Even a list with no query parameters is a billable list operation.
    if parsed.path == "/rate-limit" or re.fullmatch(r"/(works/W|institutions/I)[0-9]+", parsed.path):
        return 0
    raise PipelineError("Unsupported API operation; full text and other endpoints are not authorized.")


def now():
    return datetime.now(timezone.utc).isoformat()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2, allow_nan=False) + "\n").encode()


def write_json(path, value, *, compact=False):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_bytes((json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False) + "\n").encode() if compact else encode(value))
    temporary.replace(path)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # Do not forward a bearer credential to a redirected host.
        return None


class Client:
    def __init__(self, cache, *, offline=False, refresh=False, api_key=None,
                 max_requests=650, timeout=30, retries=3, interval=0.2, max_cost_usd=None,
                 reserve_request=None):
        if offline and refresh:
            raise PipelineError("--offline and --refresh cannot be combined.")
        self.cache = Path(cache)
        self.offline, self.refresh, self.key = offline, refresh, api_key
        self.max_requests, self.timeout = max_requests, timeout
        self.retries, self.interval = retries, interval
        self.requests = self.hits = 0
        self.last_request = 0.0
        self.sources = []
        self.opener = build_opener(NoRedirect())
        self.key_checked = not bool(api_key)
        self.max_cost_usd, self.estimated_cost_usd = max_cost_usd, 0.0
        self.request_lock = Lock()
        self.reserve_request = reserve_request

    def check_free_key(self):
        """Reject prepaid/paid account keys rather than risk drawing paid credit."""
        if self.key_checked or self.offline:
            return
        payload = self.get("/rate-limit", track=False, cacheable=False)
        rate = payload.get("rate_limit", {})
        budget = rate.get("daily_budget_usd")
        remaining = rate.get("daily_remaining_usd")
        prepaid = rate.get("prepaid_balance_usd")
        if (not isinstance(budget, (float, int)) or not 0 < budget <= 1
                or prepaid != 0 or not isinstance(remaining, (float, int))
                or remaining < 0.01):
            raise PipelineError("Use no key or a free-only key with no prepaid credit and at least $0.01 free budget left.")
        self.key_checked = True

    def get(self, path, params=None, *, track=True, cacheable=True):
        if not path.startswith("/") or "?" in path or ".." in path:
            raise PipelineError("Invalid API path.")
        params = params or {}
        if any(re.fullmatch(SENSITIVE_FIELD, str(key), re.I) for key in params):
            raise PipelineError("Credentials must never be query parameters.")
        url = API + path + ("?" + urlencode(sorted(params.items())) if params else "")
        metadata_request_cost(url)  # Validate scope before replaying any cached response.
        if path != "/rate-limit":
            self.check_free_key()
        cache_path = self.cache / (digest(url.encode()) + ".json")
        if cacheable and not self.refresh and cache_path.exists():
            try:
                envelope = json.loads(cache_path.read_text())
                payload = envelope["response"]
                if (envelope["url"] != url or envelope["response_sha256"] != digest(encode(payload))
                        or not isinstance(envelope["retrieved_at"], str)):
                    raise ValueError
            except (KeyError, ValueError, TypeError):
                raise PipelineError("Corrupt cache entry; rerun with --refresh.") from None
            self.hits += 1
        else:
            if self.offline:
                raise PipelineError("Cache miss in --offline mode; run collection online first.")
            payload, headers = self._fetch(url)
            if not isinstance(payload, dict):
                raise PipelineError("OpenAlex returned an unexpected JSON response.")
            envelope = {"url": url, "retrieved_at": now(), "response": payload,
                        "response_sha256": digest(encode(payload)),
                        "usage_headers": {k: headers.get(k) for k in (
                            "X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Credits-Used")}}
            if cacheable:
                write_json(self.cache / "versions" / (digest(encode(envelope)) + ".json"), envelope)
                write_json(cache_path, envelope)
        if track:
            self.sources.append({**{k: envelope[k] for k in (
                "url", "retrieved_at", "response_sha256", "usage_headers")},
                "cache_file": "versions/" + digest(encode(envelope)) + ".json"})
        return payload

    def _fetch(self, url):
        for attempt in range(self.retries + 1):
            with self.request_lock:
                if self.requests >= self.max_requests:
                    raise PipelineError("Network request cap reached; resume from cache.")
                # Reserve before sending: retries count too; singleton reads are free.
                cost = metadata_request_cost(url)
                if self.max_cost_usd is not None and self.estimated_cost_usd + cost > self.max_cost_usd + 1e-9:
                    raise PipelineError("Free-allowance request budget reached; resume later. No paid fallback.")
                if self.reserve_request:
                    self.reserve_request(cost)
                self.estimated_cost_usd += cost
                time.sleep(max(0, self.interval - (time.monotonic() - self.last_request)))
                self.requests += 1
                self.last_request = time.monotonic()
            headers = {"Accept": "application/json", "User-Agent": "VandyGenome/0.2 public-metadata-pilot"}
            if self.key:
                headers["Authorization"] = "Bearer " + self.key
            try:
                with self.opener.open(Request(url, headers=headers), timeout=self.timeout) as response:
                    try:
                        payload = json.load(response)
                    except (ValueError, UnicodeDecodeError):
                        raise PipelineError("OpenAlex returned invalid JSON; no cache was saved.") from None
                    return payload, response.headers
            except HTTPError as exc:
                with exc:
                    details, error_payload = error_details(exc, url, self.key)
                    if exc.code in (401, 403):
                        raise PipelineError(details + "\nUse an activated free key or try keyless basic paging.") from None
                    if exc.code not in (429, 500, 502, 503, 504):
                        raise PipelineError(details) from None
                    if exc.code == 429:
                        reason = error_payload.get("reason") if isinstance(error_payload, dict) else None
                        if reason != "requests_per_second":
                            raise PipelineError(details + "\nQuota/pacing limit reached; wait for reset. No paid fallback.") from None
                    delay = 2 ** attempt
                    try:
                        delay = max(delay, float(exc.headers.get("Retry-After", "0")))
                    except ValueError:
                        pass
                    if delay > 30 or attempt == self.retries:
                        raise PipelineError(details + "\nRetry later using cached responses.") from None
                    time.sleep(delay)
            except (URLError, TimeoutError, OSError):
                if attempt == self.retries:
                    raise PipelineError("Cannot reach api.openalex.org over HTTPS. Run from a network-enabled terminal; cached responses are preserved.") from None
                time.sleep(2 ** attempt)
        raise PipelineError("Request failed.")
