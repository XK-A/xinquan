"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertOctagon,
  ThumbsUp,
  ThumbsDown,
  Gavel,
  Send,
  Flame,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { PostCard, PostItem } from "@/components/PostCard";
import { RoleBadge, TicketStatusBadge } from "@/components/RoleBadge";
import { fetchWithCache, invalidateCache } from "@/lib/clientCache";

interface FeedbackItemDTO {
  id: string;
  rank: number;
  snapshotScore: number;
  status: string;
  deadlineAt: string;
  wasOverdue: boolean;
  overdueDays: number;
  cycle: { id: string; weekLabel: string };
  post: {
    id: string;
    content: string;
    likesCount: number;
    verifiedViews: number;
    commentsCount: number;
    author: { displayName: string; handle: string; avatarColor: string };
    tags: string[];
  };
  responses: Array<{
    id: string;
    status: string;
    content: string;
    createdAt: string;
    author: { displayName: string; handle: string; role: string };
  }>;
  satisfiedCount: number;
  unsatisfiedCount: number;
  mySatisfaction: string | null;
}

interface TicketsResponse {
  tickets: FeedbackItemDTO[];
  metrics: {
    totalTickets: number;
    responseRate: number;
    overdueCount: number;
    satisfactionRate: number | null;
  };
}

export default function RankingsPage() {
  const { user, config } = useApp();
  const [tab, setTab] = useState<"tickets" | "feedback" | "hot" | "formula">(
    "tickets"
  );
  const [items, setItems] = useState<FeedbackItemDTO[]>([]);
  const [metrics, setMetrics] = useState({
    totalTickets: 0,
    responseRate: 100,
    overdueCount: 0,
    satisfactionRate: null as number | null,
  });
  const [livePosts, setLivePosts] = useState<PostItem[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);

  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [respStatus, setRespStatus] = useState<
    "RESOLVED" | "IN_PROGRESS" | "DECLINED"
  >("IN_PROGRESS");
  const [respContent, setRespContent] = useState("");
  const [settling, setSettling] = useState(false);

  const loadData = useCallback(
    async (force = false) => {
      await fetchWithCache<TicketsResponse>(
        "/api/feedback/tickets",
        (d) => {
          const sorted = [...(d.tickets || [])].sort((a, b) => a.rank - b.rank);
          setItems(sorted);
          if (d.metrics) setMetrics(d.metrics);
          setHasLoaded(true);
        },
        { force }
      );

      if (tab === "hot" || tab === "feedback") {
        await fetchWithCache<{ posts: PostItem[] }>(
          `/api/posts?feed=${tab}`,
          (p) => {
            setLivePosts(p.posts || []);
            setHasLoaded(true);
          },
          { force }
        );
      }
      setHasLoaded(true);
    },
    [tab]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleSettleCycle() {
    if (
      !confirm(
        "确定立即对当前反映榜执行周结？系统将锁定前 N 条进入校方必答清单，并写入公开透明审计日志。"
      )
    ) {
      return;
    }
    setSettling(true);
    try {
      const res = await fetch("/api/feedback/settle", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "周结失败");
      } else {
        alert(`周结成功！已锁定 ${data.createdCount} 条反映事项进入校方必答清单。`);
        invalidateCache("/api/feedback");
        invalidateCache("/api/posts");
        setTab("tickets");
        await loadData(true);
      }
    } finally {
      setSettling(false);
    }
  }

  async function handleSubmitResponse(itemId: string) {
    const res = await fetch(`/api/feedback/tickets/${itemId}/respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: respStatus, content: respContent }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "提交回应失败");
    } else {
      setRespondingId(null);
      setRespContent("");
      invalidateCache("/api/feedback");
      await loadData(true);
    }
  }

  async function handleSatisfaction(
    itemId: string,
    choice: "SATISFIED" | "UNSATISFIED"
  ) {
    const res = await fetch(`/api/feedback/tickets/${itemId}/satisfaction`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ choice }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "表态失败");
    } else {
      invalidateCache("/api/feedback");
      await loadData(true);
    }
  }

  return (
    <div className="space-y-5">
      <div className="wood-card overflow-hidden rounded-2xl border">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e6d9c5] px-5 py-4">
          <div>
            <h1 className="text-base font-bold tracking-tight text-[#2a1c13]">
              热榜与反映问责
            </h1>
            <p className="mt-0.5 text-xs text-[#7d6552]">
              反映榜每周结算锁定必答事项，按排名正序公示并接受全体学生评议
            </p>
          </div>
          {user && (user.role === "ADMIN" || user.role === "OFFICIAL") && (
            <button
              type="button"
              disabled={settling}
              onClick={handleSettleCycle}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#4f3422] px-3.5 py-1.5 text-xs font-semibold text-[#fbf5ec] transition hover:bg-[#3a2518] disabled:opacity-50"
            >
              <Gavel className="h-3.5 w-3.5" />
              {settling ? "结算中..." : "立即周结反映榜"}
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 divide-x divide-y divide-[#ebe0ce] sm:grid-cols-4 sm:divide-y-0">
          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-[#8d7663]">
              累计必答事项
            </div>
            <div className="mt-1 text-xl font-bold tracking-tight text-[#2a1c13]">
              {metrics.totalTickets}
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-[#8d7663]">
              校方回应率
            </div>
            <div className="mt-1 text-xl font-bold tracking-tight text-[#2a1c13]">
              {metrics.responseRate}%
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-[#8d7663]">
              逾期未回应
            </div>
            <div
              className={`mt-1 text-xl font-bold tracking-tight ${
                metrics.overdueCount > 0 ? "text-[#b91c1c]" : "text-[#245c3e]"
              }`}
            >
              {metrics.overdueCount}
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-[#8d7663]">
              学生满意度
            </div>
            <div className="mt-1 text-xl font-bold tracking-tight text-[#245c3e]">
              {metrics.satisfactionRate !== null
                ? `${metrics.satisfactionRate}%`
                : "—"}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center border-t border-[#e6d9c5] px-2">
          {[
            { id: "tickets" as const, label: "周结必答清单" },
            { id: "feedback" as const, label: "本周反映榜" },
            { id: "hot" as const, label: "全站热榜" },
            { id: "formula" as const, label: "排序公式公示" },
          ].map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative px-4 py-3 text-xs transition-colors sm:text-sm ${
                  active
                    ? "font-semibold text-[#2a1c13]"
                    : "font-medium text-[#8d7663] hover:text-[#4e3422]"
                }`}
              >
                {item.label}
                {active && (
                  <span
                    className={`absolute inset-x-3 bottom-0 h-[2.5px] rounded-full ${
                      item.id === "hot" ? "bg-[#d9481f]" : "bg-[#4f3422]"
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab 1: 周结必答清单（按排名 1 -> 2 -> 3 正序排列） */}
      {tab === "tickets" && (
        <div className="space-y-3.5">
          {!hasLoaded ? (
            <div className="wood-card h-44 animate-pulse rounded-2xl border" />
          ) : items.length === 0 ? (
            <div className="wood-card rounded-2xl border border-dashed p-10 text-center text-sm text-[#8d7663]">
              暂无已结算必答事项
            </div>
          ) : (
            items.map((t) => {
              const totalSat = t.satisfiedCount + t.unsatisfiedCount;
              const satPct =
                totalSat > 0
                  ? Math.round((t.satisfiedCount / totalSat) * 100)
                  : null;
              return (
                <article
                  key={t.id}
                  className={`wood-card overflow-hidden rounded-2xl border ${
                    t.status === "OVERDUE" ? "border-[#d89b93]" : ""
                  }`}
                >
                  {t.status === "OVERDUE" && (
                    <div className="flex items-center gap-2 bg-[#b91c1c] px-4 py-2 text-xs font-medium text-white">
                      <AlertOctagon className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        已超过校方 {config?.responseSlaDays || 7} 天回应期限（逾期{" "}
                        {t.overdueDays} 天未回应）
                      </span>
                    </div>
                  )}

                  <div className="p-5">
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`rounded-md px-2 py-0.5 font-bold text-white ${
                            t.rank === 1
                              ? "bg-gradient-to-r from-[#e04f1e] to-[#b91c1c]"
                              : t.rank <= 3
                                ? "bg-[#b46121]"
                                : "bg-[#4f3422]"
                          }`}
                        >
                          第 {t.rank} 名
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#c76a1d] to-[#9b4415] px-2.5 py-0.5 font-mono text-[11px] font-bold text-white">
                          <Flame className="h-3 w-3 fill-amber-200 text-amber-100" />
                          反映分 {t.snapshotScore}
                        </span>
                        <span className="text-[#8d7663]">
                          截止 {new Date(t.deadlineAt).toLocaleDateString("zh-CN")}
                        </span>
                      </div>
                      <TicketStatusBadge
                        status={t.status}
                        overdueDays={t.overdueDays}
                        wasOverdue={t.wasOverdue}
                      />
                    </div>

                    <Link
                      href={`/posts/${t.post.id}`}
                      className="block text-[15px] leading-[1.7] text-[#2a1c13] transition hover:text-[#8c4a18]"
                    >
                      {t.post.content}
                    </Link>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-[#8d7663]">
                      <span>提出人：{t.post.author.displayName}</span>
                      {t.post.tags.map((tag) => (
                        <span key={tag} className="text-[#9a5522]">
                          #{tag}
                        </span>
                      ))}
                    </div>

                    {/* 校方回应历史 */}
                    {t.responses.length > 0 && (
                      <div className="mt-4 space-y-2.5 border-t border-[#ebe0ce] pt-4">
                        {t.responses.map((r, idx) => (
                          <div
                            key={r.id}
                            className="wood-inset rounded-xl border p-3.5"
                          >
                            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-xs">
                              <span className="flex items-center gap-1.5 font-semibold text-[#2a1c13]">
                                {r.author.displayName}
                                <RoleBadge role={r.author.role} compact />
                                <span className="font-normal text-[#8d7663]">
                                  进展 #{idx + 1} ·{" "}
                                  {new Date(r.createdAt).toLocaleDateString(
                                    "zh-CN"
                                  )}
                                </span>
                              </span>
                              <TicketStatusBadge status={r.status} />
                            </div>
                            <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#463224]">
                              {r.content}
                            </p>
                          </div>
                        ))}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                          <span className="text-[#745c49]">
                            学生公开满意度：
                            <strong className="ml-1 text-[#245c3e]">
                              {satPct !== null
                                ? `${satPct}%（${totalSat} 人）`
                                : "暂无人表态"}
                            </strong>
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                handleSatisfaction(t.id, "SATISFIED")
                              }
                              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium transition ${
                                t.mySatisfaction === "SATISFIED"
                                  ? "bg-[#2d6a4f] text-white"
                                  : "border border-[#d8c7af] text-[#5e4635] hover:border-[#2d6a4f] hover:bg-[#eaf4ed]"
                              }`}
                            >
                              <ThumbsUp className="h-3 w-3" />
                              满意 ({t.satisfiedCount})
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleSatisfaction(t.id, "UNSATISFIED")
                              }
                              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium transition ${
                                t.mySatisfaction === "UNSATISFIED"
                                  ? "bg-[#b91c1c] text-white"
                                  : "border border-[#d8c7af] text-[#5e4635] hover:border-[#b91c1c] hover:bg-[#fae8e5]"
                              }`}
                            >
                              <ThumbsDown className="h-3 w-3" />
                              不满意 ({t.unsatisfiedCount})
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 校方回应入口 */}
                    {user?.role === "OFFICIAL" && (
                      <div className="mt-4 border-t border-[#ebe0ce] pt-3.5">
                        {respondingId === t.id ? (
                          <div className="wood-inset space-y-2.5 rounded-xl border p-3.5">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-medium text-[#5e4635]">
                                处置状态：
                              </span>
                              {(
                                [
                                  ["IN_PROGRESS", "处理中"],
                                  ["RESOLVED", "已解决"],
                                  ["DECLINED", "无法解决并说明"],
                                ] as const
                              ).map(([val, label]) => (
                                <button
                                  key={val}
                                  type="button"
                                  onClick={() => setRespStatus(val)}
                                  className={`rounded-full px-3 py-1 font-medium ${
                                    respStatus === val
                                      ? "bg-[#4f3422] text-white"
                                      : "border border-[#d8c7af] bg-white text-[#5e4635]"
                                  }`}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                            <textarea
                              rows={3}
                              value={respContent}
                              onChange={(e) => setRespContent(e.target.value)}
                              placeholder="请填写具体可核验的校方回应与落实时间表（不少于 10 字，历史回应永久留档）..."
                              className="w-full rounded-xl border border-[#d8c7af] bg-white p-3 text-sm focus:border-[#8a5732] focus:outline-none"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setRespondingId(null)}
                                className="rounded-lg px-3 py-1.5 text-xs text-[#6e5746] hover:bg-white"
                              >
                                取消
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSubmitResponse(t.id)}
                                className="inline-flex items-center gap-1 rounded-full bg-[#4f3422] px-4 py-1.5 text-xs font-semibold text-[#fbf5ec] hover:bg-[#3a2518]"
                              >
                                <Send className="h-3.5 w-3.5" />
                                发布官方回应
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setRespondingId(t.id);
                              setRespContent("");
                            }}
                            className="rounded-full bg-[#4f3422] px-4 py-1.5 text-xs font-semibold text-[#fbf5ec] transition hover:bg-[#3a2518]"
                          >
                            {t.responses.length > 0
                              ? "追加校方进展回应"
                              : "发布校方官方回应"}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      )}

      {/* Tab 2 & 3: 本周反映榜 / 全站热榜 */}
      {(tab === "feedback" || tab === "hot") && (
        <div className="wood-card overflow-hidden rounded-2xl border divide-y divide-[#ece1cf]">
          {livePosts.map((post, idx) => (
            <PostCard
              key={post.id}
              post={post}
              rankNumber={idx + 1}
              scoreKind={tab === "feedback" ? "feedback" : "hot"}
              scoreLabel={
                tab === "hot"
                  ? `热度 ${post.hotScore?.toFixed(1)}`
                  : `反映分 ${post.feedbackScore}`
              }
              onMutated={() => {
                invalidateCache("/api/posts");
                loadData(true);
              }}
            />
          ))}
        </div>
      )}

      {/* Tab 4: 公开排序公式 */}
      {tab === "formula" && (
        <section className="wood-card space-y-4 rounded-2xl border p-5">
          <div>
            <h2 className="text-sm font-bold text-[#2a1c13]">
              榜单排序公式与防刷规则公示
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#745c49]">
              为杜绝暗改热度，信权将本站点实时生效的排序公式向全校公开；任何参数调整均自动写入《站务透明度日志》。
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="wood-inset rounded-xl border p-4">
              <div className="mb-1.5 text-xs font-semibold text-[#2a1c13]">
                1. 全站热榜（含时间衰减）
              </div>
              <code className="block rounded-lg border border-[#dfd1bc] bg-[#fcf9f3] p-2.5 font-mono text-xs text-[#3a2518]">
                HotScore = (L × {config?.likeWeight ?? 10} + V ×{" "}
                {config?.viewWeight ?? 1}) / (T + 2)^{config?.gravity ?? 1.5}
              </code>
              <p className="mt-2 text-xs text-[#745c49]">
                T 为发帖至今小时数，保证每天都有新热点浮现。
              </p>
            </div>

            <div className="wood-inset rounded-xl border p-4">
              <div className="mb-1.5 text-xs font-semibold text-[#2a1c13]">
                2. 反映榜（当周无衰减）
              </div>
              <code className="block rounded-lg border border-[#dfd1bc] bg-[#fcf9f3] p-2.5 font-mono text-xs text-[#3a2518]">
                FeedbackScore = L_verified × {config?.likeWeight ?? 10} +
                V_verified × {config?.viewWeight ?? 1}
              </code>
              <p className="mt-2 text-xs text-[#745c49]">
                仅计本校认证用户的点赞与 24 小时去重点击，确保周一与周六的反映帖公平竞争。
              </p>
            </div>
          </div>

          <div className="wood-inset rounded-xl border px-4 py-3 text-xs text-[#68503e]">
            当前生效参数：点赞权重 {config?.likeWeight ?? 10} · 有效点击权重{" "}
            {config?.viewWeight ?? 1} · 衰减系数 {config?.gravity ?? 1.5} · 周结前{" "}
            {config?.feedbackTopN ?? 10} 名 · 校方回应时限{" "}
            {config?.responseSlaDays ?? 7} 天
          </div>
        </section>
      )}
    </div>
  );
}
