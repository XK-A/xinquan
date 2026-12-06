import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { checkRateLimit, invalidateServerCache } from "@/lib/serverCache";

const voteSchema = z.object({
  optionIds: z.array(z.string()).min(1, "请至少选择一个选项"),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user || user.role !== "STUDENT" || user.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "仅已验证本校学生账号可参与校方公开投票（一人一票）" },
        { status: 403 }
      );
    }

    const rl = await checkRateLimit(`poll:vote:${user.id}`, 30, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "投票操作过于频繁，请稍后再试" },
        { status: 429 }
      );
    }

    const { id: pollId } = await context.params;
    const body = await request.json();
    const parsed = voteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "投票选项无效" },
        { status: 400 }
      );
    }

    const poll = await prisma.poll.findUnique({
      where: { id: pollId },
      include: { options: { select: { id: true } } },
    });

    if (!poll) {
      return NextResponse.json({ error: "投票不存在" }, { status: 404 });
    }
    if (poll.endsAt.getTime() < Date.now()) {
      return NextResponse.json({ error: "该投票已截止锁定" }, { status: 400 });
    }

    const uniqueOptionIds = Array.from(new Set(parsed.data.optionIds));
    if (!poll.allowMultiple && uniqueOptionIds.length > 1) {
      return NextResponse.json(
        { error: "该投票为单选，仅限选 1 项" },
        { status: 400 }
      );
    }

    const validIds = new Set(poll.options.map((o) => o.id));
    if (!uniqueOptionIds.every((id) => validIds.has(id))) {
      return NextResponse.json({ error: "包含无效投票选项" }, { status: 400 });
    }

    await prisma.$transaction(async (tx) => {
      await tx.pollVote.deleteMany({
        where: { pollId, userId: user.id },
      });
      await tx.pollVote.createMany({
        data: uniqueOptionIds.map((optionId) => ({
          pollId,
          optionId,
          userId: user.id,
        })),
      });
    });

    invalidateServerCache("polls:");
    return NextResponse.json({ ok: true, optionIds: uniqueOptionIds });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "请勿快速重复提交，选票已记录" },
        { status: 409 }
      );
    }
    console.error("POST /api/polls/[id]/vote error:", error);
    return NextResponse.json({ error: "投票提交失败" }, { status: 500 });
  }
}
