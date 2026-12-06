"use client";

/**
 * 轻量客户端 SWR 内存缓存：
 * 切换页面时 0ms 立即渲染最近数据，消除白屏/骨架屏闪烁，同时在后台静默拉取最新数据。
 */
const cacheStore = new Map<string, { data: unknown; ts: number }>();

export function getCached<T>(key: string): T | null {
  const entry = cacheStore.get(key);
  return entry ? (entry.data as T) : null;
}

export function setCached<T>(key: string, data: T): void {
  cacheStore.set(key, { data, ts: Date.now() });
}

export function invalidateCache(prefix?: string): void {
  if (!prefix) {
    cacheStore.clear();
    return;
  }
  for (const key of cacheStore.keys()) {
    if (key.startsWith(prefix)) {
      cacheStore.delete(key);
    }
  }
}

export async function fetchWithCache<T>(
  url: string,
  onData: (data: T) => void,
  options?: { force?: boolean }
): Promise<T | null> {
  if (!options?.force) {
    const cached = getCached<T>(url);
    if (cached) {
      onData(cached);
    }
  }
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    const fresh = (await res.json()) as T;
    setCached(url, fresh);
    onData(fresh);
    return fresh;
  } catch {
    return null;
  }
}

/**
 * 路由预热：悬停侧边栏或空闲时提前拉取页面数据，让点击切换真正做到瞬开
 */
export function prefetchApi(url: string): void {
  const existing = cacheStore.get(url);
  if (existing && Date.now() - existing.ts < 15_000) return;
  fetch(url, { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data) setCached(url, data);
    })
    .catch(() => {});
}
