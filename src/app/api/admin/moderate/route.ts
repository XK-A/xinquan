import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { appendTransparencyLog } from "@/lib/transparency";
import { invalidateServerCache } from "@/lib/serverCache";

const moderateSchema = z.object({
  action: z.enum(["DELETE_POST", "DELETE_COMMENT", "BAN_USER", "UNBAN_USER"]),
  targetId: z.string().min(1),
  reason: z
    .string()
    .trim()
    .min(6, "所有管理处置均须填写至少 6 字的明确理由，并公开写入站务透明度日志")
    .max(500),
});

export async function POST(request: Request) {
  try {
    const admin = await getCurrentUser();
    if (!admin || admin.role !== "ADMIN") {
      return NextResponse.json(
        { error: "仅站点管理员可执行内容处置（校方官方账号无删帖/封号权限）" },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = moderateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "处置参数无效" },
        { status: 400 }
      );
    }

    const { action, targetId, reason } = parsed.data;

    const result = await prisma.$transaction(async (tx) => {
      if (action === "DELETE_POST") {
        const post = await tx.post.findUnique({
          where: { id: targetId },
          include: { author: { select: { id: true, handle: true } } },
        });
        if (!post) throw new Error("NOT_FOUND:帖子不存在");

        const log = await appendTransparencyLog(tx, {
          actorId: admin.id,
          actorHandle: admin.handle,
          action: "DELETE_POST",
          targetType: "POST",
          targetId: post.id,
          reason,
          metadata: { authorHandle: post.author.handle },
        });

        await tx.post.update({
          where: { id: post.id },
          data: {
            status: "DELETED",
            deletedReason: reason,
            deletedLogId: log.seq,
            deletedByHandle: admin.handle,
            deletedAt: new Date(),
          },
        });

        await tx.notification.create({
          data: {
            userId: post.author.id,
            type: "SYSTEM",
            title: `你的帖子已被管理员 @${admin.handle} 透明删除`,
            body: `理由：${reason}（审计日志 #${log.seq}）`,
            link: `/transparency`,
          },
        });

        return { logSeq: log.seq };
      }

      if (action === "DELETE_COMMENT") {
        const comment = await tx.comment.findUnique({
          where: { id: targetId },
          include: { author: { select: { id: true, handle: true } } },
        });
        if (!comment) throw new Error("NOT_FOUND:评论不存在");

        const log = await appendTransparencyLog(tx, {
          actorId: admin.id,
          actorHandle: admin.handle,
          action: "DELETE_COMMENT",
          targetType: "COMMENT",
          targetId: comment.id,
          reason,
          metadata: { postId: comment.postId, authorHandle: comment.author.handle },
        });

        await tx.comment.update({
          where: { id: comment.id },
          data: {
            status: "DELETED",
            deletedReason: reason,
            deletedLogId: log.seq,
          },
        });

        return { logSeq: log.seq };
      }

      const targetUser = await tx.user.findFirst({
        where: {
          OR: [
            { id: targetId },
            { handle: targetId.replace(/^@/, "").toLowerCase() },
          ],
        },
      });
      if (!targetUser) throw new Error("NOT_FOUND:目标用户不存在");
      if (targetUser.role === "ADMIN") {
        throw new Error("FORBIDDEN:不能直接封禁站点管理员");
      }

      const newStatus = action === "BAN_USER" ? "BANNED" : "ACTIVE";
      const log = await appendTransparencyLog(tx, {
        actorId: admin.id,
        actorHandle: admin.handle,
        action,
        targetType: "USER",
        targetId: targetUser.id,
        reason,
        metadata: { targetHandle: targetUser.handle, newStatus },
      });

      await tx.user.update({
        where: { id: targetUser.id },
        data: { status: newStatus },
      });

      return { logSeq: log.seq };
    });

    invalidateServerCache("posts:");
    invalidateServerCache("tickets:");
    return NextResponse.json({
      ok: true,
      logSeq: result.logSeq,
      message: `处置已生效，并原子性写入公开透明审计日志 #${result.logSeq}`,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (msg.startsWith("NOT_FOUND:")) {
      invalidateServerCache("posts:");
    invalidateServerCache("tickets:");
    return NextResponse.json({ error: msg.slice(10) }, { status: 404 });
    }
    if (msg.startsWith("FORBIDDEN:")) {
      invalidateServerCache("posts:");
    invalidateServerCache("tickets:");
    return NextResponse.json({ error: msg.slice(10) }, { status: 403 });
    }
    console.error("POST /api/admin/moderate error:", error);
    invalidateServerCache("posts:");
    invalidateServerCache("tickets:");
    return NextResponse.json({ error: "管理处置失败" }, { status: 500 });
  }
}
