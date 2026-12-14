const cache = new Map()
const inflight = new Map()

export function cachedRequest(key, fetcher, ttlMs = 30_000) {
  const now = Date.now()
  const entry = cache.get(key)
  if (entry && entry.expiresAt > now) {
    return Promise.resolve(entry.value)
  }

  if (inflight.has(key)) {
    return inflight.get(key)
  }

  const result = fetcher()
  if (!result || typeof result.then !== 'function') {
    return result
  }

  const tracked = result.then(
    (value) => {
      inflight.delete(key)
      if (ttlMs > 0) {
        cache.set(key, { value, expiresAt: Date.now() + ttlMs })
      }
      return value
    },
    (error) => {
      inflight.delete(key)
      throw error
    }
  )

  inflight.set(key, tracked)
  return tracked
}

export function invalidateCache(key) {
  cache.delete(key)
}

export function invalidateCachePrefix(prefix) {
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) {
      cache.delete(key)
    }
  }
}

export function clearRequestCache() {
  cache.clear()
  inflight.clear()
}
