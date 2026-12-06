import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { appendTransparencyLog } from "@/lib/transparency";
import { invalidateGovernanceCache } from "@/lib/governance";
import { invalidateServerCache } from "@/lib/serverCache";

const configSchema = z.object({
  siteName: z.string().trim().min(2).max(60).optional(),
  campusName: z.string().trim().min(2).max(40).optional(),
  allowedEmailDomains: z.array(z.string().trim().min(2)).optional(),
  enableEmailVerify: z.boolean().optional(),
  enableCardVerify: z.boolean().optional(),
  enableInviteVerify: z.boolean().optional(),
  likeWeight: z.number().min(1).max(100).optional(),
  viewWeight: z.number().min(0.1).max(20).optional(),
  gravity: z.number().min(0.5).max(4).optional(),
  feedbackTopN: z.number().int().min(1).max(50).optional(),
  responseSlaDays: z.number().int().min(1).max(30).optional(),
  reason: z
    .string()
    .trim()
    .min(6, "修改站点治理或榜单参数必须填写至少 6 字公开说明")
    .max(300),
});

export async function PATCH(request: Request) {
  try {
    const admin = await getCurrentUser();
    if (!admin || admin.role !== "ADMIN") {
      return NextResponse.json({ error: "仅站点管理员可修改治理配置" }, { status: 403 });
    }

    const body = await request.json();
    const parsed = configSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "配置参数无效" },
        { status: 400 }
      );
    }

    const { reason, allowedEmailDomains, ...rest } = parsed.data;
    const data: Record<string, unknown> = { ...rest };
    if (allowedEmailDomains) {
      data.allowedEmailDomains = JSON.stringify(allowedEmailDomains);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const cfg = await tx.siteConfig.update({
        where: { id: "default" },
        data,
      });

      await appendTransparencyLog(tx, {
        actorId: admin.id,
        actorHandle: admin.handle,
        action: "UPDATE_GOVERNANCE_CONFIG",
        targetType: "CONFIG",
        targetId: "default",
        reason,
        metadata: {
          likeWeight: cfg.likeWeight,
          viewWeight: cfg.viewWeight,
          gravity: cfg.gravity,
          feedbackTopN: cfg.feedbackTopN,
          responseSlaDays: cfg.responseSlaDays,
          verifySwitches: {
            email: cfg.enableEmailVerify,
            card: cfg.enableCardVerify,
            invite: cfg.enableInviteVerify,
          },
        },
      });

      return cfg;
    });

    invalidateGovernanceCache();
    invalidateServerCache("posts:");
    invalidateServerCache("tickets:");
    return NextResponse.json({ ok: true, config: updated });
  } catch (error) {
    console.error("PATCH /api/admin/config error:", error);
    return NextResponse.json({ error: "更新治理配置失败" }, { status: 500 });
  }
}
