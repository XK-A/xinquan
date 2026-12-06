import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSiteConfig } from "@/lib/governance";
import { encryptRealIdentity, hashRealIdentity } from "@/lib/crypto";
import { setSessionCookie } from "@/lib/auth";

const registerInviteSchema = z.object({
  inviteCode: z.string().trim().min(4, "请输入有效邀请码"),
  handle: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_]{3,20}$/, "用户名需为 3-20 位字母、数字或下划线"),
  displayName: z.string().trim().min(2, "昵称至少 2 字").max(20, "昵称最多 20 字"),
  password: z.string().min(6, "密码至少 6 位"),
});

export async function POST(request: Request) {
  try {
    const config = await getSiteConfig();
    if (!config.enableInviteVerify) {
      return NextResponse.json(
        { error: "当前站点未开启邀请码注册" },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = registerInviteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "参数无效" },
        { status: 400 }
      );
    }

    const codeText = parsed.data.inviteCode.toUpperCase();
    const handle = parsed.data.handle.toLowerCase();

    const invite = await prisma.inviteCode.findUnique({
      where: { code: codeText },
    });

    if (!invite || invite.usedById) {
      return NextResponse.json(
        { error: "邀请码无效或已被使用" },
        { status: 400 }
      );
    }

    const dupHandle = await prisma.user.findUnique({ where: { handle } });
    if (dupHandle) {
      return NextResponse.json({ error: "该用户名已被占用" }, { status: 409 });
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const identityKey = `INVITE:${codeText}`;

    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          handle,
          displayName: parsed.data.displayName,
          avatarColor: "#0f766e",
          role: "STUDENT",
          passwordHash,
          identityVault: {
            create: {
              verifyMethod: "INVITE_CODE",
              identityHash: hashRealIdentity(identityKey),
              encryptedRealIdentity: encryptRealIdentity(
                `${identityKey} | 批次:${invite.batchNote || "默认"}`
              ),
            },
          },
        },
      });

      await tx.inviteCode.update({
        where: { id: invite.id },
        data: { usedById: created.id, usedAt: new Date() },
      });

      return created;
    });

    await setSessionCookie(user.id);
    return NextResponse.json(
      {
        user: {
          id: user.id,
          handle: user.handle,
          displayName: user.displayName,
          role: user.role,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Register invite error:", error);
    return NextResponse.json({ error: "邀请码注册失败" }, { status: 500 });
  }
}
