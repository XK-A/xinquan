import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { syncOverdueTicketsThrottled } from "@/lib/governance";
import { getOrSetServerCache } from "@/lib/serverCache";

const AUTHOR_SELECT = {
  id: true,
  handle: true,
  displayName: true,
  avatarColor: true,
  role: true,
} as const;

export async function GET(request: Request) {
  try {
    // 异步节流巡检（5 分钟最多 1 次），严禁每个读请求都写库！
    syncOverdueTicketsThrottled();
    const { searchParams } = new URL(request.url);
    const cycleId = searchParams.get("cycleId") || "";

    const currentUser = await getCurrentUser();
    const cacheKey = `tickets:public:${cycleId || "all"}`;

    const publicData = await getOrSetServerCache(cacheKey, 5_000, async () => {
      const [cycles, tickets, satAgg] = await Promise.all([
        prisma.feedbackCycle.findMany({
          orderBy: { startsAt: "desc" },
          take: 24,
          include: { _count: { select: { tickets: true, posts: true } } },
        }),
        prisma.feedbackTicket.findMany({
          where: cycleId ? { cycleId } : undefined,
          orderBy: [{ rank: "asc" }, { createdAt: "asc" }],
          take: 100,
          include: {
            cycle: true,
            post: {
              include: {
                author: { select: AUTHOR_SELECT },
                tags: { include: { tag: true } },
              },
            },
            responses: {
              orderBy: { createdAt: "asc" },
              include: { author: { select: AUTHOR_SELECT } },
            },
          },
        }),
        // 数据库直接 GROUP BY 聚合满意度，避免全量拉取表决明细！
        prisma.satisfactionVote.groupBy({
          by: ["ticketId", "choice"],
          _count: { _all: true },
        }),
      ]);

      const satMap = new Map<
        string,
        { satisfied: number; unsatisfied: number }
      >();
      for (const row of satAgg) {
        const cur = satMap.get(row.ticketId) ?? {
          satisfied: 0,
          unsatisfied: 0,
        };
        if (row.choice === "SATISFIED") cur.satisfied = row._count._all;
        if (row.choice === "UNSATISFIED") cur.unsatisfied = row._count._all;
        satMap.set(row.ticketId, cur);
      }

      const now = Date.now();
      const formatted = tickets.map((t) => {
        const counts = satMap.get(t.id) ?? { satisfied: 0, unsatisfied: 0 };
        const overdueDays =
          t.status === "OVERDUE"
            ? Math.max(1, Math.ceil((now - t.deadlineAt.getTime()) / 86400_000))
            : 0;

        return {
          id: t.id,
          rank: t.rank,
          snapshotScore: t.snapshotScore,
          status: t.status,
          deadlineAt: t.deadlineAt,
          firstRespondedAt: t.firstRespondedAt,
          wasOverdue: t.wasOverdue,
          overdueDays,
          cycle: {
            id: t.cycle.id,
            weekLabel: t.cycle.weekLabel,
            settledAt: t.cycle.settledAt,
          },
          post: {
            id: t.post.id,
            content:
              t.post.status === "DELETED"
                ? `【已透明删除】原因：${t.post.deletedReason || ""}`
                : t.post.content,
            status: t.post.status,
            likesCount: t.post.likesCount,
            verifiedViews: t.post.verifiedViews,
            commentsCount: t.post.commentsCount,
            createdAt: t.post.createdAt,
            author: t.post.author,
            tags: t.post.tags.map((pt) => pt.tag.name),
          },
          responses: t.responses,
          satisfiedCount: counts.satisfied,
          unsatisfiedCount: counts.unsatisfied,
        };
      });

      formatted.sort((a, b) => a.rank - b.rank);

      const totalTickets = formatted.length;
      const respondedTickets = formatted.filter(
        (t) => t.responses.length > 0
      ).length;
      const overdueCount = formatted.filter(
        (t) => t.status === "OVERDUE"
      ).length;
      const totalSatVotes = formatted.reduce(
        (sum, t) => sum + t.satisfiedCount + t.unsatisfiedCount,
        0
      );
      const totalSatisfied = formatted.reduce(
        (sum, t) => sum + t.satisfiedCount,
        0
      );

      return {
        cycles,
        tickets: formatted,
        metrics: {
          totalTickets,
          responseRate:
            totalTickets > 0
              ? Math.round((respondedTickets / totalTickets) * 100)
              : 100,
          overdueCount,
          satisfactionRate:
            totalSatVotes > 0
              ? Math.round((totalSatisfied / totalSatVotes) * 100)
              : null,
        },
      };
    });

    // 仅查当前用户的满意度表态
    const mySatMap = new Map<string, string>();
    if (currentUser && publicData.tickets.length > 0) {
      const mine = await prisma.satisfactionVote.findMany({
        where: {
          userId: currentUser.id,
          ticketId: { in: publicData.tickets.map((t) => t.id) },
        },
        select: { ticketId: true, choice: true },
      });
      for (const s of mine) mySatMap.set(s.ticketId, s.choice);
    }

    return NextResponse.json({
      cycles: publicData.cycles,
      tickets: publicData.tickets.map((t) => ({
        ...t,
        mySatisfaction: mySatMap.get(t.id) ?? null,
      })),
      metrics: publicData.metrics,
    });
  } catch (error) {
    console.error("GET /api/feedback/tickets error:", error);
    return NextResponse.json({ error: "加载反映榜必答清单失败" }, { status: 500 });
  }
}
