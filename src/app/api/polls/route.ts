import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getOrSetServerCache, invalidateServerCache } from "@/lib/serverCache";

const createPollSchema = z.object({
  title: z.string().trim().min(4, "投票标题至少 4 字").max(120),
  description: z.string().trim().min(6, "请填写投票背景说明").max(1500),
  options: z
    .array(z.string().trim().min(1).max(120))
    .min(2, "至少需要 2 个选项")
    .max(8, "最多支持 8 个选项"),
  allowMultiple: z.boolean().optional().default(false),
  quorumPercent: z.number().int().min(1).max(100).optional().default(20),
  isBinding: z.boolean().optional().default(true),
  durationDays: z.number().int().min(1).max(30).optional().default(7),
  ticketId: z.string().nullable().optional(),
});

export async function GET() {
  try {
    const currentUser = await getCurrentUser();

    // 公共聚合结果走 5 秒单飞缓存：彻底禁止将全部 poll_votes 明细加载进 Node 内存！
    const publicData = await getOrSetServerCache("polls:public", 5_000, async () => {
      const [totalStudents, polls, voterCounts] = await Promise.all([
        prisma.user.count({ where: { role: "STUDENT", status: "ACTIVE" } }),
        prisma.poll.findMany({
          orderBy: { createdAt: "desc" },
          take: 50,
          include: {
            creator: {
              select: {
                id: true,
                handle: true,
                displayName: true,
                avatarColor: true,
                role: true,
              },
            },
            ticket: {
              select: {
                id: true,
                rank: true,
                cycle: { select: { weekLabel: true } },
                post: { select: { id: true, content: true } },
              },
            },
            options: {
              orderBy: { sortOrder: "asc" },
              include: { _count: { select: { votes: true } } },
            },
          },
        }),
        // 仅返回“每个投票 1 行去重人数”，5 万条选票也只返回 10 行！
        prisma.$queryRaw<Array<{ pollId: string; cnt: bigint | number }>>`
          SELECT "pollId", COUNT(DISTINCT "userId") AS cnt
          FROM "PollVote"
          GROUP BY "pollId"
        `,
      ]);

      const voterCountMap = new Map<string, number>();
      for (const row of voterCounts) {
        voterCountMap.set(row.pollId, Number(row.cnt));
      }

      const now = Date.now();
      const formatted = polls.map((p) => {
        const uniqueVoterCount = voterCountMap.get(p.id) ?? 0;
        const participationPercent =
          totalStudents > 0
            ? Math.min(100, Math.round((uniqueVoterCount / totalStudents) * 100))
            : 0;
        const totalBallots = p.options.reduce(
          (sum, o) => sum + o._count.votes,
          0
        );

        return {
          id: p.id,
          title: p.title,
          description: p.description,
          allowMultiple: p.allowMultiple,
          quorumPercent: p.quorumPercent,
          isBinding: p.isBinding,
          endsAt: p.endsAt,
          isClosed: p.endsAt.getTime() < now,
          createdAt: p.createdAt,
          creator: p.creator,
          ticket: p.ticket,
          uniqueVoterCount,
          totalStudents,
          participationPercent,
          quorumReached: participationPercent >= p.quorumPercent,
          options: p.options.map((o) => ({
            id: o.id,
            label: o.label,
            votesCount: o._count.votes,
            percent:
              totalBallots > 0
                ? Math.round((o._count.votes / totalBallots) * 100)
                : 0,
          })),
        };
      });

      return { polls: formatted, totalStudents };
    });

    // 仅查当前登录用户本人的选票（走索引，最多返回几条）
    const myVotesByPoll = new Map<string, string[]>();
    if (currentUser && publicData.polls.length > 0) {
      const mine = await prisma.pollVote.findMany({
        where: {
          userId: currentUser.id,
          pollId: { in: publicData.polls.map((p) => p.id) },
        },
        select: { pollId: true, optionId: true },
      });
      for (const v of mine) {
        const arr = myVotesByPoll.get(v.pollId) ?? [];
        arr.push(v.optionId);
        myVotesByPoll.set(v.pollId, arr);
      }
    }

    return NextResponse.json({
      polls: publicData.polls.map((p) => ({
        ...p,
        myOptionIds: myVotesByPoll.get(p.id) ?? [],
      })),
      totalStudents: publicData.totalStudents,
    });
  } catch (error) {
    console.error("GET /api/polls error:", error);
    return NextResponse.json({ error: "加载公开投票失败" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user || user.role !== "OFFICIAL") {
      return NextResponse.json(
        { error: "仅校方官方账号可发起校方公开投票" },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = createPollSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "投票参数无效" },
        { status: 400 }
      );
    }

    const endsAt = new Date(
      Date.now() + parsed.data.durationDays * 86400_000
    );

    const poll = await prisma.poll.create({
      data: {
        creatorId: user.id,
        title: parsed.data.title,
        description: parsed.data.description,
        allowMultiple: parsed.data.allowMultiple,
        quorumPercent: parsed.data.quorumPercent,
        isBinding: parsed.data.isBinding,
        ticketId: parsed.data.ticketId || null,
        endsAt,
        options: {
          create: parsed.data.options.map((label, idx) => ({
            label,
            sortOrder: idx + 1,
          })),
        },
      },
    });

    invalidateServerCache("polls:");
    return NextResponse.json({ id: poll.id, ok: true }, { status: 201 });
  } catch (error) {
    console.error("POST /api/polls error:", error);
    return NextResponse.json({ error: "创建公开投票失败" }, { status: 500 });
  }
}
