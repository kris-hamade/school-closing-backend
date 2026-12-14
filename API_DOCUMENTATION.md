# School Closing API

Base URL for local development: `http://localhost:3023`. All responses are JSON except a successful conditional request (`304`), which has no body. No authentication is currently required.

The directory covers Michigan. The reporting feed covers Metro Detroit. A false `closed` value means there is no matched full closure. Read `originalStatus` for delays and other notices. Never infer an open school from a missing report.

## Common behavior

- Success responses use `Cache-Control: public, max-age=60, stale-if-error=300`, ETag, and (after the first valid pull) Last-Modified. Health uses `no-store`.
- Send `If-None-Match` to receive `304 Not Modified` when appropriate.
- Errors have `{ "error": { "status": 400, "message": "...", "timestamp": "...", "details": {} } }`.
- Invalid parameters return 400, unknown ISDs/endpoints return 404, and degraded health returns 503.

## `GET /api/health`

Returns service health and readiness. The original `status`, `timestamp`, `uptime`, and `data.lastUpdated/hasError/error` fields remain. Additive fields include `ready`, `configurationValid`, `data.lastAttempt`, `data.refreshing`, and current counts. Status is 200 only after a successful pull with no current configuration/fetch error; otherwise it is 503.

## `GET /api/live`

Returns `{ status: "alive", timestamp, uptime }` with 200 whenever the HTTP process is responsive. Docker uses this liveness endpoint so a temporary upstream outage does not cause a restart loop.

## Optional `GET /simulation` and `GET /simulation/api/closures`

Set `SCHOOL_SIMULATION_ENABLED=true` on the backend to serve a fictional HTML notice board and the JSON snapshot scraped from it. The normal `GET /api/closures` also returns that snapshot while enabled, so the existing dashboard exercises its normal fetch, display, search and refresh code. Its response carries `metadata.simulated`, `X-School-Simulation: true`, `X-Robots-Tag: noindex, nofollow` and `Cache-Control: no-store`. The dashboard shows a prominent fictional-data warning. When disabled, the main endpoint returns WXYZ data as usual, and the separate simulator URLs return 404. Test responses return 503 until the first successful test scrape or after a failed one.

The test response has the shape of `/api/closures` with a separate directory of 36 fictional schools. Check `metadata.simulated === true`, `metadata.round` (increments every five seconds per process), `metadata.randomSource` (`pg.hamy.app` or `local`) and `metadata.sourceNotices` (1–12 reports). The live API, its history and health are independent. Keep `CLOSING_DATA_1` pointed at the real station.

## `GET /api/closures`

Before the first successful pull, closure, summary, search and ISD lookups return 503 with `Cache-Control: no-store`. History and liveness remain available. Later pull errors retain the last good data and set `metadata.fetchError`.

Returns the existing top-level shape:

```json
{
  "closures": { "ISD": { "County": { "School": {
    "closed": true,
    "matchScore": 100,
    "originalStatus": "Closed",
    "matchedSourceName": "School District",
    "lastChecked": "2026-01-01T00:00:00.000Z",
    "firstSeen": "2026-01-01T00:00:00.000Z",
    "lastStatusChange": null
  } } } },
  "metadata": {
    "lastUpdated": "2026-01-01T00:00:00.000Z",
    "lastAttempt": "2026-01-01T00:00:00.000Z",
    "dataSource": "https://example.com/closings",
    "totalSchools": 546,
    "closedSchools": 1,
    "fetchError": null,
    "pullHistory": [],
    "sourceNotices": [{ "schoolName": "School District", "closureStatus": "Closed" }],
    "unmatchedSourceEntries": [],
    "ambiguousSourceEntries": [],
    "sourceElementCount": 1,
    "malformedSourceEntries": []
  },
  "isdStatus": { "ISD": { "allClosed": false, "closedCount": 1, "totalCount": 10 } }
}
```

`lastUpdated` is the last successful refresh; `lastAttempt` can be newer after failure. Source URL credentials, query strings, and fragments are redacted from `dataSource`.

## `GET /api/closures/school/:schoolName`

Case-insensitive substring search across directory names, aliases and matched source names. Returns `{ query, results, count, notices, metadata: { lastUpdated, fetchError } }`. The count covers directory results. The separate notices list searches source names and includes individual buildings. The optional limit applies separately to each list (default and maximum 100 unless configured). Empty, over-200-character, and invalid-limit queries return 400.

## `GET /api/closures/isd/:isdName`

Exact, case-sensitive ISD lookup after normal URL decoding. Returns `{ isdName, status, closures, metadata: { lastUpdated } }`, or 404 with `details.isdName`.

## `GET /api/closures/summary`

Returns `{ metadata, isdStatus, statistics }`. Statistics include `totalISDs`, `isdsFullyClosed`, `isdsPartiallyClosed`, and the legacy `isdsFullyOpen` (zero matched full closures, including districts with delays).

## `GET /api/closures/isd-status`

Returns `{ isdStatus, metadata: { lastUpdated } }`.

## `GET /api/closures/pull-history`

Returns `{ pullHistory, totalPulls, metadata: { lastUpdated } }`. `limit` defaults to 50 and must be 1–100. Up to 100 attempts are retained in memory. Entries contain `timestamp`, `success`, `error`, `totalSchools`, and `closedSchools`.

## `GET /api/closures/change-history`

Returns status changes, added schools, and removed schools plus total counts and metadata. `limit` defaults to 100 and must be 1–1000. Optional `type` is `status`, `added`, or `removed`; invalid values return 400. Up to 1000 events of each kind are retained in memory. The initial dataset load intentionally creates no addition events.

## Data lifecycle and diagnostics

History resets on restart. Status transitions use `closed`, `notice` or `unreported` and include previous and current source wording. The complete deduplicated source list includes unmatched and ambiguous entries. Neither closes a directory listing. Exact names and aliases have priority. A building may have its own notice even when the district has no report. Dates and partial closures remain in the station's wording.
