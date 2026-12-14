import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  cachedRequest,
  invalidateCache,
  invalidateCachePrefix,
  clearRequestCache,
} from '@/api/requestCache.js'

describe('requestCache', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    clearRequestCache()
  })

  afterEach(() => {
    vi.useRealTimers()
    clearRequestCache()
  })

  it('deduplicates concurrent in-flight requests for the same key', async () => {
    let resolveFetch
    const fetcher = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve
        })
    )

    const p1 = cachedRequest('courses:list', fetcher, 10_000)
    const p2 = cachedRequest('courses:list', fetcher, 10_000)

    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(p1).toBe(p2)

    resolveFetch({ data: ['c1'] })
    await expect(p1).resolves.toEqual({ data: ['c1'] })
    await expect(p2).resolves.toEqual({ data: ['c1'] })
  })

  it('serves cached responses until TTL expires', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce({ data: 'first' })
      .mockResolvedValueOnce({ data: 'second' })

    await expect(cachedRequest('k1', fetcher, 5_000)).resolves.toEqual({ data: 'first' })
    await expect(cachedRequest('k1', fetcher, 5_000)).resolves.toEqual({ data: 'first' })
    expect(fetcher).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(5_001)
    await expect(cachedRequest('k1', fetcher, 5_000)).resolves.toEqual({ data: 'second' })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('does not cache rejected promises', async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ data: 'recovered' })

    await expect(cachedRequest('k2', fetcher, 5_000)).rejects.toThrow('boom')
    await expect(cachedRequest('k2', fetcher, 5_000)).resolves.toEqual({ data: 'recovered' })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('invalidates exact keys and prefixes', async () => {
    const fetcher = vi.fn().mockResolvedValue({ data: 'ok' })

    await cachedRequest('courses:archives:1', fetcher, 10_000)
    await cachedRequest('courses:archives:2', fetcher, 10_000)
    expect(fetcher).toHaveBeenCalledTimes(2)

    invalidateCache('courses:archives:1')
    await cachedRequest('courses:archives:1', fetcher, 10_000)
    await cachedRequest('courses:archives:2', fetcher, 10_000)
    expect(fetcher).toHaveBeenCalledTimes(3)

    invalidateCachePrefix('courses:archives:')
    await cachedRequest('courses:archives:2', fetcher, 10_000)
    expect(fetcher).toHaveBeenCalledTimes(4)
  })
})
