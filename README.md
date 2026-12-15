# GEOSYNC Web — Field_Node operator client

`Geosync_Web` is the Vue 3 + TypeScript mobile/web operator client for a deployed Field_Node station.

## Local development

```bash
cd web/frontend
npm ci
npm run dev -- --host 127.0.0.1
```

Open `http://127.0.0.1:5173`.

Build the Android APK from the repository root with the Android build script documented in `web/frontend/android/`.

## Field operation

The operator connects to the station from **Узел** using mDNS discovery or the station HTTP address and its Bearer token. After a successful authenticated status check, the configuration and field-operation tabs become available. The active station session is shared by the application shell and all routes, so navigation does not disconnect the station.

The interface has separate routes for station parameters, upstream connection, Wi-Fi, total stations, sensors, points, setups, schedules, instrument operations and output. Learn, Single Measure and Cycle start are grouped under **Операции**. **Вывод** separates station log text from structured JSON records.

All station operations are direct HTTP requests to Field_Node. The mobile app does not invoke PowerShell, Docker commands or Control Desk CLI commands. Field_Node remains responsible for configuration validation, instrument control and data persistence.

See [`docs/mobile_station_architecture.md`](docs/mobile_station_architecture.md) for route mapping, session lifecycle, API contracts and security boundaries.

## Конфигурации Field_Node

Редакторы Points, Cycles и Setups загружают схему через `GET /api/v1/config/schema`. Все поддерживаемые редактируемые поля схемы доступны в универсальном редакторе; сложные массивы и объекты редактируются как JSON. Добавлены подтверждаемое удаление с предварительным просмотром зависимостей, сброс текущего раздела и полный сброс Points/Cycles/Setups. В Android WebView новые маршруты и команды включены в allowlist.

`targetHeight` — единственное каноническое поле целевой высоты точки.
