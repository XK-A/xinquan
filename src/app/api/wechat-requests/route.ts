import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { decryptWechatId } from "@/lib/crypto";

const createReqSchema = z.object({
  targetUserId: z.string().min(1),
  postId: z.string().optional(),
  message: z
    .string()
    .trim()
    .min(2, "请附上一句简短说明（如组队/失物招领）")
    .max(120),
});

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }

    const [incoming, outgoing] = await Promise.all([
      prisma.wechatExchangeRequest.findMany({
        where: { targetId: user.id },
        orderBy: { createdAt: "desc" },
        include: {
          requester: {
            select: {
              id: true,
              handle: true,
              displayName: true,
              avatarColor: true,
              wechatEncrypted: true,
            },
          },
        },
      }),
      prisma.wechatExchangeRequest.findMany({
        where: { requesterId: user.id },
        orderBy: { createdAt: "desc" },
        include: {
          target: {
            select: {
              id: true,
              handle: true,
              displayName: true,
              avatarColor: true,
              wechatEncrypted: true,
            },
          },
        },
      }),
    ]);

    return NextResponse.json({
      incoming: incoming.map((r) => ({
        id: r.id,
        message: r.message,
        status: r.status,
        postId: r.postId,
        createdAt: r.createdAt,
        respondedAt: r.respondedAt,
        peer: {
          id: r.requester.id,
          handle: r.requester.handle,
          displayName: r.requester.displayName,
          avatarColor: r.requester.avatarColor,
        },
        // 仅当双方明确同意交换后才解密展示微信号
        revealedWechatId:
          r.status === "ACCEPTED" && r.requester.wechatEncrypted
            ? decryptWechatId(r.requester.wechatEncrypted)
            : null,
      })),
      outgoing: outgoing.map((r) => ({
        id: r.id,
        message: r.message,
        status: r.status,
        postId: r.postId,
        createdAt: r.createdAt,
        respondedAt: r.respondedAt,
        peer: {
          id: r.target.id,
          handle: r.target.handle,
          displayName: r.target.displayName,
          avatarColor: r.target.avatarColor,
        },
        revealedWechatId:
          r.status === "ACCEPTED" && r.target.wechatEncrypted
            ? decryptWechatId(r.target.wechatEncrypted)
            : null,
      })),
    });
  } catch (error) {
    console.error("GET /api/wechat-requests error:", error);
    return NextResponse.json({ error: "加载微信交换请求失败" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user || user.role !== "STUDENT" || user.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "仅认证学生可发起交换微信请求" },
        { status: 403 }
      );
    }

    if (!user.hasWechatConfigured) {
      return NextResponse.json(
        { error: "请先在「我的 → 微信交换设置」中填写你的微信号（后端加密保存）" },
        { status: 400 }
      );
    }

    const body = await request.json();
    const parsed = createReqSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "请求参数无效" },
        { status: 400 }
      );
    }

    if (parsed.data.targetUserId === user.id) {
      return NextResponse.json({ error: "不能向自己发起交换微信" }, { status: 400 });
    }

    const target = await prisma.user.findUnique({
      where: { id: parsed.data.targetUserId },
      select: {
        id: true,
        role: true,
        allowWechatExchange: true,
        wechatEncrypted: true,
      },
    });

    if (!target || target.role !== "STUDENT") {
      return NextResponse.json({ error: "目标学生账号不存在" }, { status: 404 });
    }
    if (!target.allowWechatExchange || !target.wechatEncrypted) {
      return NextResponse.json(
        { error: "对方未开启“允许接收交换微信请求”" },
        { status: 403 }
      );
    }

    // 单日发起限流防骚扰（每日最多 5 次）
    const since = new Date(Date.now() - 86400_000);
    const todayCount = await prisma.wechatExchangeRequest.count({
      where: { requesterId: user.id, createdAt: { gt: since } },
    });
    if (todayCount >= 5) {
      return NextResponse.json(
        { error: "今日交换微信请求已达上限（5 次/天）" },
        { status: 429 }
      );
    }

    const reqRecord = await prisma.$transaction(async (tx) => {
      const created = await tx.wechatExchangeRequest.create({
        data: {
          requesterId: user.id,
          targetId: target.id,
          postId: parsed.data.postId || null,
          message: parsed.data.message,
        },
      });
      await tx.notification.create({
        data: {
          userId: target.id,
          type: "WECHAT_REQUEST",
          title: `@${user.handle} 请求与你交换微信联系方式`,
          body: parsed.data.message,
          link: "/me",
        },
      });
      return created;
    });

    return NextResponse.json({ id: reqRecord.id, ok: true }, { status: 201 });
  } catch (error) {
    console.error("POST /api/wechat-requests error:", error);
    return NextResponse.json({ error: "发起交换微信请求失败" }, { status: 500 });
  }
}
