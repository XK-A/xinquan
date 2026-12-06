import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { checkRateLimit, invalidateServerCache } from "@/lib/serverCache";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { error: "校外访客仅可浏览，请验证本校学生身份后再点赞" },
        { status: 401 }
      );
    }
    if (user.status !== "ACTIVE" || user.role === "ADMIN") {
      return NextResponse.json({ error: "当前账号无点赞权限" }, { status: 403 });
    }

    const rl = await checkRateLimit(`post:like:${user.id}`, 60, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "操作太快了，请稍后再试" },
        { status: 429 }
      );
    }

    const { id: postId } = await context.params;

    // 所有读写放进同一事务内，防止快速连点竞态导致主键冲突或计数漂移
    const result = await prisma.$transaction(async (tx) => {
      const post = await tx.post.findUnique({
        where: { id: postId },
        select: { id: true, status: true, likesCount: true },
      });
      if (!post || post.status !== "PUBLISHED") {
        throw new Error("NOT_FOUND");
      }

      const deleted = await tx.postLike.deleteMany({
        where: { postId, userId: user.id },
      });

      if (deleted.count > 0) {
        const updated = await tx.post.update({
          where: { id: postId },
          data: { likesCount: { decrement: deleted.count } },
          select: { likesCount: true },
        });
        return { liked: false, likesCount: Math.max(0, updated.likesCount) };
      }

      await tx.postLike.create({
        data: { postId, userId: user.id },
      });
      const updated = await tx.post.update({
        where: { id: postId },
        data: { likesCount: { increment: 1 } },
        select: { likesCount: true },
      });
      return { liked: true, likesCount: updated.likesCount };
    });

    invalidateServerCache("posts:");
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Error && error.message === "NOT_FOUND") {
      return NextResponse.json({ error: "帖子不存在或已删除" }, { status: 404 });
    }
    // 并发双击唯一键冲突时优雅返回最新真实状态而非 500
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const { id: postId } = await context.params;
      const post = await prisma.post.findUnique({
        where: { id: postId },
        select: { likesCount: true },
      });
      return NextResponse.json({
        liked: true,
        likesCount: post?.likesCount ?? 0,
      });
    }
    console.error("POST /api/posts/[id]/like error:", error);
    return NextResponse.json({ error: "点赞操作失败" }, { status: 500 });
  }
}
