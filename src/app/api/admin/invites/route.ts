import { NextResponse } from "next/server";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

const createInvitesSchema = z.object({
  count: z.number().int().min(1).max(20).default(5),
  batchNote: z.string().trim().max(80).default("常规学生自治批次"),
});

export async function GET() {
  const admin = await getCurrentUser();
  if (!admin || admin.role !== "ADMIN") {
    return NextResponse.json({ error: "仅管理员可查看邀请码" }, { status: 403 });
  }

  const invites = await prisma.inviteCode.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return NextResponse.json({ invites });
}

export async function POST(request: Request) {
  try {
    const admin = await getCurrentUser();
    if (!admin || admin.role !== "ADMIN") {
      return NextResponse.json({ error: "仅管理员可生成邀请码" }, { status: 403 });
    }

    const body = await request.json();
    const parsed = createInvitesSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "参数无效" }, { status: 400 });
    }

    const codes = Array.from({ length: parsed.data.count }, () => ({
      code: `AGORA-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
      batchNote: parsed.data.batchNote,
      createdById: admin.id,
    }));

    await prisma.inviteCode.createMany({ data: codes });
    return NextResponse.json({ ok: true, codes: codes.map((c) => c.code) }, { status: 201 });
  } catch (error) {
    console.error("POST /api/admin/invites error:", error);
    return NextResponse.json({ error: "生成邀请码失败" }, { status: 500 });
  }
}
