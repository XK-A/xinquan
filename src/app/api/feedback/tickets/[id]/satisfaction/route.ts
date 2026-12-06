import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { checkRateLimit, invalidateServerCache } from "@/lib/serverCache";

const satSchema = z.object({
  choice: z.enum(["SATISFIED", "UNSATISFIED"]),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user || user.role !== "STUDENT" || user.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "仅认证本校学生可对校方回应进行满意度表态" },
        { status: 403 }
      );
    }

    const rl = await checkRateLimit(`ticket:sat:${user.id}`, 30, 60);
    if (!rl.allowed) {
      return NextResponse.json({ error: "操作过于频繁，请稍后再试" }, { status: 429 });
    }

    const { id: ticketId } = await context.params;
    const body = await request.json();
    const parsed = satSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "表态选项无效" }, { status: 400 });
    }

    const ticket = await prisma.feedbackTicket.findUnique({
      where: { id: ticketId },
      include: { _count: { select: { responses: true } } },
    });
    if (!ticket || ticket._count.responses === 0) {
      return NextResponse.json(
        { error: "校方尚未回应，暂不可进行满意度表态" },
        { status: 400 }
      );
    }

    await prisma.satisfactionVote.upsert({
      where: { ticketId_userId: { ticketId, userId: user.id } },
      update: { choice: parsed.data.choice },
      create: { ticketId, userId: user.id, choice: parsed.data.choice },
    });

    const grouped = await prisma.satisfactionVote.groupBy({
      by: ["choice"],
      where: { ticketId },
      _count: { _all: true },
    });

    invalidateServerCache("tickets:");
    return NextResponse.json({
      choice: parsed.data.choice,
      satisfiedCount:
        grouped.find((g) => g.choice === "SATISFIED")?._count._all ?? 0,
      unsatisfiedCount:
        grouped.find((g) => g.choice === "UNSATISFIED")?._count._all ?? 0,
    });
  } catch (error) {
    console.error("Satisfaction vote error:", error);
    return NextResponse.json({ error: "满意度表态失败" }, { status: 500 });
  }
}
