import { beforeEach, describe, expect, it, vi } from 'vitest'
import { dismissAllToasts, subscribeToasts, toast, type ToastEntry } from './toast'

describe('toast notification store', () => {
  beforeEach(() => {
    dismissAllToasts()
  })

  it('publishes, deduplicates by key, splits title/description, and invokes onDismiss hooks', () => {
    let latest: ToastEntry[] = []
    const unsub = subscribeToasts((list) => {
      latest = list
    })

    const onDismiss = vi.fn()
    const id1 = toast.info('SMART: 正常\n温度 35°C', { duration: 0, dedupeKey: 'smart', onDismiss })
    const id2 = toast.info('重复消息', { duration: 0, dedupeKey: 'smart' })
    expect(id2).toBe(id1)
    expect(latest).toHaveLength(1)
    expect(latest[0].title).toBe('SMART: 正常')
    expect(latest[0].description).toBe('温度 35°C')

    toast.dismissByKey('smart')
    expect(latest).toHaveLength(0)
    expect(onDismiss).toHaveBeenCalledTimes(1)

    unsub()
  })

  it('caps visible toast queue at 5 items', () => {
    let latest: ToastEntry[] = []
    const unsub = subscribeToasts((list) => {
      latest = list
    })
    for (let i = 0; i < 8; i++) {
      toast.success(`msg-${i}`, { duration: 0 })
    }
    expect(latest).toHaveLength(5)
    expect(latest[0].description).toBe('msg-3')
    expect(latest[4].description).toBe('msg-7')
    unsub()
  })
})
