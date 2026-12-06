import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { setSessionCookie } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/serverCache";

const loginSchema = z.object({
  handle: z.string().trim().min(1),
  password: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    // 限流保护：防止暴力破解与高并发 bcrypt 打满 CPU
    const ip = getClientIp(request);
    const rl = await checkRateLimit(`auth:login:${ip}`, 15, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `登录尝试过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "请输入有效的用户名和密码" },
        { status: 400 }
      );
    }

    const cleanHandle = parsed.data.handle.replace(/^@/, "").toLowerCase();
    const user = await prisma.user.findUnique({
      where: { handle: cleanHandle },
    });

    if (!user) {
      return NextResponse.json({ error: "账号或密码错误" }, { status: 401 });
    }

    if (user.status === "BANNED") {
      return NextResponse.json(
        { error: "该账号已被封禁，原因可在《站务透明度日志》中公开查阅" },
        { status: 403 }
      );
    }

    const ok = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!ok) {
      return NextResponse.json({ error: "账号或密码错误" }, { status: 401 });
    }

    await setSessionCookie(user.id);
    return NextResponse.json({
      user: {
        id: user.id,
        handle: user.handle,
        displayName: user.displayName,
        role: user.role,
        avatarColor: user.avatarColor,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json({ error: "登录失败，请稍后重试" }, { status: 500 });
  }
}
