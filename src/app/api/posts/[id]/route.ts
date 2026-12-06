import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getSiteConfig, syncOverdueTicketsThrottled } from "@/lib/governance";
import { computeFeedbackScore, computeHotScore } from "@/lib/ranking";

const AUTHOR_SELECT = {
  id: true,
  handle: true,
  displayName: true,
  avatarColor: true,
  role: true,
  allowWechatExchange: true,
} as const;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    syncOverdueTicketsThrottled();
    const { id } = await context.params;
    const [currentUser, config] = await Promise.all([
      getCurrentUser(),
      getSiteConfig(),
    ]);

    const post = await prisma.post.findUnique({
      where: { id },
      include: {
        author: { select: AUTHOR_SELECT },
        tags: { include: { tag: true } },
        quotePost: {
          include: { author: { select: AUTHOR_SELECT } },
        },
        feedbackTicket: {
          include: {
            cycle: true,
            responses: {
              orderBy: { createdAt: "asc" },
              include: { author: { select: AUTHOR_SELECT } },
            },
          },
        },
        comments: {
          where: { parentId: null },
          orderBy: { createdAt: "asc" },
          take: 100,
          include: {
            author: { select: AUTHOR_SELECT },
            replies: {
              orderBy: { createdAt: "asc" },
              take: 50,
              include: { author: { select: AUTHOR_SELECT } },
            },
          },
        },
        ...(currentUser
          ? {
              likes: {
                where: { userId: currentUser.id },
                select: { userId: true },
              },
            }
          : {}),
      },
    });

    if (!post) {
      return NextResponse.json({ error: "帖子不存在" }, { status: 404 });
    }

    // 聚合查询满意度（避免全量加载 satisfaction 表）
    let satisfiedCount = 0;
    let unsatisfiedCount = 0;
    let mySatisfaction: string | null = null;
    if (post.feedbackTicket) {
      const [grouped, mine] = await Promise.all([
        prisma.satisfactionVote.groupBy({
          by: ["choice"],
          where: { ticketId: post.feedbackTicket.id },
          _count: { _all: true },
        }),
        currentUser
          ? prisma.satisfactionVote.findUnique({
              where: {
                ticketId_userId: {
                  ticketId: post.feedbackTicket.id,
                  userId: currentUser.id,
                },
              },
              select: { choice: true },
            })
          : Promise.resolve(null),
      ]);
      for (const row of grouped) {
        if (row.choice === "SATISFIED") satisfiedCount = row._count._all;
        if (row.choice === "UNSATISFIED") unsatisfiedCount = row._count._all;
      }
      mySatisfaction = mine?.choice ?? null;
    }

    const weights = {
      likeWeight: config.likeWeight,
      viewWeight: config.viewWeight,
      gravity: config.gravity,
    };

    const isDeleted = post.status === "DELETED";

    return NextResponse.json({
      post: {
        id: post.id,
        content: isDeleted ? "" : post.content,
        images: isDeleted ? [] : (JSON.parse(post.imagesJson) as string[]),
        isFeedback: post.isFeedback,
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
        hotScore: computeHotScore(
          post.likesCount,
          post.effectiveViews,
          post.createdAt,
          weights
        ),
        feedbackScore: computeFeedbackScore(
          post.likesCount,
          post.verifiedViews,
          weights
        ),
        likedByMe:
          "likes" in post && Array.isArray(post.likes)
            ? post.likes.length > 0
            : false,
        author: post.author,
        tags: post.tags.map((t) => t.tag.name),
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
        feedbackTicket: post.feedbackTicket
          ? {
              id: post.feedbackTicket.id,
              rank: post.feedbackTicket.rank,
              snapshotScore: post.feedbackTicket.snapshotScore,
              status: post.feedbackTicket.status,
              deadlineAt: post.feedbackTicket.deadlineAt,
              wasOverdue: post.feedbackTicket.wasOverdue,
              cycle: post.feedbackTicket.cycle,
              responses: post.feedbackTicket.responses,
              satisfiedCount,
              unsatisfiedCount,
              mySatisfaction,
            }
          : null,
        comments: post.comments,
      },
    });
  } catch (error) {
    console.error("GET /api/posts/[id] error:", error);
    return NextResponse.json({ error: "加载帖子详情失败" }, { status: 500 });
  }
}
