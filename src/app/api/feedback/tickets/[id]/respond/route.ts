import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { invalidateServerCache } from "@/lib/serverCache";

const respondSchema = z.object({
  status: z.enum(["IN_PROGRESS", "RESOLVED", "DECLINED"]),
  content: z
    .string()
    .trim()
    .min(10, "官方回应正文不能少于 10 字，杜绝敷衍回复")
    .max(3000),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user || user.role !== "OFFICIAL") {
      return NextResponse.json(
        { error: "仅带蓝V认证的校方官方账号可发布正式回应" },
        { status: 403 }
      );
    }

    const { id: ticketId } = await context.params;
    const body = await request.json();
    const parsed = respondSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "回应内容无效" },
        { status: 400 }
      );
    }

    const ticket = await prisma.feedbackTicket.findUnique({
      where: { id: ticketId },
      include: { post: { select: { id: true, authorId: true } } },
    });
    if (!ticket) {
      return NextResponse.json({ error: "该反映事项不存在" }, { status: 404 });
    }

    const now = new Date();
    const isOverdueNow = ticket.status === "OVERDUE" || now > ticket.deadlineAt;

    const response = await prisma.$transaction(async (tx) => {
      const created = await tx.officialResponse.create({
        data: {
          ticketId,
          authorId: user.id,
          status: parsed.data.status,
          content: parsed.data.content,
        },
        include: {
          author: {
            select: {
              id: true,
              handle: true,
              displayName: true,
              avatarColor: true,
              role: true,
            },
          },
        },
      });

      await tx.feedbackTicket.update({
        where: { id: ticketId },
        data: {
          status: parsed.data.status,
          firstRespondedAt: ticket.firstRespondedAt ?? now,
          wasOverdue: ticket.wasOverdue || (!ticket.firstRespondedAt && isOverdueNow),
        },
      });

      await tx.notification.create({
        data: {
          userId: ticket.post.authorId,
          type: "OFFICIAL_RESPONSE",
          title: `校方官方账号回应了你的反映榜提案`,
          body: parsed.data.content.slice(0, 90),
          link: `/posts/${ticket.post.id}`,
        },
      });

      return created;
    });

    invalidateServerCache("tickets:");
    invalidateServerCache("posts:");
    return NextResponse.json({ response }, { status: 201 });
  } catch (error) {
    console.error("POST /api/feedback/tickets/[id]/respond error:", error);
    return NextResponse.json({ error: "提交官方回应失败" }, { status: 500 });
  }
}
