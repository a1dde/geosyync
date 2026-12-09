# GEOSYNC web client

TypeScript and Vue. Management screens use the GEOSYNC backend API. The
«Узел» screen uses the Field_Node HTTP API; it does not connect to the database
or instruments directly.

```
frontend (this) -> backend API -> application API -> backend API -> database
frontend / APK -> Field_Node station API -> station hardware and local storage
```

## Run

```powershell
cd web/frontend
npm install
copy .env.example .env
npm run dev
```

The dev server proxies `/api`, `/health` and `/version` to the backend, so the
browser sees a single origin and CORS never enters the picture. Point the proxy
with `VITE_DEV_API_TARGET`; leave `VITE_API_BASE_URL` empty in development.

Start the backend separately:

```powershell
cd web/backend
uvicorn main:app        # the default port 8000 matches VITE_DEV_API_TARGET
```

```powershell
npm run typecheck
npm test
npm run build
```

## Development access

The dev server proxies the central GEOSYNC backend (`/api`, `/health`,
`/version`) to `VITE_DEV_API_TARGET` and the Field_Node station API through
`/station-api` to `VITE_DEV_STATION_TARGET`. The station target defaults to
`http://127.0.0.1:8766`; override it when the station is exposed elsewhere.
The station proxy preserves `/api/v1`, so a browser request to
`/station-api/api/v1/discovery` is forwarded to the station's
`/api/v1/discovery` endpoint.

The client decides how it may talk to the backend:

| Mode | When | Effect |
|---|---|---|
| `token` | a token was handed over | requests carry it as a bearer credential |
| `dev-open` | `npm run dev`, no token | the interface opens, and a notice states what the backend needs |
| `blocked` | a production build, no token | the interface states plainly that no request will succeed |

For `dev-open` to actually reach data, start the backend with
`AUTH_REQUIRED=false`, which makes it treat every caller as Root. Alternatively
put a real token in `VITE_DEV_OPERATION_TOKEN` and leave verification on.

`dev-open` cannot occur in anything produced by `vite build`. The two guards are
written against `import.meta.env.DEV`, which is false in every build regardless
of `--mode`, so both branches are constant-folded away: a token left in
`VITE_DEV_OPERATION_TOKEN` is verifiably absent from the bundle, and
`accessMode()` can only answer `token` or `blocked`. The bypass exists solely
while the dev server is running. `tests/test_session.ts` pins the decision
itself, including the production answer.

What does remain in a build is the notice text of the development banner, since
it is static markup that names `AUTH_REQUIRED=false` and
`VITE_DEV_OPERATION_TOKEN`. It is unreachable prose, not a code path.

## Operation token

There is no login here, because the backend issues no tokens. The
administrative layer mints a short-lived Root operation token and launches this
client with it:

```
https://geosync.example/points?token=<operation token>
```

The token is moved into session storage and removed from the URL, then sent as a
bearer credential on every call. A missing token is stated plainly in the shell
rather than hidden behind failing requests.

## Navigation

Composition and order are a contract, defined once in `src/navigation.ts` and
used by the router, the sidebar and the mobile bottom bar:

Узел, Тахеометры, Датчики, Пункты, Группы и Расписание (SETUP), затем
Цикл (FIELD).

`tests/test_navigation.ts` fails if the order changes, if a tab is added or
removed, or if a quarantined screen (Analyzer, Adjustment, Network Design, Field
Test, Signal Scan, Abriss, IPI, import) appears. Changing the navigation means
changing the plan table and both interface mockups in the same step.

## UI contract matrix

| Screen / action | Backend endpoint | Operation | Application API | Mobile |
|---|---|---|---|---|
| Узел: connect and load field context | `GET /api/v1/discovery`, `/status`, `/system`, `/config/{cycles,devices,points,setups}`, `/devices/discovered`, `/data/recent` | station Bearer token | Field_Node API | cards |
| Узел: run a configured cycle | `POST /api/v1/cycles/{id}/run` | station Bearer token | Field_Node API | one-column cards |
| Sensors: list connections and sensors | `GET /api/connections/`, `GET /api/sensors/` | `read` | — | cards, one per row |
| Sensors: create or edit a connection | `POST`/`PUT /api/connections/` | `configure` | — | panel below the lists |
| Sensors: create or edit a sensor | `POST`/`PUT /api/sensors/`, `GET /api/points/` | `configure` | — | panel below the lists |
| Sensors: service state | `GET /api/application-status` | `read` | `GET /status` | status pill above the list |
| Points: list, sort, filter | `GET /api/points/`, `GET /api/pt_statuses/` | `read` | — | cards; controls stack |
| Points: create one | `POST /api/points/`, `GET /api/meas_cycles/` | `configure` | — | panel below the list |
| Points: edit one | `PUT /api/points/{id}` | `configure` | — | panel below the list, actions sticky |
| Groups: list and members | `GET /api/groups/`, `GET /api/pts_grps/`, `GET /api/points/` | `read` | — | two stacked lists |
| Groups: create or rename | `POST`/`PUT /api/groups/` | `configure` | — | panel below the list |
| Schedule: list sequences | `GET /api/cycle_seq/`, `GET /api/methods/` | `read` | — | cards |
| Schedule: create or edit a sequence | `POST`/`PUT /api/cycle_seq/` | `configure` | — | panel below the list |
| Measure: run one cycle | `POST /api/measurements/run` | `measure` | `POST /measure` | single-column form, action in the bottom bar |
| Measure: show the result | `GET /api/measurement-cycles/{id}` | `read` | — | cards with dN, dE, dH |
Not yet built, and deliberately: the two-step point import
(`/api/points/import/preview` and `/import/commit`), and creating or editing the
remaining reference data. The endpoints exist; the screens do not.

The «Узел» screen uses Field_Node's local HTTP API directly and keeps its
connection details in session storage only. After the public discovery request,
the client uses the station's returned `api_base_url` for all API calls. The APK
uses Android NSD to find `_geosync._tcp` services and a restricted native bridge
for API requests; plain HTTP is accepted only when the hostname resolves to
local/private addresses. No station credentials are embedded in the APK.

Field_Node does not provide CORS headers. The browser build can connect only
when the station API is same-origin or is exposed through a same-origin reverse
proxy whose discovery response also returns a same-origin `api_base_url`; it
reports this limitation rather than sending credentials to a request the
browser cannot complete. During development, Vite's same-origin station proxy is enabled by default;
`VITE_DEV_STATION_TARGET` only overrides its target. Production browser
deployments need proxy configuration outside this static frontend; the APK
connects directly.

Points, connections, sensors, groups and sequences are the exception: each table
carries the schema's own columns, and the right-hand panel writes them. Every
editor is the same shell (`editor_panel.vue`) over the same field readers
(`use_draft_fields.ts`), so a form cannot grow its own idea of what an empty
numeric input means.

Two conversions are not obvious and are therefore pinned by tests. Point sigmas
are shown and typed in millimetres while the database stores metres. And a
sequence's interval is entered as a value with a unit, then encoded into
`cycle_seq.period`, a DATETIME column that holds an offset from 2000-01-01
rather than a moment in time — the encoding the desktop client and the scheduler
already use. Units follow the desktop's own set of seconds, minutes and hours, so
a fortnight reads as `336 h`.

Measurement methods are the remaining gap: a sequence must name one, no screen
creates them, so the New sequence button stays disabled and says why on a
deployment that defines none.

The «Узел» screen comes first because it establishes the active field context.
The former object list did not switch the backend database; that remains a
deployment-level choice. The Field_Node API supplies station status, configured
devices, sensors, points, setups and cycles, plus detected-device state. The
client requests these sections separately rather than loading the aggregate
configuration, and only exposes a safe subset of configured device fields. This
station catalog does not replace the GEOSYNC project's full object or point
catalog.

## Layout

The desktop layout follows the PyQt client: a white sidebar with SETUP and FIELD
groups, the crimson `#D51B1C` accent only on the active tab and primary actions,
a dense table with right-aligned figures, and a status bar carrying the schema
revision.

On a narrow screen the sidebar becomes a bottom bar in the same order, forms
collapse to one column, actions move to a fixed bar within thumb reach, and each
table row becomes a card. The table and the cards are one DOM: CSS prefixes every
cell with its column label, so a number never loses its unit.
