"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  MessageCircle,
  Send,
  ThumbsUp,
  ThumbsDown,
  CornerDownRight,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { PostCard, PostItem, formatRelativeTime } from "@/components/PostCard";
import { RoleBadge, TicketStatusBadge } from "@/components/RoleBadge";

interface CommentNode {
  id: string;
  content: string;
  status: string;
  deletedReason?: string | null;
  createdAt: string;
  author: {
    id: string;
    handle: string;
    displayName: string;
    avatarColor: string;
    role: string;
  };
  replies?: CommentNode[];
}

interface PostDetail extends PostItem {
  comments: CommentNode[];
  feedbackTicket: {
    id: string;
    rank: number;
    snapshotScore: number;
    status: string;
    deadlineAt: string;
    wasOverdue: boolean;
    cycle: { weekLabel: string };
    responses: Array<{
      id: string;
      status: string;
      content: string;
      createdAt: string;
      author: {
        displayName: string;
        handle: string;
        role: string;
      };
    }>;
    satisfiedCount: number;
    unsatisfiedCount: number;
    mySatisfaction: string | null;
  } | null;
}

export default function PostDetailPage() {
  const params = useParams<{ id: string }>();
  const postId = params.id;
  const { user } = useApp();

  const [post, setPost] = useState<PostDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [commentText, setCommentText] = useState("");
  const [replyTarget, setReplyTarget] = useState<CommentNode | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadDetail = useCallback(async () => {
    const res = await fetch(`/api/posts/${postId}`, { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setPost(data.post);
    }
    setLoading(false);
  }, [postId]);

  useEffect(() => {
    loadDetail();
    fetch(`/api/posts/${postId}/view`, { method: "POST" }).catch(() => {});
  }, [postId, loadDetail]);

  async function handleComment(e: React.FormEvent) {
    e.preventDefault();
    if (!commentText.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/posts/${postId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: commentText,
          parentId: replyTarget?.id ?? null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "发表评论失败");
        return;
      }
      setCommentText("");
      setReplyTarget(null);
      await loadDetail();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSatisfaction(choice: "SATISFIED" | "UNSATISFIED") {
    if (!post?.feedbackTicket) return;
    const res = await fetch(
      `/api/feedback/tickets/${post.feedbackTicket.id}/satisfaction`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ choice }),
      }
    );
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "表态失败");
    } else {
      await loadDetail();
    }
  }

  if (loading) {
    return (
      <div className="wood-card h-56 animate-pulse rounded-2xl border" />
    );
  }

  if (!post) {
    return (
      <div className="wood-card rounded-2xl border p-8 text-center">
        <p className="mb-3 text-sm text-[#745c49]">未找到该帖子</p>
        <Link href="/" className="text-sm font-semibold text-[#4f3422] underline">
          返回信权
        </Link>
      </div>
    );
  }

  const ticket = post.feedbackTicket;
  const totalSat =
    (ticket?.satisfiedCount ?? 0) + (ticket?.unsatisfiedCount ?? 0);
  const satPct =
    totalSat > 0
      ? Math.round(((ticket?.satisfiedCount ?? 0) / totalSat) * 100)
      : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between px-1">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#6e5746] transition hover:text-[#2a1c13]"
        >
          <ArrowLeft className="h-4 w-4" />
          返回广场
        </Link>
        <span className="text-xs text-[#8d7663]">
          有效点击 {post.effectiveViews}（本校认证 {post.verifiedViews}）
        </span>
      </div>

      <div className="wood-card overflow-hidden rounded-2xl border">
        <PostCard post={post} onMutated={loadDetail} />
      </div>

      {ticket && (
        <section className="wood-card rounded-2xl border p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-[#2a1c13]">
                反映榜周结必答事项 · 第 {ticket.rank} 名
              </div>
              <div className="mt-0.5 text-xs text-[#8d7663]">
                结算反映分 {ticket.snapshotScore} · 回应截止{" "}
                {new Date(ticket.deadlineAt).toLocaleDateString("zh-CN")}
              </div>
            </div>
            <TicketStatusBadge
              status={ticket.status}
              wasOverdue={ticket.wasOverdue}
            />
          </div>

          {ticket.responses.length === 0 ? (
            <div className="wood-inset rounded-xl border border-dashed p-4 text-xs text-[#7d6552]">
              校方尚未针对此必答事项发布正式回应。
            </div>
          ) : (
            <div className="space-y-3">
              {ticket.responses.map((r, i) => (
                <div key={r.id} className="wood-inset rounded-xl border p-4">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="font-semibold text-[#2a1c13]">
                        {r.author.displayName}
                      </span>
                      <RoleBadge role={r.author.role} />
                      <span className="text-[#8d7663]">
                        回应 #{i + 1} ·{" "}
                        {new Date(r.createdAt).toLocaleString("zh-CN")}
                      </span>
                    </div>
                    <TicketStatusBadge status={r.status} />
                  </div>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#463224]">
                    {r.content}
                  </p>
                </div>
              ))}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
                <span className="text-[#745c49]">
                  认证学生公开满意度：
                  {satPct !== null ? (
                    <strong className="ml-1 text-[#245c3e]">
                      {satPct}% 满意（{totalSat} 人表态）
                    </strong>
                  ) : (
                    <span className="ml-1">暂无表态</span>
                  )}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleSatisfaction("SATISFIED")}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium transition ${
                      ticket.mySatisfaction === "SATISFIED"
                        ? "bg-[#2d6a4f] text-white"
                        : "border border-[#d8c7af] text-[#5e4635] hover:border-[#2d6a4f] hover:bg-[#eaf4ed]"
                    }`}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" />
                    满意 ({ticket.satisfiedCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSatisfaction("UNSATISFIED")}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium transition ${
                      ticket.mySatisfaction === "UNSATISFIED"
                        ? "bg-[#b91c1c] text-white"
                        : "border border-[#d8c7af] text-[#5e4635] hover:border-[#b91c1c] hover:bg-[#fae8e5]"
                    }`}
                  >
                    <ThumbsDown className="h-3.5 w-3.5" />
                    不满意 ({ticket.unsatisfiedCount})
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="wood-card rounded-2xl border p-5">
        <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-[#2a1c13]">
          <MessageCircle className="h-4 w-4 text-[#8d7663]" />
          讨论（{post.commentsCount}）
        </div>

        {user && user.role !== "ADMIN" && post.status === "PUBLISHED" ? (
          <form onSubmit={handleComment} className="mb-5 space-y-2">
            {replyTarget && (
              <div className="wood-inset flex items-center justify-between rounded-lg border px-3 py-1.5 text-xs text-[#5e4635]">
                <span>
                  回复 <strong>@{replyTarget.author.handle}</strong>：
                  {replyTarget.content.slice(0, 36)}
                </span>
                <button
                  type="button"
                  onClick={() => setReplyTarget(null)}
                  className="font-semibold underline"
                >
                  取消
                </button>
              </div>
            )}
            <div className="flex gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="理性表达你的观点，支持 @用户名 提及..."
                className="flex-1 rounded-xl border border-[#dfd1bc] bg-[#faf4ea] px-3.5 py-2 text-sm text-[#2b1d14] focus:border-[#9a5b2c] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={submitting || !commentText.trim()}
                className="inline-flex items-center gap-1 rounded-xl bg-[#4f3422] px-4 py-2 text-xs font-semibold text-[#fbf5ec] hover:bg-[#3a2518] disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                发送
              </button>
            </div>
          </form>
        ) : !user ? (
          <div className="wood-inset mb-4 rounded-xl border p-3 text-xs text-[#745c49]">
            认证本校学生身份后即可参与公开讨论。
          </div>
        ) : null}

        {post.comments.length === 0 ? (
          <div className="py-6 text-center text-xs text-[#9b8471]">
            还没有评论，欢迎发表第一条观点
          </div>
        ) : (
          <div className="divide-y divide-[#ece1cf]">
            {post.comments.map((c) => (
              <div key={c.id} className="py-4 first:pt-0 last:pb-0">
                <div className="flex items-start gap-2.5">
                  <div
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                    style={{ backgroundColor: c.author.avatarColor }}
                  >
                    {c.author.displayName.slice(0, 1)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-semibold text-[#2a1c13]">
                        {c.author.displayName}
                      </span>
                      <RoleBadge role={c.author.role} compact />
                      <span className="text-[#8d7663]">@{c.author.handle}</span>
                      <span className="text-[#ccb9a3]">·</span>
                      <span className="text-[#8d7663]">
                        {formatRelativeTime(c.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[#38261a]">
                      {c.status === "DELETED"
                        ? `【已透明删除】理由：${c.deletedReason || ""}`
                        : c.content}
                    </p>
                    {user && user.role !== "ADMIN" && c.status === "PUBLISHED" && (
                      <button
                        type="button"
                        onClick={() => setReplyTarget(c)}
                        className="mt-1 inline-flex items-center gap-1 text-xs text-[#9b8471] hover:text-[#4f3422]"
                      >
                        <CornerDownRight className="h-3 w-3" />
                        回复
                      </button>
                    )}

                    {c.replies && c.replies.length > 0 && (
                      <div className="wood-inset mt-2.5 space-y-2.5 rounded-xl border p-3">
                        {c.replies.map((rep) => (
                          <div key={rep.id} className="text-xs">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-[#38261a]">
                                {rep.author.displayName}
                              </span>
                              <RoleBadge role={rep.author.role} compact />
                              <span className="text-[#8d7663]">
                                @{rep.author.handle} ·{" "}
                                {formatRelativeTime(rep.createdAt)}
                              </span>
                            </div>
                            <p className="mt-1 text-sm text-[#4a3627]">
                              {rep.status === "DELETED"
                                ? `【已透明删除】理由：${rep.deletedReason || ""}`
                                : rep.content}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
