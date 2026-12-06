import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

const actionSchema = z.object({
  decision: z.enum(["ACCEPTED", "REJECTED"]),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }

    const { id } = await context.params;
    const body = await request.json();
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "无效决定" }, { status: 400 });
    }

    const existing = await prisma.wechatExchangeRequest.findUnique({
      where: { id },
    });
    if (!existing || existing.targetId !== user.id) {
      return NextResponse.json({ error: "请求不存在或无权处理" }, { status: 404 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.wechatExchangeRequest.update({
        where: { id },
        data: { status: parsed.data.decision, respondedAt: new Date() },
      });

      await tx.notification.create({
        data: {
          userId: existing.requesterId,
          type: "WECHAT_REQUEST",
          title:
            parsed.data.decision === "ACCEPTED"
              ? `@${user.handle} 已同意与你交换微信`
              : `@${user.handle} 婉拒了交换微信请求`,
          body:
            parsed.data.decision === "ACCEPTED"
              ? "请前往「我的 → 微信交换」查看对方微信号"
              : "你可以继续在公开广场参与讨论",
          link: "/me",
        },
      });

      return u;
    });

    return NextResponse.json({ ok: true, status: updated.status });
  } catch (error) {
    console.error("PATCH /api/wechat-requests/[id] error:", error);
    return NextResponse.json({ error: "处理微信交换请求失败" }, { status: 500 });
  }
}
