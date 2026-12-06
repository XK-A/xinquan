import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOrSetServerCache } from "@/lib/serverCache";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const action = searchParams.get("action") || "";
    const cacheKey = `transparency:logs:${action || "all"}`;

    const logs = await getOrSetServerCache(cacheKey, 5_000, async () => {
      const rows = await prisma.transparencyLog.findMany({
        where: action ? { action } : undefined,
        orderBy: { seq: "desc" },
        take: 100,
      });

      return rows.map((l) => ({
        seq: l.seq,
        actorHandle: l.actorHandle,
        action: l.action,
        targetType: l.targetType,
        targetId: l.targetId,
        reason: l.reason,
        metadata: JSON.parse(l.metadataJson || "{}"),
        prevHash: l.prevHash,
        entryHash: l.entryHash,
        createdAt: l.createdAt,
      }));
    });

    return NextResponse.json({ logs });
  } catch (error) {
    console.error("GET /api/transparency-logs error:", error);
    return NextResponse.json({ error: "加载透明审计日志失败" }, { status: 500 });
  }
}
