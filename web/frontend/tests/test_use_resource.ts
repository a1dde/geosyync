import { expect, it, vi } from 'vitest'

import { use_resource } from '@/composables/use_resource'

it('keeps the latest result when an older refresh finishes later', async () => {
  let finish_first!: (value: number[]) => void
  const load = vi.fn()
    .mockReturnValueOnce(new Promise<number[]>((resolve) => { finish_first = resolve }))
    .mockResolvedValueOnce([2])
  const resource = use_resource<number[]>(load, [])
  const first = resource.reload()
  await resource.reload()

  finish_first([1])
  await first

  expect(resource.data.value).toEqual([2])
  expect(resource.has_loaded.value).toBe(true)
  expect(resource.is_loading.value).toBe(false)
})
