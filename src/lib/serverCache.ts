import Redis from "ioredis";
import { prisma } from "./prisma";

/**
 * 生产高并发基础设施（自动支持 Redis；未配置 REDIS_URL 时平滑降级为有界进程内存缓存）
 * 涵盖：
 * 1. Short-TTL 服务端热点读缓存 + Singleflight 请求合并（防缓存击穿/惊群效应）
 * 2. IP / 用户级滑动窗口限流（防 bcrypt / 发帖 / 刷接口打满 CPU）
 * 3. O(1) 有效点击去重 + 批量缓冲回写（彻底消除爆帖行锁竞争）
 */

const globalForCache = globalThis as unknown as {
  redisClient?: Redis | null;
  memCache?: Map<string, { value: unknown; expiresAt: number }>;
  inFlight?: Map<string, Promise<unknown>>;
  rateLimits?: Map<string, { count: number; resetAt: number }>;
  viewDedup?: { date: string; keys: Set<string> };
  viewBuffer?: Map<string, { effective: number; verified: number }>;
  viewFlushTimer?: ReturnType<typeof setTimeout> | null;
};

const memCache =
  globalForCache.memCache ??
  (globalForCache.memCache = new Map<
    string,
    { value: unknown; expiresAt: number }
  >());

const inFlight =
  globalForCache.inFlight ??
  (globalForCache.inFlight = new Map<string, Promise<unknown>>());

const rateLimits =
  globalForCache.rateLimits ??
  (globalForCache.rateLimits = new Map<
    string,
    { count: number; resetAt: number }
  >());

const viewBuffer =
  globalForCache.viewBuffer ??
  (globalForCache.viewBuffer = new Map<
    string,
    { effective: number; verified: number }
  >());

function getRedis(): Redis | null {
  if (globalForCache.redisClient !== undefined) {
    return globalForCache.redisClient;
  }
  const url = process.env.REDIS_URL?.trim();
  if (!url) {
    globalForCache.redisClient = null;
    return null;
  }
  try {
    const client = new Redis(url, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 1500,
    });
    client.on("error", () => {
      // 静默降级至内存兜底，防止 Redis 临时抖动导致主站 500
    });
    globalForCache.redisClient = client;
    return client;
  } catch {
    globalForCache.redisClient = null;
    return null;
  }
}

const MAX_MEM_CACHE_ENTRIES = 500;

/**
 * 热点读缓存 + Singleflight 并发合并：
 * 即使 2,000 人在同一毫秒穿透缓存，底层数据库也只会收到 1 次查询。
 */
export async function getOrSetServerCache<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>
): Promise<T> {
  const now = Date.now();
  const local = memCache.get(key);
  if (local && local.expiresAt > now) {
    return local.value as T;
  }

  const redis = getRedis();
  if (redis && redis.status === "ready") {
    try {
      const raw = await redis.get(`agora:cache:${key}`);
      if (raw) {
        const parsed = JSON.parse(raw) as T;
        setLocalCache(key, parsed, ttlMs);
        return parsed;
      }
    } catch {
      // Fallback to loader
    }
  }

  const pending = inFlight.get(key);
  if (pending) {
    return pending as Promise<T>;
  }

  const promise = (async () => {
    try {
      const fresh = await loader();
      setLocalCache(key, fresh, ttlMs);
      if (redis && redis.status === "ready") {
        redis
          .set(`agora:cache:${key}`, JSON.stringify(fresh), "PX", ttlMs)
          .catch(() => {});
      }
      return fresh;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  return promise;
}

function setLocalCache(key: string, value: unknown, ttlMs: number) {
  if (memCache.size >= MAX_MEM_CACHE_ENTRIES) {
    const firstKey = memCache.keys().next().value;
    if (firstKey) memCache.delete(firstKey);
  }
  memCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function invalidateServerCache(prefix?: string): void {
  if (!prefix) {
    memCache.clear();
  } else {
    for (const key of memCache.keys()) {
      if (key.startsWith(prefix)) {
        memCache.delete(key);
      }
    }
  }

  const redis = getRedis();
  if (redis && redis.status === "ready") {
    const pattern = prefix ? `agora:cache:${prefix}*` : "agora:cache:*";
    redis
      .keys(pattern)
      .then((keys) => {
        if (keys.length > 0) return redis.del(...keys);
      })
      .catch(() => {});
  }
}

/**
 * 提取请求客户端 IP（兼容 Nginx/Caddy 反向代理）
 */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim() || "127.0.0.1";
  }
  return request.headers.get("x-real-ip")?.trim() || "127.0.0.1";
}

/**
 * 固定窗口限流（优先 Redis 原子计数，未接 Redis 时走有界内存）
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowSec: number
): Promise<{ allowed: boolean; remaining: number; retryAfterSec: number }> {
  const redis = getRedis();
  if (redis && redis.status === "ready") {
    try {
      const rKey = `agora:rl:${key}`;
      const count = await redis.incr(rKey);
      if (count === 1) {
        await redis.expire(rKey, windowSec);
      }
      if (count > limit) {
        const ttl = await redis.ttl(rKey);
        return {
          allowed: false,
          remaining: 0,
          retryAfterSec: Math.max(1, ttl),
        };
      }
      return {
        allowed: true,
        remaining: Math.max(0, limit - count),
        retryAfterSec: 0,
      };
    } catch {
      // Fall through to in-memory limiter
    }
  }

  const now = Date.now();
  if (rateLimits.size > 10_000) {
    for (const [k, v] of rateLimits.entries()) {
      if (v.resetAt <= now) rateLimits.delete(k);
    }
  }

  const entry = rateLimits.get(key);
  if (!entry || entry.resetAt <= now) {
    rateLimits.set(key, { count: 1, resetAt: now + windowSec * 1000 });
    return { allowed: true, remaining: limit - 1, retryAfterSec: 0 };
  }

  entry.count += 1;
  if (entry.count > limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return {
    allowed: true,
    remaining: Math.max(0, limit - entry.count),
    retryAfterSec: 0,
  };
}

/**
 * 高并发有效点击去重 + 批量缓冲落库：
 * - 去重层：O(1) Redis SET NX EX 86400（无 Redis 时按日有界 Set，上限 10 万条自动保护内存）
 * - 写入层：内存缓冲合并同类帖子增量，每 5 秒或累计满 50 次批量 UPDATE，彻底避免爆帖热点行锁！
 */
export async function recordEffectiveViewBuffered(
  postId: string,
  viewerKey: string,
  isVerified: boolean
): Promise<{ counted: boolean }> {
  const today = new Date().toISOString().slice(0, 10);
  const dedupKey = `${postId}:${viewerKey}`;
  let isFirstViewToday = false;

  const redis = getRedis();
  if (redis && redis.status === "ready") {
    try {
      const res = await redis.set(
        `agora:view:${today}:${dedupKey}`,
        "1",
        "EX",
        86400,
        "NX"
      );
      isFirstViewToday = res === "OK";
    } catch {
      isFirstViewToday = checkLocalViewDedup(today, dedupKey);
    }
  } else {
    isFirstViewToday = checkLocalViewDedup(today, dedupKey);
  }

  if (!isFirstViewToday) {
    return { counted: false };
  }

  const current = viewBuffer.get(postId) ?? { effective: 0, verified: 0 };
  current.effective += 1;
  if (isVerified) current.verified += 1;
  viewBuffer.set(postId, current);

  let totalPending = 0;
  for (const item of viewBuffer.values()) totalPending += item.effective;

  if (totalPending >= 50) {
    flushViewBuffer().catch(() => {});
  } else if (!globalForCache.viewFlushTimer) {
    globalForCache.viewFlushTimer = setTimeout(() => {
      globalForCache.viewFlushTimer = null;
      flushViewBuffer().catch(() => {});
    }, 5000);
  }

  return { counted: true };
}

function checkLocalViewDedup(today: string, dedupKey: string): boolean {
  if (!globalForCache.viewDedup || globalForCache.viewDedup.date !== today) {
    globalForCache.viewDedup = { date: today, keys: new Set<string>() };
  }
  const store = globalForCache.viewDedup.keys;
  if (store.has(dedupKey)) return false;
  if (store.size >= 100_000) {
    store.clear();
  }
  store.add(dedupKey);
  return true;
}

export async function flushViewBuffer(): Promise<void> {
  if (viewBuffer.size === 0) return;
  const snapshot = Array.from(viewBuffer.entries());
  viewBuffer.clear();

  await Promise.allSettled(
    snapshot.map(([postId, delta]) =>
      prisma.post.update({
        where: { id: postId },
        data: {
          effectiveViews: { increment: delta.effective },
          ...(delta.verified > 0
            ? { verifiedViews: { increment: delta.verified } }
            : {}),
        },
      })
    )
  );
}
