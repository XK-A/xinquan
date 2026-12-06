import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { checkRateLimit, invalidateServerCache } from "@/lib/serverCache";

const commentSchema = z.object({
  content: z.string().trim().min(1, "评论不能为空").max(1000, "评论上限 1000 字"),
  parentId: z.string().nullable().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { error: "校外访客仅可浏览，请验证本校学生身份后评论" },
        { status: 401 }
      );
    }
    if (user.status !== "ACTIVE" || user.role === "ADMIN") {
      return NextResponse.json({ error: "当前账号无评论权限" }, { status: 403 });
    }

    const rl = await checkRateLimit(`post:comment:${user.id}`, 20, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `评论过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
        { status: 429 }
      );
    }

    const { id: postId } = await context.params;
    const body = await request.json();
    const parsed = commentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "评论内容无效" },
        { status: 400 }
      );
    }

    const post = await prisma.post.findUnique({ where: { id: postId } });
    if (!post || post.status !== "PUBLISHED") {
      return NextResponse.json({ error: "帖子不存在或已删除" }, { status: 404 });
    }

    let resolvedParentId: string | null = null;
    if (parsed.data.parentId) {
      const parent = await prisma.comment.findUnique({
        where: { id: parsed.data.parentId },
        select: { id: true, parentId: true, postId: true },
      });
      if (parent && parent.postId === postId) {
        resolvedParentId = parent.parentId ?? parent.id;
      }
    }

    const comment = await prisma.$transaction(async (tx) => {
      const created = await tx.comment.create({
        data: {
          postId,
          authorId: user.id,
          parentId: resolvedParentId,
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

      await tx.post.update({
        where: { id: postId },
        data: { commentsCount: { increment: 1 } },
      });

      if (post.authorId !== user.id) {
        await tx.notification.create({
          data: {
            userId: post.authorId,
            type: "COMMENT",
            title: `@${user.handle} 评论了你的帖子`,
            body: parsed.data.content.slice(0, 80),
            link: `/posts/${postId}`,
          },
        });
      }

      return created;
    });

    invalidateServerCache("posts:");
    return NextResponse.json({ comment }, { status: 201 });
  } catch (error) {
    console.error("POST /api/posts/[id]/comments error:", error);
    return NextResponse.json({ error: "发表评论失败" }, { status: 500 });
  }
}
