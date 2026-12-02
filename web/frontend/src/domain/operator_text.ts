const statuses: Record<string, string> = {
  active: 'В работе', enabled: 'Включено', disabled: 'Выключено',
  reachable: 'На связи', unreachable: 'Нет связи', idle: 'Готов', busy: 'Занят',
  completed: 'Завершён', cancelled: 'Отменён', failed: 'Ошибка',
  selected: 'Выбран', unknown: 'Нет данных', ok: 'Исправен',
  fixed: 'Опорный', free: 'Станция', monitoring: 'Контрольный',
  'in tolerance': 'В допуске', 'out of tolerance': 'За допуском',
}

export function format_status_label(status: string): string {
  return statuses[status.trim().toLowerCase()] ?? (/[а-яё]/i.test(status) ? status : 'Нет данных')
}

export function format_method_label(method?: string): string {
  const [face, failure] = method?.split(',') ?? []
  const label: Record<string, string> = {
    face_i: 'Круг I', face_ii: 'Круг II', per_point_two_face: 'Два круга на каждом пункте',
    batch_two_face: 'Сначала круг I, затем круг II',
  }
  if (!face || !label[face]) return 'Способ измерения не указан'
  if (failure === 'skip') return `${label[face]} · пропуск пункта при ошибке`
  if (failure === 'abort') return `${label[face]} · остановка при ошибке`
  return label[face]
}

export function format_cycle_date(value: string | null | undefined): string {
  return value ? value.replace('T', ' ').slice(0, 16) : '—'
}

const channels: Record<string, string> = {
  temperature: 'Температура', temperature_c: 'Температура, °C', air_temperature_c: 'Температура воздуха, °C',
  pressure: 'Давление', pressure_hpa: 'Давление, гПа', humidity: 'Влажность', humidity_pct: 'Влажность, %',
  x: 'Наклон по X', y: 'Наклон по Y',
  tilt_x: 'Наклон по X', tilt_y: 'Наклон по Y', northing: 'Север', easting: 'Восток', height: 'Высота',
  readtable: 'Таблица показаний', readmeasurement: 'Показание', getvalue: 'Показание', getvalues: 'Показания',
  getxy: 'Наклон по двум осям', getxytemperature: 'Наклон и температура',
  gga: 'Координаты спутникового приёмника', position: 'Координаты', getdistance: 'Расстояние',
  initialize: 'Подготовка датчика',
}

export function format_channel_label(name: string): string {
  return channels[name.toLowerCase()] ?? name.replaceAll('_', ' ').replace(/([а-яa-z])([A-Z])/g, '$1 $2')
}

export function resolve_channel_name(label: string, existing: string[]): string {
  return existing.find((name) => format_channel_label(name) === label) ?? label
}

const instrument_fields: Record<string, string> = {
  Instrument: 'Прибор', 'Instrument Name': 'Модель прибора', 'Serial Nr': 'Серийный номер',
  Firmware: 'Версия прошивки', 'Build user interface': 'Версия меню прибора',
  'Prism Name': 'Призма', 'Prism Correction': 'Поправка призмы',
  'Atmos PPM': 'Атмосферная поправка', 'Geo PPM': 'Геометрическая поправка',
  'Scale at C.M.': 'Масштаб на осевом меридиане', 'Offset to C.M.': 'Отступ от осевого меридиана',
  'Height Reduction PPM': 'Поправка за высоту', 'Individual PPM': 'Индивидуальная поправка',
  'Refraction Correction': 'Поправка за рефракцию', 'Refractive Scale': 'Коэффициент рефракции',
  'Earth Radius': 'Радиус Земли', 'Battery State': 'Состояние батареи',
  'Longitudinal Tilt': 'Продольный наклон', 'Transverse Tilt': 'Поперечный наклон',
}

export function format_instrument_field_label(name: string): string {
  return instrument_fields[name] ?? 'Параметр прибора'
}

export function format_connection_label(mode: string): string {
  const key = mode.toLowerCase()
  if (key.includes('tcp') || key.includes('pakbus')) return 'По сети'
  if (key.includes('485')) return 'Шина RS-485'
  if (key.includes('232') || key === 'serial') return 'Последовательный порт'
  return 'Проводное подключение'
}

export function format_operation_error(status: number, detail: string): string {
  if (/robotics could not be unlocked/i.test(detail)) return 'Прибор ответил, но GeoCOM не разрешил управление приводами.'
  if (/instrument motion test failed/i.test(detail)) return 'Прибор не подтвердил поворот в обе стороны и возврат к цели.'
  if (status === 401) return 'Доступ закончился. Откройте приложение заново.'
  if (status === 403) return 'У вас нет разрешения на это действие.'
  if (status === 409 && /busy|занят/i.test(detail)) return 'Прибор занят. Дождитесь окончания операции.'
  if (status === 409) return 'Данные уже изменились или запись существует. Обновите экран и повторите действие.'
  if (/not oriented|orient the|oriented station/i.test(detail)) return 'Сначала ориентируйте выбранную станцию.'
  if (/connection is disabled/i.test(detail)) return 'Подключение выбранного прибора выключено.'
  if (/retired|decommission/i.test(detail)) return 'Этот пункт выведен из работы.'
  if (status === 404) return 'Запись не найдена. Обновите список.'
  if (status === 422) return 'Проверьте выбранные параметры и повторите действие.'
  if (status >= 500) return 'Не удалось выполнить действие. Проверьте связь с прибором и повторите попытку.'
  return 'Не удалось выполнить действие. Попробуйте ещё раз.'
}
