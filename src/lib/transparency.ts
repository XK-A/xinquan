import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { getOrSetServerCache, invalidateServerCache } from "./serverCache";

export const GENESIS_HASH =
  "0000000000000000000000000000000000000000000000000000000000000000";

const TRANSPARENCY_ADVISORY_LOCK_KEY = 78234109;

// 单进程异步互斥队列（保障单实例 / SQLite 并发写日志绝对串行）
const globalForLock = globalThis as unknown as {
  transparencyChainTail?: Promise<unknown>;
};

async function withChainLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = globalForLock.transparencyChainTail ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  globalForLock.transparencyChainTail = prev.then(() => gate);
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

export function computeLogEntryHash(params: {
  prevHash: string;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string;
  metadataJson: string;
  createdAtIso: string;
}): string {
  const raw = [
    params.prevHash,
    params.actorId,
    params.action,
    params.targetType,
    params.targetId,
    params.reason,
    params.metadataJson,
    params.createdAtIso,
  ].join("|");
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}

type TxClient = Prisma.TransactionClient | typeof prisma;

/**
 * 并发安全的只追加透明审计日志（SHA-256 哈希链）：
 * - 单实例/SQLite：进程内异步互斥队列严格串行
 * - 多实例/PostgreSQL：自动加事务级咨询锁 pg_advisory_xact_lock，杜绝高并发下双管理员同时写日志导致哈希链分叉
 */
export async function appendTransparencyLog(
  tx: TxClient,
  input: {
    actorId: string;
    actorHandle: string;
    action: string;
    targetType: string;
    targetId: string;
    reason: string;
    metadata?: Record<string, unknown>;
    createdAt?: Date;
  }
) {
  const reason = input.reason.trim();
  if (!reason) {
    throw new Error("公开透明审计日志必须填写明确理由");
  }

  return withChainLock(async () => {
    // 生产 PostgreSQL 下加事务级咨询锁，跨容器实例强一致串行
    const dbUrl = process.env.DATABASE_URL || "";
    if (dbUrl.startsWith("postgres")) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRANSPARENCY_ADVISORY_LOCK_KEY})`;
    }

    const lastLog = await tx.transparencyLog.findFirst({
      orderBy: { seq: "desc" },
      select: { entryHash: true },
    });

    const prevHash = lastLog?.entryHash ?? GENESIS_HASH;
    const createdAt = input.createdAt ?? new Date();
    const metadataJson = JSON.stringify(input.metadata ?? {});
    const entryHash = computeLogEntryHash({
      prevHash,
      actorId: input.actorId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      reason,
      metadataJson,
      createdAtIso: createdAt.toISOString(),
    });

    const created = await tx.transparencyLog.create({
      data: {
        actorId: input.actorId,
        actorHandle: input.actorHandle,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        reason,
        metadataJson,
        prevHash,
        entryHash,
        createdAt,
      },
    });

    invalidateServerCache("transparency:");
    return created;
  });
}

/**
 * 校验全站透明审计日志哈希链完整性（15 秒单飞缓存，防止高并发反复全表重算 SHA-256）
 */
export async function verifyTransparencyChain() {
  return getOrSetServerCache("transparency:verify", 15_000, async () => {
    const logs = await prisma.transparencyLog.findMany({
      orderBy: { seq: "asc" },
    });

    let expectedPrevHash = GENESIS_HASH;
    const brokenEntries: Array<{ seq: number; detail: string }> = [];

    for (const log of logs) {
      if (log.prevHash !== expectedPrevHash) {
        brokenEntries.push({
          seq: log.seq,
          detail: `prev_hash 断链（期望 ${expectedPrevHash.slice(0, 12)}...，实际 ${log.prevHash.slice(0, 12)}...）`,
        });
      }
      const recomputed = computeLogEntryHash({
        prevHash: log.prevHash,
        actorId: log.actorId,
        action: log.action,
        targetType: log.targetType,
        targetId: log.targetId,
        reason: log.reason,
        metadataJson: log.metadataJson,
        createdAtIso: log.createdAt.toISOString(),
      });
      if (recomputed !== log.entryHash) {
        brokenEntries.push({
          seq: log.seq,
          detail: `entry_hash 内容被篡改（重算 ${recomputed.slice(0, 12)}... ≠ 记录 ${log.entryHash.slice(0, 12)}...）`,
        });
      }
      expectedPrevHash = log.entryHash;
    }

    return {
      valid: brokenEntries.length === 0,
      totalLogs: logs.length,
      latestHash:
        logs.length > 0 ? logs[logs.length - 1].entryHash : GENESIS_HASH,
      brokenEntries,
      checkedAt: new Date().toISOString(),
    };
  });
}
