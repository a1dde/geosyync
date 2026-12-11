# Geosync_Web — мобильный клиент Field_Node

## Назначение

`Geosync_Web` — Vue 3 + TypeScript интерфейс полевого оператора. В режиме Field_Node приложение напрямую обращается к HTTP API полевой станции. Центральный API, база данных центрального сервиса, Docker CLI и PowerShell не используются для команд станции.

## Навигация

Каждая рабочая область имеет отдельный маршрут и экран:

| Маршрут | Раздел | Источник данных Field_Node |
|---|---|---|
| `/field-node` | Узел / подключение и состояние | `/discovery`, `/status`, `/system` |
| `/station-config` | Общие параметры станции | `/config/station` |
| `/connection` | Исходящая синхронизация | `/config/connection` |
| `/wifi` | Wi-Fi | `/config/wifi` |
| `/connections` | Тахеометры | `/config/devices`, фильтр TPS/Leica |
| `/sensors` | Датчики | `/config/devices`, фильтр sensor |
| `/points` | Пункты | `/config/points` |
| `/setups` | Стояния | `/config/setups` |
| `/schedule` | Расписание и циклы | `/config/cycles` |
| `/operations` | Learn / Single Measure / Cycle start | `/tps/{id}/learn`, `/tps/{id}/measure`, `/cycles/{id}/run` |
| `/data` | TPS observations, Cycles, справка и ZIP-экспорт | `/data/recent`, `/data/export` |
| `/output` | Консоль и JSON-таблица | `/command` action `logs`, `/data/recent` |

The configuration editor loads `/devices/drivers` whenever the `devices` section is opened. The same enum-backed station catalog powers both device creation and PATCH editing of the `driver` field; sensor and total-station drivers are filtered by the selected device kind. A missing descriptor is reported by the API and is not offered as a selectable driver.

Группы намеренно не представлены как отдельная конфигурация: Field_Node не имеет раздела `groups` и не предоставляет API управления группами. Создание фиктивного экрана групп привело бы к расхождению UI и серверной модели. Если группировка точек нужна полевой станции, это отдельное расширение доменной модели и API.

## Сессия станции

- Оператор подключает телефон к Wi-Fi станции в системных настройках Android.
- На экране «Узел» Android APK автоматически ищет `_geosync._tcp.local.` через `NsdManager`; браузерная версия не имеет универсального mDNS API и использует резервный ручной ввод адреса.
- После DNS-SD разрешения Android Bridge возвращает IPv4, порт и доступные TXT-поля (`station_id`, `station_name`, `api_version`).
- mDNS используется только для обнаружения адреса и порта станции. Сразу после выбора найденной станции приложение показывает поле Bearer-токена; проверка API выполняется только после ввода токена.
- `GET /api/v1/discovery` возвращает идентификатор станции и канонический `api_base_url` только после проверки `Authorization: Bearer <token>`. Discovery не заменяет авторизацию: каждый HTTP-запрос к API, включая проверку идентификатора, требует действующий токен.
- После ввода токена приложение проверяет авторизацию запросом `GET /api/v1/status`.
- В `sessionStorage` сохраняются только адрес станции и API URL. Bearer-токен хранится только в оперативном состоянии активной сессии и не восстанавливается после перезапуска.
- Состояние активного подключения хранится в модуле `api/station_session.ts`, а не внутри route-компонента. Поэтому переходы между вкладками не сбрасывают соединение.
- При запуске приложения сохранённый адрес подставляется в форму подключения, но токен обязательно запрашивается заново. Автоматическое восстановление авторизованной сессии отключено.

## Архитектура клиента

### Слои

- `api/station_client.ts` — типы контрактов, URL validation, route/action allowlist, Bearer auth, запросы и разбор ошибок.
- `api/station_session.ts` — единое реактивное состояние соединения и восстановление сессии.
- `api/station_output.ts` — последнее представление результата команды для вкладки вывода.
- `views/station_home_view.vue` — подключение, состояние и диагностика станции.
- `views/station_config_view.vue` — общий компонент редактора для самостоятельных конфигурационных маршрутов; конкретный раздел задаётся route props.
- `views/station_operations_view.vue` — Learn, Single Measure и ручной запуск цикла.
- `views/station_output_view.vue` — отдельная вкладка консоли и JSON-таблицы.
- `components/station_result_panel.vue` — представление структурированных результатов и консольного вывода.
- `android/PreviewActivity.java` — Android mDNS discovery, HTTP bridge и скачивание ZIP. Его allowlist должен оставаться согласованным с TypeScript-клиентом.

### Конфигурационные изменения

Экран конфигурации получает исходный раздел через `GET /api/v1/config/{section}`. Для изменения отдельного поля строится минимальный вложенный PATCH. В браузерной версии он отправляется на `PATCH /api/v1/config/{section}` или `PATCH /api/v1/config/{section}/{item_id}`. В Android APK используется совместимый HTTP command contract `POST /api/v1/command` с действием `patch_config`, поскольку реализация Java bridge основана на `HttpURLConnection` и не должна полагаться на поддержку нестандартного PATCH-метода на всех версиях Android:

```json
{
  "action": "patch_config",
  "payload": {
    "section": "cycles",
    "item_id": "cycle-01",
    "patch": {
      "schedule": {
        "enabled": true
      }
    }
  }
}
```

Это сохраняет остальные поля объекта и позволяет редактировать вложенные параметры без замены всей конфигурации. Для boolean, чисел, строк, enum и массивов строк доступны специализированные редакторы. Сложные вложенные структуры пока сохраняют диагностический JSON-редактор. Значения и ограничения окончательно проверяет Field_Node.

Устройства, пункты, стояния и циклы редактируются по стабильному ID. Общие разделы `station`, `connection` и `wifi` патчатся без `item_id`. Валидация и фактическая запись остаются ответственностью Field_Node.

### Операции

- Learn отправляет `point_id`, `setup_id`, `face_mode`, `use_atr` и, при необходимости, параметры создания пункта.
- Single Measure отправляет один выбранный `point_id` в `point_ids`, а также `setup_id`, `face_mode`, `use_atr` и `allow_single_face`.
- Cycle start вызывает `POST /api/v1/cycles/{cycle_id}/run`.
- Долгие физические операции не повторяются автоматически. Повторный запуск может привести к повторному движению прибора и повторным измерениям.

### Вывод

Вкладка «Данные» отдельно показывает TPS observations и Cycles, объясняет их связь и предоставляет прямое скачивание ZIP через Android DownloadManager с опросом статуса до завершения или ошибки. В браузере экспорт использует Blob и может потребовать значительный объём памяти для больших архивов.

Вкладка «Вывод» разделяет два режима:
- **Консоль** — текст журнала станции, полученный действием `logs`.
- **JSON-таблица** — последние записи `/data/recent`, включая TPS observations и Learn.

Последний результат операции также публикуется в общем состоянии вывода и доступен после перехода на соответствующую вкладку. Для просмотра вложенных структур используется дерево JSON: каждый объект и массив можно сворачивать и раскрывать независимо; корневой объект открыт, вложенные ветви по умолчанию свёрнуты.

## Безопасность

- Bearer-токен не публикуется через mDNS. HTTP-запрос `/api/v1/discovery` выполняется только с `Authorization: Bearer <token>`.
- В APK HTTP разрешён только в пределах локальных/private адресов согласно проверкам Android bridge. HTTP не шифрует токен и данные; используйте доверенную сеть станции.
- Токен не сохраняется ни в `sessionStorage`, ни в `localStorage`; адрес станции может сохраняться отдельно от учётных данных.
- UI не предоставляет произвольный URL, произвольный HTTP method, shell или PowerShell.
- Изменение конфигурации API-токена станции может потребовать переподключения с новым токеном.
- Удаление Measurements и очистка журналов доступны в панели «Обслуживание станции» на экранах «Узел» и «Данные». Обе операции требуют явного подтверждения; Android Bridge разрешает только эти строго ограниченные команды с пустым payload.

## Проверки и сопровождение

После изменения маршрутов и station API необходимо:
1. Выполнить `npm ci`.
2. Выполнить `npm run typecheck`.
3. Выполнить `npm test`.
4. Выполнить `npm run build`.
5. Для любого нового API-маршрута синхронно обновить allowlist `station_client.ts` и `android/PreviewActivity.java`.
6. Проверить подключение в Android APK и в браузере через настроенный Vite same-origin proxy.

Станция остаётся единственным источником истины для конфигурации, исполнения измерений и хранения результатов.


## Табличный просмотр и выбор полей конфигурации

Экран конфигурации станции (`station_config_view.vue`) отображает выбранную запись
в виде таблицы с колонками «Поле», «Тип» и «Значение». Вложенные объекты раскрываются
в строки с точечным путём (`connection.host`, `options.initialize`); массивы выводятся
как JSON-значения. Секреты (token/password/secret/credential/private_key) маскируются.

Редактирование выполняется через выпадающий список, а не произвольный ввод пути.
Список допустимых путей задан явно в `FIELD_OPTIONS` и синхронизирован с моделями
`Field_Node/geosync/station/config.py` и штатными JSON-конфигурациями. Для полей
`devices`, `cycles`, `setups` и `points` PATCH применяется к выбранной записи;
для одиночных разделов — к разделу целиком. Boolean, числовые, строковые и перечислимые поля редактируются специализированными контролами; `point_ids` и `sensor_ids` — списками элементов. Для секретных полей значение не подставляется в интерфейс и требуется явный ввод нового секрета. Сложные структуры пока остаются в JSON-режиме. Если в конфигурации присутствуют дополнительные
поля, они отображаются в таблице, но не становятся автоматически редактируемыми:
для этого поле необходимо явно добавить в `FIELD_OPTIONS` после проверки его
поддержки и семантики на стороне Field_Node.

## Создание новых конфигурационных записей

В редакторе конфигурации доступно создание целой записи для разделов `cycles`, `points` и `setups` через кнопку «Добавить запись». Формы собирают структурированный объект без необходимости вручную писать JSON: цикл получает тип, интервал, устройство/датчики и список точек; точка создаётся как запись для последующего обучения; стояние получает координаты. Перед сохранением Field_Node повторно проверяет объект по модели `StationConfig` и ограничениям доменной конфигурации.

Создание выполняется авторизованным запросом `POST /api/v1/config/{section}` с полным объектом записи. Для `setups` поле `id` используется как ключ словаря и не сохраняется как поле объекта. Идентификаторы должны быть уникальными. Для циклов проверяются существование TPS/датчиков/точек, тип цикла и интервал; новый цикл сохраняется в конфигурации и передаётся менеджеру циклов. Для точек и стояний также выполняются штатная проверка модели и сохранение конфигурации. ### Ручное добавление тахеометров и датчиков

В разделе «Тахеометры» кнопка «Добавить вручную · новое подключение» открывает
сначала полную форму подключения, а затем форму нового стояния тахеометра. Можно
задать имя, тип линии (RS-232, RS-485 или TCP), порт/адрес, скорость, адрес на шине,
состояние и параметры подключения без предварительного обнаружения прибора. После
сохранения создаётся запись подключения, затем запись стояния с выбранными пунктом,
циклом и высотой прибора. Автопоиск остаётся дополнительным способом заполнения
параметров, а не обязательным условием создания.

В разделе «Датчики» ручное добавление выполняется через выбор драйвера, измеряемой
величины и пункта. При отсутствии подходящего подключения можно выбрать «Создать
подключение»: встроенная форма позволяет задать тип линии и все параметры вручную,
а также настройки опроса и специфические поля драйвера (например, Campbell). При
сохранении создаются подключение и запись датчика, а параметры драйвера сохраняются
в `config_json.sensor_config`. Совместимость типа линии с драйвером проверяется до
сохранения. Таким образом, обнаружение датчика или тахеометра станцией не является
предварительным условием ручного добавления.

Эти формы создают рабочие записи в API Control Desk (`connections`, `sensors` и
`TPS setups`); они не подменяют физическое обнаружение или тест связи. После создания
рекомендуется отдельно выполнить тест подключения и проверить фактический обмен с
прибором.


## Mobile maintenance and resilient configuration

The mobile station view provides authenticated actions to delete all measurements and clear station logs. Log cleanup truncates `station.log` and removes rotated `station.log.*` files; each destructive action requires operator confirmation. The mDNS discovery result only fills the station address: the Bearer-token field remains visible and required. Numeric configuration edits are parsed explicitly before PATCH, and the `Обновить` action applies the value immediately and reloads the station configuration.


## Устойчивость сессии при навигации

Авторизованная сессия хранится в памяти приложения, а не в состоянии отдельного route-компонента. Повторный вызов `restore_station_session()` из-за монтирования вкладки возвращает уже активную сессию без перезаписи её токена сохранённым неавторизованным адресом. Временная ошибка сети или HTTP 401 отображается в текущем разделе и не переводит пользователя на выбор станции. Сессия завершается явной командой «Отключиться»; при закрытии приложения in-memory токен исчезает, а сохранённым остаётся только адрес станции.


## Navigation and station status presentation

- Station maintenance actions (delete measurements and clear logs) are presented only on the Data tab.
- The Node tab reloads station status and system information when mounted while an authenticated in-memory session remains active.
- Shared API response output is cleared after route navigation; configuration views also clear their local response panel when the route changes.
- The configuration editor constrains grid children and all form controls to the available card width; long select labels are ellipsized in the trigger and remain readable in the dropdown.

### Sensor driver catalog

When a Field_Node session is active, the sensor editor reads `GET /api/v1/sensors/drivers` from that station. The selectable list comes from the explicit `SensorDriverKey` enum; JSON descriptors are loaded by exact key only to enrich metadata. The endpoint requires the active Bearer token. The editor does not select the first driver automatically; a user must explicitly choose a driver. The current supported system consists of Field_Node and Geosync_Web.


## Station device driver catalog

The station configuration editor loads selectable device drivers from the authenticated
`GET /api/v1/devices/drivers` endpoint. Field_Node builds this list from the explicit `SensorDriverKey` and `TotalStationDriverKey` enums. JSON descriptors are loaded by exact key and the Docker image must copy `sensors/` into the runtime image. The editor
filters this catalogue by device kind (`sensor` / `tps`), requires an explicit selection,
and never assigns a default driver. Android WebView Bridge allows this read-only route.
