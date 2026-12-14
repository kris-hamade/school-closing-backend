# School Closing Backend

Express API that polls [WXYZ Metro Detroit](https://www.wxyz.com/weather/school-closings-delays), retains school and organization notices, and matches reports to a Michigan directory grouped by ISD and county. The default local address is `http://localhost:3023`.

## Coverage and winter checks

The station is regional. A district without a match has no reported closure in this feed. Confirm decisions with the district. Individual buildings, delays and ambiguous names remain visible in `metadata.sourceNotices` even when no district is counted as closed.

The December 14, 2026 directory was checked against the [Michigan EEM public data sets](https://cepi.state.mi.us/eem/PublicDatasets.aspx). All 536 Open-Active LEA districts are represented, plus three selected public school academies and seven other organizations. This is not a complete building or charter directory. Use the LEA District CSV to check official names against `states/michigan.json` and `states/michigan-aliases.json`. Compare EntityCountyName and ISD separately because ISDs can cross county lines.

Before release, run `npm test`, `npm run verify:frontend` with the adjacent frontend installed, and `node test-matches.js --live` with a configured source. Compare the live notice names and dates with the station. After publishing the backend and frontend, compare [health](https://snowday.hamy.app/api/health) and [site data](https://misnowday.com/api/closures) for recent timestamps and notice parity. Allow for separate polling and cache intervals.

## Requirements

- Node.js 22 or newer
- A closure source URL whose entries use the configured source's `.closing`, `.text--primary.js-sort-value`, and `.text--secondary` markup

## Local setup

```sh
cp .env.example .env
npm ci
npm test
npm start
```

Set `CLOSING_DATA_1` in `.env` to the upstream closure page. The server starts in degraded mode when this value is missing or the initial pull fails; `/api/health` returns 503 until one valid dataset has been loaded. Configuration values and URL credentials/query parameters are never returned by the API.

Useful commands:

```sh
npm run dev            # Node watch mode
npm test               # local-fixture unit and integration tests
npm run test:coverage  # built-in coverage report
npm run lint           # syntax validation
npm start              # production process
node test-matches.js    # safe local matching diagnostic
node test-matches.js --live  # explicitly contact CLOSING_DATA_1
```

Tests do not use the network or production data. Paths are resolved relative to this repository, not the shell's working directory.

## Configuration

See [.env.example](.env.example). Important defaults are port `3023`, poll interval `150000` ms, request timeout `10000` ms, two retries with exponential backoff, match threshold `85`, and search limit `100`. A relative `MICHIGAN_DATA_PATH` is resolved from the repository root.

Allowed browser origins are `http://localhost:5173`, `http://127.0.0.1:5173`, and `FRONTEND_ORIGIN` (default `https://misnowday.com`).

## Reliability model

- Refresh calls share one in-flight promise, so scheduled and manual refreshes cannot overlap.
- Polling schedules the next run only after the current attempt finishes.
- HTTP failures are retried only for network errors, 408, 429, and 5xx responses.
- An explicit no-active-closings message in the station's closings module clears previous reports. Empty, unexpected, or wholly malformed markup is rejected.
- A failed pull preserves the last valid closures and successful `lastUpdated`; `lastAttempt`, `fetchError`, and pull history show the failure.
- SIGINT/SIGTERM stop polling, abort the upstream request, and drain HTTP connections.

Exact names and aliases take priority over normalized and fuzzy matches. Unmatched and ambiguous notices are listed separately in metadata and do not close any district. Check these lists when the source or directory changes.

## Docker

```sh
docker build -t school-closing-api .
docker run --rm -p 3023:3023 -e CLOSING_DATA_1=https://example.com/closings school-closing-api
```

The image uses a pinned Node/Alpine tag, installs from `package-lock.json`, runs as the unprivileged `node` user, and includes an API health check.

The runtime working directory is `/usr/src/app`. The path `/app` points to the same files. Leave the startup command and working directory at their image defaults when possible. Existing `npm start` overrides work in either directory. Avoid mounting a volume over the application directory because it hides the packaged files. The container health check follows `PORT` (default 3023).

Pull requests run the tests and exercise a local fixture in the built container. Only a successful push to `main` can publish the tested image to GHCR. The workflow tags each image with its full commit SHA and updates `latest` only for the current main commit. Use a previously verified SHA or digest for rollback. Publishing does not itself restart a running server.

## Optional ChatGPT School Closings simulator

In Portainer, pull the current `ghcr.io/kris-hamade/school-closing-backend:latest` image. Edit the backend container (or its stack), add the environment variable below, then redeploy or recreate the container. Keep your current ports, `CLOSING_DATA_1` and other settings. Restarting an existing container alone does not change its environment.

```dotenv
SCHOOL_SIMULATION_ENABLED=true
```

- Open [the fictional school board](https://snowday.hamy.app/simulation) or [its test API](https://snowday.hamy.app/simulation/api/closures). Locally, use the same paths on `http://localhost:3023`. If a reverse proxy only forwards `/api`, also forward `/simulation` and its subpaths to this container.
- Every five seconds the backend picks 1–12 of 36 fictional schools and assigns closures or one- or two-hour delays. It requests the HTML board over the container's own HTTP listener, parses it and matches it against a separate directory. Check the round number, timestamp and “Read by test API” indicator. Pause freezes your browser view only.
  - With the flag enabled, the normal `/api/closures` response switches to the fictional snapshot. This makes the existing dashboard, search, counts and refresh cycle exercise the simulator. A visible warning marks the page as test data. Health still reports the real WXYZ poll. The public scraper rejects the simulation page. No extra service or port is required. The test URLs are public when enabled.
- Each enabled instance requests 25 numbers from `https://pg.hamy.app/v1/entropy/uint32?count=25` once per round (about 12 requests/minute, even without viewers). No school or viewer data is sent. Unavailable or malformed batches use local Node randomness.
- To turn it off, set `SCHOOL_SIMULATION_ENABLED=false` or remove the variable and recreate the container. Both test URLs return 404, and the generation and polling stop.

## Frontend integration

The adjacent `school-closing` project automatically tries `http://127.0.0.1:3023/api/closures` in development before production. With both projects running, its `/api/closures` response should include `x-closures-upstream: local`.

See [API_DOCUMENTATION.md](API_DOCUMENTATION.md) for endpoint contracts.
