import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getOrCreateActiveCycle, getSiteConfig, invalidateGovernanceCache } from "@/lib/governance";
import { computeFeedbackScore, getWeekLabel } from "@/lib/ranking";
import { appendTransparencyLog } from "@/lib/transparency";
import { invalidateServerCache } from "@/lib/serverCache";

/**
 * 触发反映榜周结：锁定当周 Top N 生成校方必答清单，自动开启新周期并写入公开透明审计日志
 */
export async function POST() {
  try {
    const user = await getCurrentUser();
    if (!user || (user.role !== "ADMIN" && user.role !== "OFFICIAL")) {
      return NextResponse.json(
        { error: "仅站点管理员或校方官方账号可手动触发周结结算" },
        { status: 403 }
      );
    }

    const [config, activeCycle] = await Promise.all([
      getSiteConfig(),
      getOrCreateActiveCycle(),
    ]);

    const candidates = await prisma.post.findMany({
      where: {
        isFeedback: true,
        cycleId: activeCycle.id,
        status: "PUBLISHED",
        feedbackTicket: null,
      },
    });

    if (candidates.length === 0) {
      return NextResponse.json(
        { error: "当前周期暂无可结算的新反映帖" },
        { status: 400 }
      );
    }

    const weights = {
      likeWeight: config.likeWeight,
      viewWeight: config.viewWeight,
      gravity: config.gravity,
    };

    const ranked = candidates
      .map((post) => ({
        post,
        score: computeFeedbackScore(post.likesCount, post.verifiedViews, weights),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, config.feedbackTopN);

    const now = new Date();
    const deadlineAt = new Date(
      now.getTime() + config.responseSlaDays * 86400_000
    );

    const result = await prisma.$transaction(async (tx) => {
      await tx.feedbackCycle.update({
        where: { id: activeCycle.id },
        data: { status: "SETTLED", settledAt: now },
      });

      const createdTickets = [];
      for (let i = 0; i < ranked.length; i++) {
        const item = ranked[i];
        const ticket = await tx.feedbackTicket.create({
          data: {
            cycleId: activeCycle.id,
            postId: item.post.id,
            rank: i + 1,
            snapshotScore: item.score,
            status: "PENDING",
            deadlineAt,
          },
        });
        createdTickets.push(ticket);
      }

      // 开启下一期反映榜
      const nextStarts = now;
      const nextEnds = new Date(now.getTime() + 7 * 86400_000);
      const nextLabel = `${getWeekLabel(nextEnds)}-S${String(Date.now()).slice(-3)}`;
      const nextCycle = await tx.feedbackCycle.create({
        data: {
          weekLabel: nextLabel,
          startsAt: nextStarts,
          endsAt: nextEnds,
          topN: config.feedbackTopN,
          responseSlaDays: config.responseSlaDays,
          status: "ACTIVE",
        },
      });

      await appendTransparencyLog(tx, {
        actorId: user.id,
        actorHandle: user.handle,
        action: "SETTLE_FEEDBACK_CYCLE",
        targetType: "CYCLE",
        targetId: activeCycle.id,
        reason: `完成 ${activeCycle.weekLabel} 期反映榜结算：锁定前 ${createdTickets.length} 条反映帖进入校方 ${config.responseSlaDays} 天必答清单，并开启新周期 ${nextCycle.weekLabel}。`,
        metadata: {
          settledCycle: activeCycle.weekLabel,
          nextCycle: nextCycle.weekLabel,
          ticketCount: createdTickets.length,
        },
      });

      return { createdCount: createdTickets.length, nextCycle };
    });

    invalidateGovernanceCache();
    invalidateServerCache("tickets:");
    invalidateServerCache("posts:");

    return NextResponse.json({
      ok: true,
      settledCycle: activeCycle.weekLabel,
      createdCount: result.createdCount,
      nextCycle: result.nextCycle.weekLabel,
    });
  } catch (error) {
    console.error("POST /api/feedback/settle error:", error);
    invalidateGovernanceCache();
    invalidateServerCache("tickets:");
    invalidateServerCache("posts:");

    return NextResponse.json({ error: "周结结算失败" }, { status: 500 });
  }
}
