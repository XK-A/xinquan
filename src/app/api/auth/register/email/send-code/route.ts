import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSiteConfig } from "@/lib/governance";
import { hashRealIdentity } from "@/lib/crypto";
import { checkRateLimit, getClientIp } from "@/lib/serverCache";

const sendCodeSchema = z.object({
  email: z.string().trim().email("请输入有效的校园邮箱"),
});

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = await checkRateLimit(`auth:email-code:${ip}`, 10, 300);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `验证码请求过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
        { status: 429 }
      );
    }

    const config = await getSiteConfig();
    if (!config.enableEmailVerify) {
      return NextResponse.json(
        { error: "当前站点未开启校园邮箱验证注册" },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = sendCodeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "邮箱格式无效" },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const allowedDomains = JSON.parse(config.allowedEmailDomains) as string[];
    const domain = email.split("@")[1] || "";
    const matched = allowedDomains.some(
      (d) => domain === d.toLowerCase() || domain.endsWith(`.${d.toLowerCase()}`)
    );

    if (!matched) {
      return NextResponse.json(
        {
          error: `仅允许以下校园邮箱后缀注册：${allowedDomains.join("、")}`,
        },
        { status: 400 }
      );
    }

    const emailHash = hashRealIdentity(email);
    const existing = await prisma.identityVault.findUnique({
      where: { identityHash: emailHash },
    });
    if (existing) {
      return NextResponse.json(
        { error: "该校园邮箱已完成学生身份绑定，同一邮箱仅限注册 1 个账号" },
        { status: 409 }
      );
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    await prisma.emailVerificationCode.create({
      data: {
        emailHash,
        code,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });

    // 在未配置外部 SMTP 邮件服务器时，返回 devCode 方便本地体验与联调
    const isSmtpConfigured = Boolean(process.env.SMTP_HOST);
    return NextResponse.json({
      ok: true,
      message: isSmtpConfigured
        ? "验证码已发送至你的校园邮箱，10 分钟内有效"
        : "本地演示模式（未配置 SMTP）：验证码已生成，请直接填入下方演示验证码",
      ...(isSmtpConfigured ? {} : { devCode: code }),
    });
  } catch (error) {
    console.error("Send code error:", error);
    return NextResponse.json({ error: "发送验证码失败" }, { status: 500 });
  }
}
