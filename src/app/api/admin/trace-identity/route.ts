import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { decryptRealIdentity } from "@/lib/crypto";
import { appendTransparencyLog } from "@/lib/transparency";

const traceSchema = z.object({
  targetHandle: z.string().trim().min(1, "请输入目标用户名"),
  category: z.enum([
    "违法违规线索",
    "暴力与人身安全威胁",
    "严重恶意造谣诽谤",
    "司法与监管协查",
  ]),
  reason: z
    .string()
    .trim()
    .min(20, "底线合规实名溯源必须填写不少于 20 字的具体事由与依据，且将自动全校公开公示")
    .max(600),
});

/**
 * 底层合规实名溯源接口（严格受公开审计日志制约）：
 * - 仅解密返回给本次请求的管理员视图，严禁在公开日志中泄露真实学号/邮箱
 * - 原子性向公开《站务透明度日志》写入 TRACE_IDENTITY 记录，并向当事人发送站内告知通知
 */
export async function POST(request: Request) {
  try {
    const admin = await getCurrentUser();
    if (!admin || admin.role !== "ADMIN") {
      return NextResponse.json(
        { error: "仅站点最高管理员可执行底线合规实名溯源" },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = traceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "溯源申请参数无效" },
        { status: 400 }
      );
    }

    const handle = parsed.data.targetHandle.replace(/^@/, "").toLowerCase();
    const target = await prisma.user.findUnique({
      where: { handle },
      include: { identityVault: true },
    });

    if (!target || !target.identityVault) {
      return NextResponse.json(
        { error: "未找到该学生账号或其底层身份库记录" },
        { status: 404 }
      );
    }

    const decryptedIdentity = decryptRealIdentity(
      target.identityVault.encryptedRealIdentity
    );

    const log = await prisma.$transaction(async (tx) => {
      const entry = await appendTransparencyLog(tx, {
        actorId: admin.id,
        actorHandle: admin.handle,
        action: "TRACE_IDENTITY",
        targetType: "USER",
        targetId: target.id,
        reason: `【${parsed.data.category}】${parsed.data.reason}`,
        // 绝不把解密后的真实学号/邮箱写入公开日志，仅公开“发生了一次实名溯源”
        metadata: {
          targetHandle: target.handle,
          category: parsed.data.category,
          verifyMethod: target.identityVault!.verifyMethod,
        },
      });

      await tx.notification.create({
        data: {
          userId: target.id,
          type: "IDENTITY_TRACE",
          title: `【合规透明告知】管理员 @${admin.handle} 对你的账号执行了 1 次底层实名溯源`,
          body: `合规类别：${parsed.data.category}；事由：${parsed.data.reason}（已记入公开日志 #${entry.seq}）`,
          link: `/transparency`,
        },
      });

      return entry;
    });

    return NextResponse.json({
      ok: true,
      logSeq: log.seq,
      traceResult: {
        targetHandle: target.handle,
        verifyMethod: target.identityVault.verifyMethod,
        verifiedAt: target.identityVault.verifiedAt,
        decryptedRealIdentity: decryptedIdentity,
        notice: `本次实名溯源已原子性公开记录至《站务透明度日志》第 #${log.seq} 条，并已通知当事人。`,
      },
    });
  } catch (error) {
    console.error("POST /api/admin/trace-identity error:", error);
    return NextResponse.json({ error: "实名溯源失败" }, { status: 500 });
  }
}
