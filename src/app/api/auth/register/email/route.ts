import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSiteConfig } from "@/lib/governance";
import { encryptRealIdentity, hashRealIdentity } from "@/lib/crypto";
import { setSessionCookie } from "@/lib/auth";

const registerEmailSchema = z.object({
  email: z.string().trim().email(),
  code: z.string().trim().length(6, "请输入 6 位验证码"),
  handle: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_]{3,20}$/, "用户名需为 3-20 位字母、数字或下划线"),
  displayName: z.string().trim().min(2, "昵称至少 2 字").max(20, "昵称最多 20 字"),
  password: z.string().min(6, "密码至少 6 位"),
});

const AVATAR_COLORS = [
  "#1d4ed8",
  "#0f766e",
  "#b45309",
  "#7c3aed",
  "#be123c",
  "#0369a1",
];

export async function POST(request: Request) {
  try {
    const config = await getSiteConfig();
    if (!config.enableEmailVerify) {
      return NextResponse.json(
        { error: "当前站点未开启校园邮箱验证" },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = registerEmailSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "参数无效" },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const handle = parsed.data.handle.toLowerCase();
    const emailHash = hashRealIdentity(email);

    const codeRecord = await prisma.emailVerificationCode.findFirst({
      where: {
        emailHash,
        code: parsed.data.code,
        consumed: false,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
    });

    if (!codeRecord) {
      return NextResponse.json(
        { error: "验证码错误或已过期" },
        { status: 400 }
      );
    }

    const [dupHandle, dupIdentity] = await Promise.all([
      prisma.user.findUnique({ where: { handle } }),
      prisma.identityVault.findUnique({ where: { identityHash: emailHash } }),
    ]);

    if (dupHandle) {
      return NextResponse.json({ error: "该用户名已被占用" }, { status: 409 });
    }
    if (dupIdentity) {
      return NextResponse.json({ error: "该校园邮箱已注册过账号" }, { status: 409 });
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const avatarColor =
      AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

    const user = await prisma.$transaction(async (tx) => {
      await tx.emailVerificationCode.update({
        where: { id: codeRecord.id },
        data: { consumed: true },
      });

      return tx.user.create({
        data: {
          handle,
          displayName: parsed.data.displayName,
          avatarColor,
          role: "STUDENT",
          passwordHash,
          identityVault: {
            create: {
              verifyMethod: "EMAIL",
              identityHash: emailHash,
              encryptedRealIdentity: encryptRealIdentity(`EMAIL:${email}`),
            },
          },
        },
      });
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
    console.error("Register email error:", error);
    return NextResponse.json({ error: "注册失败" }, { status: 500 });
  }
}
