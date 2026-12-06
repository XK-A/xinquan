import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSiteConfig } from "@/lib/governance";
import { encryptRealIdentity, hashRealIdentity } from "@/lib/crypto";

const cardRegisterSchema = z.object({
  studentId: z.string().trim().min(4, "请输入学号/证件编号").max(40),
  handle: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_]{3,20}$/, "用户名需为 3-20 位字母、数字或下划线"),
  displayName: z.string().trim().min(2).max(20),
  password: z.string().min(6),
  note: z.string().trim().max(200).optional().default(""),
  cardImageData: z.string().max(3_000_000).optional(),
});

export async function POST(request: Request) {
  try {
    const config = await getSiteConfig();
    if (!config.enableCardVerify) {
      return NextResponse.json(
        { error: "当前站点未开启学生证人工审核注册" },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = cardRegisterSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "参数无效" },
        { status: 400 }
      );
    }

    const handle = parsed.data.handle.toLowerCase();
    const identityHash = hashRealIdentity(`CARD:${parsed.data.studentId}`);

    const [dupHandle, dupVault] = await Promise.all([
      prisma.user.findUnique({ where: { handle } }),
      prisma.identityVault.findUnique({ where: { identityHash } }),
    ]);

    if (dupHandle) {
      return NextResponse.json({ error: "该用户名已被占用" }, { status: 409 });
    }
    if (dupVault) {
      return NextResponse.json(
        { error: "该学号已通过学生身份认证" },
        { status: 409 }
      );
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const app = await prisma.studentCardApplication.create({
      data: {
        handle,
        displayName: parsed.data.displayName,
        passwordHash,
        studentIdCipher: encryptRealIdentity(
          `STUDENT_CARD:${parsed.data.studentId}`
        ),
        identityHash,
        note: parsed.data.note,
        cardImageData: parsed.data.cardImageData || null,
      },
    });

    return NextResponse.json(
      {
        ok: true,
        applicationId: app.id,
        message:
          "学生证审核申请已提交！管理员审核通过后将自动永久删除证件原图，并激活你的用户名账号。",
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Card register error:", error);
    return NextResponse.json({ error: "提交审核失败" }, { status: 500 });
  }
}
