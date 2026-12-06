import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { encryptWechatId } from "@/lib/crypto";

const settingsSchema = z.object({
  displayName: z.string().trim().min(2).max(20).optional(),
  bio: z.string().trim().max(160).optional(),
  wechatId: z.string().trim().max(64).optional(),
  allowWechatExchange: z.boolean().optional(),
});

export async function PATCH(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }

    const body = await request.json();
    const parsed = settingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "参数无效" },
        { status: 400 }
      );
    }

    const updateData: Record<string, unknown> = {};
    if (parsed.data.displayName !== undefined) {
      updateData.displayName = parsed.data.displayName;
    }
    if (parsed.data.bio !== undefined) {
      updateData.bio = parsed.data.bio;
    }
    if (parsed.data.allowWechatExchange !== undefined) {
      updateData.allowWechatExchange = parsed.data.allowWechatExchange;
    }
    if (parsed.data.wechatId !== undefined) {
      updateData.wechatEncrypted = parsed.data.wechatId
        ? encryptWechatId(parsed.data.wechatId)
        : null;
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: updateData,
      select: {
        id: true,
        handle: true,
        displayName: true,
        bio: true,
        allowWechatExchange: true,
        wechatEncrypted: true,
      },
    });

    return NextResponse.json({
      ok: true,
      user: {
        ...updated,
        wechatEncrypted: undefined,
        hasWechatConfigured: Boolean(updated.wechatEncrypted),
      },
    });
  } catch (error) {
    console.error("PATCH /api/users/me/settings error:", error);
    return NextResponse.json({ error: "保存设置失败" }, { status: 500 });
  }
}
