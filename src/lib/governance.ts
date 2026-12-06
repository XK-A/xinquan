import { prisma } from "./prisma";
import { getWeekLabel } from "./ranking";
import { getOrSetServerCache, invalidateServerCache } from "./serverCache";

const OVERDUE_SYNC_INTERVAL_MS = 5 * 60_000; // 5 分钟最多巡检一次，严禁读请求每次写库

const globalForGov = globalThis as unknown as {
  lastOverdueSyncAt?: number;
  overdueSyncInFlight?: Promise<void> | null;
};

/**
 * 获取站点治理配置（带 30 秒服务端缓存 + Singleflight 并发合并）
 */
export async function getSiteConfig() {
  return getOrSetServerCache("site:config", 30_000, async () => {
    let config = await prisma.siteConfig.findUnique({
      where: { id: "default" },
    });
    if (!config) {
      config = await prisma.siteConfig.create({
        data: { id: "default" },
      });
    }
    return config;
  });
}

export function invalidateGovernanceCache() {
  invalidateServerCache("site:");
}

/**
 * 获取或创建当前活跃的反映榜周结周期（带 30 秒缓存，避免每次请求重复查库）
 */
export async function getOrCreateActiveCycle() {
  return getOrSetServerCache("site:active-cycle", 30_000, async () => {
    let active = await prisma.feedbackCycle.findFirst({
      where: { status: "ACTIVE" },
      orderBy: { startsAt: "desc" },
    });

    if (!active) {
      const config = await getSiteConfig();
      const now = new Date();
      const startsAt = new Date(now);
      const day = startsAt.getDay() || 7;
      startsAt.setDate(startsAt.getDate() - day + 1);
      startsAt.setHours(0, 0, 0, 0);

      const endsAt = new Date(startsAt);
      endsAt.setDate(endsAt.getDate() + 7);
      endsAt.setMilliseconds(-1);

      const baseLabel = getWeekLabel(now);
      const existingLabel = await prisma.feedbackCycle.findUnique({
        where: { weekLabel: baseLabel },
      });
      const weekLabel = existingLabel
        ? `${baseLabel}-${Date.now().toString().slice(-4)}`
        : baseLabel;

      active = await prisma.feedbackCycle.create({
        data: {
          weekLabel,
          startsAt,
          endsAt,
          topN: config.feedbackTopN,
          responseSlaDays: config.responseSlaDays,
          status: "ACTIVE",
        },
      });
    }

    return active;
  });
}

/**
 * 节流式逾期巡检（5 分钟最多执行 1 次，且并发去重）：
 * 将所有已超过回应期限且仍处于 PENDING 的反映事项标记为 OVERDUE
 */
export function syncOverdueTicketsThrottled(): void {
  const now = Date.now();
  if (
    globalForGov.lastOverdueSyncAt &&
    now - globalForGov.lastOverdueSyncAt < OVERDUE_SYNC_INTERVAL_MS
  ) {
    return;
  }
  if (globalForGov.overdueSyncInFlight) return;

  globalForGov.lastOverdueSyncAt = now;
  globalForGov.overdueSyncInFlight = prisma.feedbackTicket
    .updateMany({
      where: {
        status: "PENDING",
        deadlineAt: { lt: new Date() },
      },
      data: {
        status: "OVERDUE",
        wasOverdue: true,
      },
    })
    .then((res) => {
      if (res.count > 0) {
        invalidateServerCache("tickets:");
      }
    })
    .catch((err) => {
      console.error("Background overdue sync failed:", err);
    })
    .finally(() => {
      globalForGov.overdueSyncInFlight = null;
    });
}
