import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import ManualControl from '@/components/tachymeter_manual_control.vue'
import Operations from '@/views/station_operations_view.vue'
import { station_connection, station_connected } from '@/api/station_session'

const python = process.env.FIELD_NODE_SIM_PYTHON
it.skipIf(!python).each([false, true])('drives Vue and Field_Node with auto park %s', async (auto_park) => {
  const root = resolve(process.cwd(), '../../../Field_Node')
  const child = spawn(python!, ['tests/kolida_ui_simulator.py', ...(auto_park ? ['--auto-park'] : [])], {
    cwd: root, env: { ...process.env, PYTHONPATH: root, PYTHONIOENCODING: 'utf-8' },
  })
  child.stderr.on('data', data => console.error(String(data)))
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const commands: string[] = []
  let last: { body: Record<string, any>; v: number } | undefined
  const send = async (url: string, init: RequestInit) => {
    child.stdin.write(JSON.stringify({ url: new URL(url).pathname, method: init.method,
      headers: init.headers, content: init.body }) + '\n')
    const line = await lines.next()
    if (line.done) throw Error('Simulator exited')
    const reply = JSON.parse(line.value)
    commands.push(...reply.commands)
    if (init.method === 'POST') {
      last = reply
      console.log(new URL(url).pathname, reply.status, reply.commands.filter((cmd: string) => /^(9027|9028|9037|2108|6002)/.test(cmd)).join(' '))
    }
    return new Response(JSON.stringify(reply.body), { status: reply.status })
  }
  vi.stubGlobal('fetch', send)
  station_connection.value = { base_url: location.origin, token: 'sim-only' }
  station_connected.value = true
  const panel = mount(Operations, { global: { stubs: { StationResultPanel: true, teleport: true } } })
  const click = async (label: string) => {
    const button = panel.findAll('button').find(item => item.text() === label)
    expect(button?.element.disabled, panel.text().slice(-400)).toBe(false)
    await button!.trigger('click')
  }
  const done = async () => {
    await panel.vm.$nextTick()
    await vi.waitFor(() => expect(panel.findAll('button').find(item => item.text() === 'Обновить' && !item.element.closest('[role=dialog]'))!.element.disabled).toBe(false), { timeout: 10000 })
    expect(panel.find('.notice-error').exists(), panel.text().slice(-400)).toBe(false)
  }
  vi.stubGlobal('confirm', () => true)
  const remote = panel.getComponent(ManualControl)
  const manual = async (label: string) => {
    const button = remote.findAll('button').find(item => item.text() === label)
    expect(button?.element.disabled, remote.text().slice(-400)).toBe(false)
    await button!.trigger('click')
    await vi.waitFor(() => expect(remote.text()).not.toContain('Ожидание подтверждения'), { timeout: 10000 })
    await vi.waitFor(() => expect(remote.text()).not.toContain('Определение…'))
    expect(remote.find('.notice-error').exists(), remote.text().slice(-400)).toBe(false)
  }
  const face = async (target: string) => {
    await manual('Обновить Face')
    await vi.waitFor(() => expect(remote.text()).not.toContain('Определение…'))
    const label = target === 'face_i' ? 'Face I' : 'Face II'
    if (remote.get('.face-value').text() !== label) await manual('Переключить на ' + label)
    expect(remote.get('.face-value').text()).toBe(label)
  }
  try {
    await done()
    await manual('Ручное управление')
    await vi.waitFor(() => expect(remote.find('input[type=number]').exists(), remote.text()).toBe(true))
    await remote.get('input[type=number]').setValue('0.05')
    const blocked = await send(location.origin + '/api/v1/tps/kolida-01/aim', {
      method: 'POST', headers: { Authorization: 'Bearer sim-only', 'Content-Type': 'application/json' },
      body: JSON.stringify({ horizontal_delta_deg: 0.1, vertical_delta_deg: 0 }),
    })
    expect(blocked.status).toBe(409)
    expect((await blocked.json()).detail).toContain('631980.40/4817.80')
    expect(commands.some(cmd => cmd.startsWith('9027:'))).toBe(false)
    await manual('Сбросить незавершённую команду')
    expect(last?.body.result.reset).toBe(true)
    expect(commands.filter(cmd => cmd.startsWith('6002,'))).toHaveLength(1)
    expect(commands.some(cmd => cmd.startsWith('9027:'))).toBe(false)
    for (const label of ['◀', '▶', '▲', '▼', 'Наведение ATR', 'Измерить расстояние', 'Запрос остановки']) await manual(label)
    await face('face_ii')
    await face('face_i')
    await remote.get('[aria-label="Закрыть пульт"]').trigger('click')
    await click('Learn')
    for (const point of ['P1', 'P2']) {
      if (point === 'P2') {
        await manual('Ручное управление')
        await vi.waitFor(() => expect(remote.find('input[type=number]').exists()).toBe(true))
        await manual('▶')
        await remote.get('[aria-label="Закрыть пульт"]').trigger('click')
        await click('Learn')
      }
      await panel.findAll('select')[1].setValue(point)
      await click('Выполнить Learn')
      await click('Подтвердить learn')
      await done()
      expect(last?.body.result.learned_faces_saved).toEqual(['face_i', 'face_ii'])
    }
    await click('Single Measure')
    await click('Измерить пункт')
    await click('Подтвердить measure')
    await done()
    expect(last?.body.result.measurements[0].faces_measured).toBe(2)
    await click('Cycle start')
    await click('Запустить цикл')
    await click('Подтвердить cycle')
    await done()
    expect(last?.body.result.ok_count).toBe(2)
    expect(last?.body.result.measurements.map((item: { faces_measured: number }) => item.faces_measured)).toEqual([2, 2])
    if (auto_park) expect(last?.v).toBeCloseTo(Math.PI, 9)
    await manual('Ручное управление')
    await vi.waitFor(() => expect(remote.find('input[type=number]').exists()).toBe(true))
    if (auto_park) await manual('▲')
    await face('face_ii')
    await manual('Парковка')
    expect(commands.at(-1)).toBe('2026:')
    expect(last?.v).toBeCloseTo(Math.PI, 9)
    expect(last?.body.result.parked_downward).toBe(true)
    await manual('▲')
    expect(last?.v).toBeCloseTo(Math.PI - Math.PI / 3600, 8)
    expect(commands.filter(cmd => cmd.startsWith('2108:'))).toHaveLength(11)
  } finally {
    panel.unmount()
    child.stdin.end()
    station_connected.value = false
    vi.unstubAllGlobals()
  }
}, 60000)
