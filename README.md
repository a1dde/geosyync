# Локальный просмотр фронтенда

В PowerShell из корня проекта:

```powershell
cd web/frontend
npm ci
npm run dev -- --host 127.0.0.1
```

[http://127.0.0.1:5173](http://127.0.0.1:5173).

```Сборка APK
npm --prefix web/frontend ci
.\web\frontend\android\build_apk.ps1
```


## Mobile field operator mode

The **Узел** screen is the field operator client for a deployed Field_Node station. After joining the station Wi-Fi network, the operator discovers the station over mDNS or enters its IP address, supplies the station Bearer token, and then uses the station HTTP API. It covers the station-facing Control Desk workflow: status and diagnostics, devices/cycles/connection/queue commands, configuration viewing and PATCH for all station sections, Learn, Measure single, cycle execution and schedules, recent data/log inspection, full ZIP export and confirmed Measurements deletion. JSON responses are displayed in tables and log output in a console-style panel.

The mobile app intentionally does not expose the development computer's Docker controls or arbitrary remote shell commands. See `docs/mobile_station_architecture.md` for the API allowlist, connection sequence and security boundaries.

### Расчёт стояния в мобильном операторе

Отдельная вкладка «Расчёт стояния» выполняет пространственную обратную засечку по сохранённым Learn для минимум трёх известных фиксированных точек. Оператор вводит координаты и проверяет высоты, просматривает рассчитанные N/E/H и `zerodir_rad`, затем подтверждает запись четырёх параметров в выбранный Setup через PATCH. Это не автоматическое изменение конфигурации: без явного подтверждения PATCH не отправляется.
