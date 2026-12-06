import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { hashVisitorIp } from "@/lib/crypto";
import { getClientIp, recordEffectiveViewBuffered } from "@/lib/serverCache";

/**
 * 高并发 24 小时有效点击去重 + 批量缓冲回写：
 * - 不在热点请求路径上直接开数据库事务，彻底消灭爆帖行锁争抢
 * - 优先使用 Redis SET NX EX 86400 去重，增量批量刷回数据库
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: postId } = await context.params;
    const user = await getCurrentUser();
    const today = new Date().toISOString().slice(0, 10);
    const ip = getClientIp(request);

    const isVerified = Boolean(user && user.status === "ACTIVE");
    const viewerKey = isVerified
      ? `user:${user!.id}`
      : `ip:${hashVisitorIp(ip, today)}`;

    const result = await recordEffectiveViewBuffered(
      postId,
      viewerKey,
      isVerified
    );

    return NextResponse.json(result);
  } catch (error) {
    console.error("POST /api/posts/[id]/view error:", error);
    return NextResponse.json({ counted: false }, { status: 200 });
  }
}
