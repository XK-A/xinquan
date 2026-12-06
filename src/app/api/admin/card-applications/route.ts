import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

const reviewSchema = z.object({
  applicationId: z.string().min(1),
  decision: z.enum(["APPROVED", "REJECTED"]),
  reviewNote: z.string().trim().max(200).optional().default(""),
});

export async function GET() {
  const admin = await getCurrentUser();
  if (!admin || admin.role !== "ADMIN") {
    return NextResponse.json({ error: "仅管理员可审核学生证申请" }, { status: 403 });
  }

  const applications = await prisma.studentCardApplication.findMany({
    orderBy: { createdAt: "desc" },
    take: 40,
    select: {
      id: true,
      handle: true,
      displayName: true,
      note: true,
      cardImageData: true,
      status: true,
      reviewNote: true,
      createdAt: true,
      reviewedAt: true,
    },
  });

  return NextResponse.json({ applications });
}

/**
 * 审核学生证申请：通过时创建账号与 IdentityVault，并强制清空 cardImageData（过审即删原图）
 */
export async function POST(request: Request) {
  try {
    const admin = await getCurrentUser();
    if (!admin || admin.role !== "ADMIN") {
      return NextResponse.json({ error: "仅管理员可执行审核" }, { status: 403 });
    }

    const body = await request.json();
    const parsed = reviewSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "审核参数无效" }, { status: 400 });
    }

    const app = await prisma.studentCardApplication.findUnique({
      where: { id: parsed.data.applicationId },
    });
    if (!app || app.status !== "PENDING") {
      return NextResponse.json({ error: "申请不存在或已审核" }, { status: 404 });
    }

    await prisma.$transaction(async (tx) => {
      if (parsed.data.decision === "APPROVED") {
        await tx.user.create({
          data: {
            handle: app.handle,
            displayName: app.displayName,
            avatarColor: "#0f766e",
            role: "STUDENT",
            passwordHash: app.passwordHash,
            identityVault: {
              create: {
                verifyMethod: "STUDENT_CARD",
                identityHash: app.identityHash,
                encryptedRealIdentity: app.studentIdCipher,
              },
            },
          },
        });
      }

      // 无论通过或拒绝，审核后立即永久抹除证件原图
      await tx.studentCardApplication.update({
        where: { id: app.id },
        data: {
          status: parsed.data.decision,
          cardImageData: null,
          reviewedById: admin.id,
          reviewNote: parsed.data.reviewNote,
          reviewedAt: new Date(),
        },
      });
    });

    return NextResponse.json({
      ok: true,
      message:
        parsed.data.decision === "APPROVED"
          ? "已通过审核创建学生账号，并已永久删除证件原图"
          : "已驳回申请并清理证件原图",
    });
  } catch (error) {
    console.error("POST /api/admin/card-applications error:", error);
    return NextResponse.json({ error: "审核失败" }, { status: 500 });
  }
}
