import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getOrCreateActiveCycle, getSiteConfig } from "@/lib/governance";
import {
  computeFeedbackScore,
  computeHotScore,
  extractTagsFromContent,
} from "@/lib/ranking";
import {
  checkRateLimit,
  getOrSetServerCache,
  invalidateServerCache,
} from "@/lib/serverCache";

const createPostSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "内容不能为空")
    .max(2000, "正文上限 2000 字"),
  tags: z.array(z.string()).max(8).optional().default([]),
  images: z.array(z.string()).max(9).optional().default([]),
  isFeedback: z.boolean().optional().default(false),
  quotePostId: z.string().nullable().optional(),
});

const AUTHOR_SELECT = {
  id: true,
  handle: true,
  displayName: true,
  avatarColor: true,
  role: true,
  allowWechatExchange: true,
} as const;

const POST_INCLUDE = {
  author: { select: AUTHOR_SELECT },
  tags: { include: { tag: true } },
  quotePost: {
    include: {
      author: { select: AUTHOR_SELECT },
    },
  },
  feedbackTicket: {
    select: {
      id: true,
      rank: true,
      status: true,
      deadlineAt: true,
      wasOverdue: true,
      cycle: { select: { weekLabel: true } },
    },
  },
} as const;

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const feed = searchParams.get("feed") || "latest"; // latest | hot | feedback
    const tag = searchParams.get("tag")?.trim() || "";
    const authorHandle = searchParams.get("author")?.trim() || "";
    const cursor = searchParams.get("cursor")?.trim() || "";
    const limit = Math.min(
      60,
      Math.max(10, Number(searchParams.get("limit") || 40))
    );

    const [currentUser, config, activeCycle] = await Promise.all([
      getCurrentUser(),
      getSiteConfig(),
      getOrCreateActiveCycle(),
    ]);

    const cacheKey = `posts:feed:${feed}:tag:${tag}:author:${authorHandle}:cur:${cursor}:lim:${limit}`;

    const publicPayload = await getOrSetServerCache(cacheKey, 3_000, async () => {
      const weights = {
        likeWeight: config.likeWeight,
        viewWeight: config.viewWeight,
        gravity: config.gravity,
      };

      const baseWhere: Record<string, unknown> = {};
      if (tag) {
        baseWhere.tags = { some: { tag: { name: tag } } };
      }
      if (authorHandle) {
        baseWhere.author = {
          handle: authorHandle.replace(/^@/, "").toLowerCase(),
        };
      }

      let rawPosts;
      if (feed === "feedback") {
        // 按当周点赞与认证点击直接取 Top 候选，彻底消除“仅取最新 60 条”导致周一高赞反映帖丢榜的盲区
        rawPosts = await prisma.post.findMany({
          where: {
            ...baseWhere,
            isFeedback: true,
            cycleId: activeCycle.id,
            status: "PUBLISHED",
          },
          take: 100,
          orderBy: [{ likesCount: "desc" }, { verifiedViews: "desc" }],
          include: POST_INCLUDE,
        });
      } else if (feed === "hot") {
        // 合并近 14 天高互动候选 + 最新 40 条，保证大流量日热帖不被挤出候选池
        const since = new Date(Date.now() - 14 * 86400_000);
        const [topEngaged, recent] = await Promise.all([
          prisma.post.findMany({
            where: {
              ...baseWhere,
              status: "PUBLISHED",
              createdAt: { gte: since },
            },
            take: 80,
            orderBy: [{ likesCount: "desc" }, { effectiveViews: "desc" }],
            include: POST_INCLUDE,
          }),
          prisma.post.findMany({
            where: { ...baseWhere, status: "PUBLISHED" },
            take: 40,
            orderBy: { createdAt: "desc" },
            include: POST_INCLUDE,
          }),
        ]);
        const merged = new Map<string, (typeof topEngaged)[number]>();
        for (const p of [...topEngaged, ...recent]) {
          merged.set(p.id, p);
        }
        rawPosts = Array.from(merged.values());
      } else {
        rawPosts = await prisma.post.findMany({
          where: baseWhere,
          take: limit,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          orderBy: { createdAt: "desc" },
          include: POST_INCLUDE,
        });
      }

      const formatted = rawPosts.map((post) => {
        const hotScore = computeHotScore(
          post.likesCount,
          post.effectiveViews,
          post.createdAt,
          weights
        );
        const feedbackScore = computeFeedbackScore(
          post.likesCount,
          post.verifiedViews,
          weights
        );
        const isDeleted = post.status === "DELETED";

        return {
          id: post.id,
          content: isDeleted ? "" : post.content,
          images: isDeleted ? [] : (JSON.parse(post.imagesJson) as string[]),
          isFeedback: post.isFeedback,
          cycleId: post.cycleId,
          effectiveViews: post.effectiveViews,
          verifiedViews: post.verifiedViews,
          likesCount: post.likesCount,
          commentsCount: post.commentsCount,
          status: post.status,
          deletedReason: post.deletedReason,
          deletedLogId: post.deletedLogId,
          deletedByHandle: post.deletedByHandle,
          deletedAt: post.deletedAt,
          createdAt: post.createdAt,
          hotScore,
          feedbackScore,
          author: post.author,
          tags: post.tags.map((t) => t.tag.name),
          feedbackTicket: post.feedbackTicket,
          quotePost: post.quotePost
            ? {
                id: post.quotePost.id,
                content:
                  post.quotePost.status === "DELETED"
                    ? "（原帖已透明删除）"
                    : post.quotePost.content,
                status: post.quotePost.status,
                isFeedback: post.quotePost.isFeedback,
                createdAt: post.quotePost.createdAt,
                author: post.quotePost.author,
              }
            : null,
        };
      });

      if (feed === "hot") {
        formatted.sort((a, b) => b.hotScore - a.hotScore);
      } else if (feed === "feedback") {
        formatted.sort((a, b) => b.feedbackScore - a.feedbackScore);
      }

      const sliced = formatted.slice(0, limit);
      const nextCursor =
        feed === "latest" && sliced.length === limit
          ? sliced[sliced.length - 1].id
          : null;

      return {
        posts: sliced,
        nextCursor,
        weights,
      };
    });

    // 为当前登录用户单次索引查询点赞状态（不破坏公共缓存命中率）
    let likedIdSet = new Set<string>();
    if (currentUser && publicPayload.posts.length > 0) {
      const myLikes = await prisma.postLike.findMany({
        where: {
          userId: currentUser.id,
          postId: { in: publicPayload.posts.map((p) => p.id) },
        },
        select: { postId: true },
      });
      likedIdSet = new Set(myLikes.map((l) => l.postId));
    }

    return NextResponse.json({
      posts: publicPayload.posts.map((p) => ({
        ...p,
        likedByMe: likedIdSet.has(p.id),
      })),
      nextCursor: publicPayload.nextCursor,
      weights: publicPayload.weights,
    });
  } catch (error) {
    console.error("GET /api/posts error:", error);
    return NextResponse.json({ error: "加载帖子列表失败" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { error: "校外访客仅可浏览，请先完成本校学生身份验证登录" },
        { status: 401 }
      );
    }
    if (user.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "当前账号处于禁言或封禁状态，无法发帖" },
        { status: 403 }
      );
    }
    if (user.role === "ADMIN") {
      return NextResponse.json(
        { error: "站点管理员账号仅用于站务治理，请使用普通身份发帖" },
        { status: 403 }
      );
    }

    const rl = await checkRateLimit(`post:create:${user.id}`, 10, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `发帖过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = createPostSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "发帖参数无效" },
        { status: 400 }
      );
    }

    const activeCycle = parsed.data.isFeedback
      ? await getOrCreateActiveCycle()
      : null;

    const extractedTags = extractTagsFromContent(
      parsed.data.content,
      parsed.data.tags
    );

    const post = await prisma.$transaction(async (tx) => {
      const created = await tx.post.create({
        data: {
          authorId: user.id,
          content: parsed.data.content,
          imagesJson: JSON.stringify(parsed.data.images),
          quotePostId: parsed.data.quotePostId || null,
          isFeedback: parsed.data.isFeedback,
          cycleId: activeCycle?.id ?? null,
        },
      });

      for (const name of extractedTags) {
        const tag = await tx.tag.upsert({
          where: { name },
          update: {},
          create: { name },
        });
        await tx.postTag.create({
          data: { postId: created.id, tagId: tag.id },
        });
      }

      const mentions = Array.from(
        new Set(
          (parsed.data.content.match(/@([a-zA-Z0-9_]{3,20})/g) || []).map((m) =>
            m.slice(1).toLowerCase()
          )
        )
      ).slice(0, 10);
      if (mentions.length > 0) {
        const mentionedUsers = await tx.user.findMany({
          where: { handle: { in: mentions }, id: { not: user.id } },
          select: { id: true },
        });
        if (mentionedUsers.length > 0) {
          await tx.notification.createMany({
            data: mentionedUsers.map((mu) => ({
              userId: mu.id,
              type: "MENTION",
              title: `@${user.handle} 在帖子中提到了你`,
              body: parsed.data.content.slice(0, 80),
              link: `/posts/${created.id}`,
            })),
          });
        }
      }

      return created;
    });

    invalidateServerCache("posts:");
    return NextResponse.json({ id: post.id, ok: true }, { status: 201 });
  } catch (error) {
    console.error("POST /api/posts error:", error);
    return NextResponse.json({ error: "发布帖子失败" }, { status: 500 });
  }
}
