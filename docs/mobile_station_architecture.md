# Mobile operator client: Field_Node station mode

## Purpose and product boundary

The mobile application is the field operator interface for a deployed Field_Node station. It uses the same station capabilities as GEOSYNC Control Desk, but communicates only over the station HTTP API after joining the station Wi-Fi network. GEOSYNC Control Desk remains useful for local development, diagnostics and test work; it is not a separate source of station business logic.

The mobile app does not connect directly to the database, serial port, GeoCOM transport or central GEOSYNC backend for station operations. All changes and instrument operations are executed and validated by Field_Node.

## Connection flow

1. The operator joins the station Wi-Fi network in Android system settings. The app does not attempt to change the phone's Wi-Fi network itself.
2. The operator opens **Узел** and either discovers `_geosync._tcp` services through Android `NsdManager`, or enters the station HTTP address manually.
3. The app calls the public `/api/v1/discovery` endpoint. Its response provides the authoritative `api_base_url` for the current station address.
4. The operator enters the station Bearer token manually. The token is not sent to public discovery; it is sent only with authenticated API requests.
5. After a successful connection, the station address and token are kept in WebView `sessionStorage` for the current app session.

## Layers

- **Presentation:** `src/views/station_view.vue` owns station connection, status, system diagnostics, catalogs, command shortcuts, cycle control, manual Learn/Measure, configuration PATCH, data export/deletion and result state.
- **API/domain client:** `src/api/station_client.ts` validates station URLs, response contracts, station IDs and an explicit action/route allowlist. It owns Bearer headers, recent-data queries, configuration reads/PATCH, export requests and request/response errors.
- **Native Android bridge:** `android/PreviewActivity.java` supplies mDNS discovery, authenticated HTTP transport and a restricted DownloadManager export action for the APK. It validates the API base URL and route/action allowlist, restricts cleartext HTTP to private/local addresses and returns operation results to Vue.
- **Result presentation:** `station_result_panel.vue` renders JSON objects and arrays as a table. Log and console output is rendered as readable preformatted text.
- **Responsive shell:** the same Vue screen and data contracts work in the desktop browser and phone WebView; narrow layouts use one-column forms, touch-friendly controls and stacked data cards.

## Control Desk parity in field mode

The station screen provides the station-facing functions available in GEOSYNC Control Desk:

| Control Desk function | Mobile field equivalent |
|---|---|
| Station status | Status panel and command result |
| Devices / cycles | Inventory panels and command shortcuts |
| Outgoing connection / sync queue | Dedicated command shortcuts |
| Config list / config show | Section selector for station, connection, Wi-Fi, devices, points, setups and cycles; full configuration JSON view |
| Config PATCH | Field selector and JSON value editor; nested fields such as `schedule` can be patched |
| Learn | Manual point ID, optional name/numeric ID, optional point creation, setup, face mode, ATR and operator confirmation before sending |
| Measure single | Selected configured point, device, setup and face mode |
| Run cycle | Per-cycle manual start action |
| Recent data / recent cycles / TPS observations | Limit and record-kind filters, with JSON table and expandable raw records |
| Station logs | Plain-text console output |
| Full data export | Authenticated ZIP download to Android Downloads (or browser download through same-origin proxy) |
| Delete all Measurements | Explicit destructive-action confirmation, then authenticated station command |

The desktop-only `docker compose ps` action is intentionally not reproduced: it inspects the development computer's Docker host, not the deployed station API. The mobile app does not expose an arbitrary shell or arbitrary remote-command facility. Control Desk itself does not offer data import in its operator UI; the mobile parity target therefore includes the desktop's export and deletion operations, not the lower-level API import endpoint.

## API boundaries

The mobile client uses:

- `GET /api/v1/discovery`, `/status`, `/system`, `/config/{section}`, `/devices/discovered`, and `/data/recent?limit=...&kind=...`.
- `POST /api/v1/cycles/{cycle_id}/run`.
- `POST /api/v1/tps/{device_id}/learn` and `/measure`.
- `POST /api/v1/command` for an explicit allowlist of station actions: status/system info, devices, cycles, outgoing connection, sync queue, logs, config reads, config PATCH, config section/device updates and measurement deletion.
- `GET /api/v1/data/export` for the station ZIP archive.

The TypeScript client and Android bridge apply matching route/action allowlists. The bridge does not accept arbitrary URLs, shell commands or arbitrary HTTP methods. Long measurement calls retain an extended response timeout because the station performs physical instrument operations synchronously.

## Security and operational notes

- The station API token is never sent to `/discovery`.
- Cleartext HTTP is accepted by the APK only for private/local network addresses. Use a trusted station Wi-Fi network; HTTP does not encrypt the token or measurement payloads.
- The token is held in session storage for the active app session and is not written to persistent local storage.
- mDNS discovery is available only after the operator has joined the station network. Manual IP entry remains available if multicast discovery is unavailable.
- Station operations are not retried automatically by the UI: a repeated Learn/Measure request could cause a second physical instrument operation.
- Measurement deletion requires a separate confirmation. Export starts an Android DownloadManager task and places the ZIP in Downloads on modern Android versions.

## Extension rules

- Keep station HTTP state separate from the central GEOSYNC API client.
- When adding a station route or command, update the allowlist in both `station_client.ts` and `PreviewActivity.java` and add tests for allowed and rejected requests.
- Reuse `station_result_panel.vue` for JSON tables and console output.
- Preserve visible in-progress state and prevent duplicate submissions for long-running operations.

## Расчёт координат неизвестного стояния

В мобильном интерфейсе есть отдельная вкладка «Расчёт стояния». Она использует сохранённые успешные записи `kind=learn` из локального `/api/v1/data/recent?kind=learn` и не отправляет новые измерительные команды.

Оператор выбирает не менее трёх разных фиксированных точек, для каждой проверяет/вводит известные координаты марки N/E/H и высоты прибора и отражателя. Из Learn используются усреднённые `hz_rad`, `v_rad` и `slope_distance_m`; снимки `point_snapshot` и `setup_snapshot` служат начальными значениями высот. Выполняется пространственная обратная засечка с нелинейным МНК по четырём неизвестным: N, E, H станции и `zerodir_rad`. Горизонтальный угол трактуется в принятой Field_Node конвенции `Hz = zerodir + atan2(ΔE, ΔN)`, вертикальный `V` — как зенитный угол Leica.

Для устойчивого решения нужны три или более геометрически разнесённые, неколлинеарные точки с корректными наклонными расстояниями. Расчёт выдаёт RMS невязок; при RMS невязок выше 50 мм или вырожденной геометрии результат не принимается. Перед записью оператор выбирает Setup и подтверждает PATCH. Меняются только `northing`, `easting`, `height`, `zerodir_rad`; другие поля Setup сохраняются. Расчёт локальный в мобильном приложении, Field_Node остаётся источником измерений и конфигурации.

Результат следует проверять по контрольной геодезической методике проекта: качество зависит от точности исходных координат, центрирования, высот, стабильности отражателя и геометрии засечки. Для производственного применения рекомендуется контрольная точка/независимая проверка после записи.
