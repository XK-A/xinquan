"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  Fingerprint,
  KeyRound,
  UserX,
  FileCheck2,
  Ticket,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { fetchWithCache, invalidateCache } from "@/lib/clientCache";

interface LogEntry {
  seq: number;
  actorHandle: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string;
  metadata: Record<string, unknown>;
  prevHash: string;
  entryHash: string;
  createdAt: string;
}

const ACTION_LABELS: Record<string, { label: string; style: string }> = {
  DELETE_POST: {
    label: "透明删帖",
    style: "bg-[#fae8e5] text-[#9c2a1d] ring-1 ring-[#e8c3bd]",
  },
  DELETE_COMMENT: {
    label: "删除评论",
    style: "bg-[#fae8e5] text-[#9c2a1d] ring-1 ring-[#e8c3bd]",
  },
  BAN_USER: {
    label: "封禁账号",
    style: "bg-[#fae8e5] text-[#9c2a1d] ring-1 ring-[#e8c3bd]",
  },
  UNBAN_USER: {
    label: "解封账号",
    style: "bg-[#e6f2ea] text-[#245c3e] ring-1 ring-[#b8dcc4]",
  },
  TRACE_IDENTITY: {
    label: "底线合规实名溯源",
    style: "bg-[#f8e7cf] text-[#8d4712] ring-1 ring-[#e4c196]",
  },
  UPDATE_GOVERNANCE_CONFIG: {
    label: "调整治理参数",
    style: "bg-[#efe5d5] text-[#5e412a] ring-1 ring-[#d8c4a8]",
  },
  SETTLE_FEEDBACK_CYCLE: {
    label: "反映榜周结快照",
    style: "bg-[#efe5d5] text-[#5e412a] ring-1 ring-[#d8c4a8]",
  },
};

export default function TransparencyPage() {
  const { user } = useApp();
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);

  const [verifying, setVerifying] = useState(false);
  const [verifyReport, setVerifyReport] = useState<{
    valid: boolean;
    totalLogs: number;
    latestHash: string;
    brokenEntries: Array<{ seq: number; detail: string }>;
    checkedAt: string;
  } | null>(null);

  const [traceHandle, setTraceHandle] = useState("");
  const [traceCategory, setTraceCategory] = useState("违法违规线索");
  const [traceReason, setTraceReason] = useState("");
  const [traceResult, setTraceResult] = useState<{
    targetHandle: string;
    verifyMethod: string;
    decryptedRealIdentity: string;
    notice: string;
  } | null>(null);

  const [banHandle, setBanHandle] = useState("");
  const [banAction, setBanAction] = useState<"BAN_USER" | "UNBAN_USER">(
    "BAN_USER"
  );
  const [banReason, setBanReason] = useState("");

  const [invites, setInvites] = useState<
    Array<{ id: string; code: string; batchNote: string; usedById: string | null }>
  >([]);
  const [cardApps, setCardApps] = useState<
    Array<{
      id: string;
      handle: string;
      displayName: string;
      note: string;
      status: string;
      cardImageData: string | null;
    }>
  >([]);

  const loadLogs = useCallback(async (force = false) => {
    await fetchWithCache<{ logs: LogEntry[] }>(
      "/api/transparency-logs",
      (data) => {
        setLogs(data.logs || []);
        setHasLoaded(true);
      },
      { force }
    );
    setHasLoaded(true);
  }, []);

  const loadAdminExtras = useCallback(async () => {
    if (user?.role !== "ADMIN") return;
    const [invRes, cardRes] = await Promise.all([
      fetch("/api/admin/invites", { cache: "no-store" }),
      fetch("/api/admin/card-applications", { cache: "no-store" }),
    ]);
    if (invRes.ok) {
      const d = await invRes.json();
      setInvites(d.invites || []);
    }
    if (cardRes.ok) {
      const d = await cardRes.json();
      setCardApps(d.applications || []);
    }
  }, [user]);

  useEffect(() => {
    loadLogs();
    loadAdminExtras();
  }, [loadLogs, loadAdminExtras]);

  async function handleVerifyChain() {
    setVerifying(true);
    try {
      const res = await fetch("/api/transparency-logs/verify-chain", {
        cache: "no-store",
      });
      if (res.ok) {
        setVerifyReport(await res.json());
      }
    } finally {
      setVerifying(false);
    }
  }

  async function handleTraceIdentity(e: React.FormEvent) {
    e.preventDefault();
    setTraceResult(null);
    const res = await fetch("/api/admin/trace-identity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetHandle: traceHandle,
        category: traceCategory,
        reason: traceReason,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "溯源失败");
    } else {
      setTraceResult(data.traceResult);
      setTraceReason("");
      invalidateCache("/api/transparency-logs");
      await loadLogs(true);
    }
  }

  async function handleBanUser(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/moderate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: banAction,
        targetId: banHandle,
        reason: banReason,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "操作失败");
    } else {
      alert(data.message);
      setBanHandle("");
      setBanReason("");
      invalidateCache("/api/transparency-logs");
      await loadLogs(true);
    }
  }

  async function handleGenerateInvites() {
    const res = await fetch("/api/admin/invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ count: 3, batchNote: "管理员签发批次" }),
    });
    if (res.ok) {
      await loadAdminExtras();
    }
  }

  async function handleReviewCard(
    applicationId: string,
    decision: "APPROVED" | "REJECTED"
  ) {
    const res = await fetch("/api/admin/card-applications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ applicationId, decision }),
    });
    const data = await res.json();
    alert(data.message || data.error);
    await loadAdminExtras();
  }

  return (
    <div className="space-y-4">
      <section className="wood-card rounded-2xl border p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-base font-bold tracking-tight text-[#2a1c13]">
              站务透明度日志
            </h1>
            <p className="mt-1 max-w-lg text-xs leading-relaxed text-[#745c49]">
              采用只追加 SHA-256 哈希链防篡改机制。每一次删帖、封号、修改排序参数或底线实名溯源均须填写明确理由并向全校公开。
            </p>
          </div>
          <button
            type="button"
            disabled={verifying}
            onClick={handleVerifyChain}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#2d6a4f] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#23533e] disabled:opacity-50"
          >
            <Fingerprint className="h-4 w-4" />
            {verifying ? "校验中..." : "校验哈希链完整性"}
          </button>
        </div>

        {verifyReport && (
          <div
            className={`mt-4 rounded-xl border p-3.5 text-xs ${
              verifyReport.valid
                ? "border-[#b8dcc4] bg-[#eaf4ed] text-[#1e4e34]"
                : "border-[#e6bfb9] bg-[#fdf1ef] text-[#8f2419]"
            }`}
          >
            <div className="flex items-center gap-2 font-semibold">
              {verifyReport.valid ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-[#2d6a4f]" />
                  校验通过：共 {verifyReport.totalLogs} 条审计日志，零篡改、零断链
                </>
              ) : (
                <>
                  <AlertTriangle className="h-4 w-4 text-[#b91c1c]" />
                  警报：检测到 {verifyReport.brokenEntries.length} 处断链异常！
                </>
              )}
            </div>
            <div className="mt-1 truncate font-mono text-[11px] opacity-75">
              链头指纹：{verifyReport.latestHash}
            </div>
          </div>
        )}
      </section>

      {user?.role === "ADMIN" && (
        <section className="wood-card space-y-4 rounded-2xl border p-5">
          <div className="text-sm font-bold text-[#2a1c13]">
            站务治理控制台（敏感操作自动写入下方公开日志）
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <form
              onSubmit={handleTraceIdentity}
              className="wood-inset space-y-2.5 rounded-xl border p-4"
            >
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#2a1c13]">
                <KeyRound className="h-4 w-4 text-[#b46121]" />
                底线合规实名溯源
              </div>
              <input
                type="text"
                required
                value={traceHandle}
                onChange={(e) => setTraceHandle(e.target.value)}
                placeholder="目标用户名，例如 midnight_cat"
                className="w-full rounded-lg border border-[#dfd1bc] bg-white px-3 py-1.5 text-xs"
              />
              <select
                value={traceCategory}
                onChange={(e) => setTraceCategory(e.target.value)}
                className="w-full rounded-lg border border-[#dfd1bc] bg-white px-3 py-1.5 text-xs"
              >
                <option value="违法违规线索">违法违规线索</option>
                <option value="暴力与人身安全威胁">暴力与人身安全威胁</option>
                <option value="严重恶意造谣诽谤">严重恶意造谣诽谤</option>
                <option value="司法与监管协查">司法与监管协查</option>
              </select>
              <textarea
                rows={2}
                required
                value={traceReason}
                onChange={(e) => setTraceReason(e.target.value)}
                placeholder="必填：不少于 20 字的具体合规依据（全校公开公示）..."
                className="w-full rounded-lg border border-[#dfd1bc] bg-white p-2 text-xs"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-[#b46121] py-1.5 text-xs font-semibold text-white hover:bg-[#944d15]"
              >
                执行溯源并公开留痕
              </button>

              {traceResult && (
                <div className="rounded-lg border border-[#e3c39b] bg-[#fbf1e2] p-2.5 text-xs text-[#693711]">
                  <div className="font-semibold">解密结果（仅本次可见）：</div>
                  <div className="mt-1 font-mono">
                    @{traceResult.targetHandle} →{" "}
                    {traceResult.decryptedRealIdentity}
                  </div>
                </div>
              )}
            </form>

            <form
              onSubmit={handleBanUser}
              className="wood-inset space-y-2.5 rounded-xl border p-4"
            >
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#2a1c13]">
                <UserX className="h-4 w-4 text-[#b91c1c]" />
                账号封禁 / 解封
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={banHandle}
                  onChange={(e) => setBanHandle(e.target.value)}
                  placeholder="目标用户名"
                  className="flex-1 rounded-lg border border-[#dfd1bc] bg-white px-3 py-1.5 text-xs"
                />
                <select
                  value={banAction}
                  onChange={(e) =>
                    setBanAction(e.target.value as "BAN_USER" | "UNBAN_USER")
                  }
                  className="rounded-lg border border-[#dfd1bc] bg-white px-2 py-1.5 text-xs"
                >
                  <option value="BAN_USER">封禁</option>
                  <option value="UNBAN_USER">解封</option>
                </select>
              </div>
              <textarea
                rows={3}
                required
                value={banReason}
                onChange={(e) => setBanReason(e.target.value)}
                placeholder="填写公开理由（不少于 6 字）..."
                className="w-full rounded-lg border border-[#dfd1bc] bg-white p-2 text-xs"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-[#4f3422] py-1.5 text-xs font-semibold text-[#fbf5ec] hover:bg-[#3a2518]"
              >
                提交处置并公示
              </button>
            </form>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="wood-inset rounded-xl border p-4">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[#38261a]">
                <FileCheck2 className="h-4 w-4 text-[#7d6552]" />
                学生证审核队列（过审即删原图）
              </div>
              {cardApps.filter((a) => a.status === "PENDING").length === 0 ? (
                <p className="text-xs text-[#8d7663]">暂无待审申请</p>
              ) : (
                <div className="space-y-2">
                  {cardApps
                    .filter((a) => a.status === "PENDING")
                    .map((app) => (
                      <div
                        key={app.id}
                        className="rounded-lg bg-white p-2.5 text-xs"
                      >
                        <div className="font-semibold">
                          {app.displayName} (@{app.handle})
                        </div>
                        {app.cardImageData && (
                          <img
                            src={app.cardImageData}
                            alt="待审证件"
                            className="mt-1.5 max-h-24 rounded border"
                          />
                        )}
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleReviewCard(app.id, "APPROVED")}
                            className="rounded bg-[#2d6a4f] px-2.5 py-1 text-white"
                          >
                            通过并删原图
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReviewCard(app.id, "REJECTED")}
                            className="rounded bg-[#b91c1c] px-2.5 py-1 text-white"
                          >
                            驳回
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div className="wood-inset rounded-xl border p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold text-[#38261a]">
                  <Ticket className="h-4 w-4 text-[#7d6552]" />
                  一次性邀请码池
                </span>
                <button
                  type="button"
                  onClick={handleGenerateInvites}
                  className="rounded-full bg-[#4f3422] px-2.5 py-1 text-[11px] font-semibold text-[#fbf5ec]"
                >
                  + 生成 3 个
                </button>
              </div>
              <div className="max-h-36 space-y-1.5 overflow-y-auto text-xs">
                {invites.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between rounded bg-white px-2.5 py-1.5 font-mono"
                  >
                    <span
                      className={
                        inv.usedById
                          ? "text-[#a6927f] line-through"
                          : "font-semibold text-[#38261a]"
                      }
                    >
                      {inv.code}
                    </span>
                    <span className="font-sans text-[11px] text-[#8d7663]">
                      {inv.usedById ? "已用" : inv.batchNote}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      <div className="wood-card overflow-hidden rounded-2xl border divide-y divide-[#ece1cf]">
        {!hasLoaded ? (
          <div className="h-44 animate-pulse" />
        ) : (
          logs.map((log) => {
            const meta = ACTION_LABELS[log.action] || {
              label: log.action,
              style: "bg-[#efe5d5] text-[#5e412a]",
            };
            return (
              <article key={log.seq} className="p-5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-md bg-[#4f3422] px-2 py-0.5 font-mono font-semibold text-[#fbf5ec]">
                      #{log.seq}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-medium ${meta.style}`}
                    >
                      {meta.label}
                    </span>
                    <span className="text-[#745c49]">@{log.actorHandle}</span>
                  </div>
                  <span className="text-xs text-[#9b8471]">
                    {new Date(log.createdAt).toLocaleString("zh-CN")}
                  </span>
                </div>

                <p className="text-sm leading-relaxed text-[#2f2016]">
                  {log.reason}
                </p>

                <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-[#9b8471]">
                  <span>Prev: {log.prevHash.slice(0, 14)}…</span>
                  <span className="text-[#245c3e]">
                    Hash: {log.entryHash.slice(0, 22)}…
                  </span>
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
