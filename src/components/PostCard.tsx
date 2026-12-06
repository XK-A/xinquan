"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Heart,
  MessageCircle,
  Eye,
  Repeat2,
  Flag,
  Flame,
  Trash2,
  Share2,
  UserPlus,
  AlertTriangle,
} from "lucide-react";
import { RoleBadge, TicketStatusBadge } from "./RoleBadge";
import { useApp } from "./AppProvider";

export interface PostItem {
  id: string;
  content: string;
  images: string[];
  isFeedback: boolean;
  effectiveViews: number;
  verifiedViews: number;
  likesCount: number;
  commentsCount: number;
  status: string;
  deletedReason?: string | null;
  deletedLogId?: number | null;
  deletedByHandle?: string | null;
  deletedAt?: string | null;
  createdAt: string;
  hotScore?: number;
  feedbackScore?: number;
  likedByMe?: boolean;
  tags: string[];
  author: {
    id: string;
    handle: string;
    displayName: string;
    avatarColor: string;
    role: string;
    allowWechatExchange?: boolean;
  };
  quotePost?: {
    id: string;
    content: string;
    status: string;
    isFeedback: boolean;
    createdAt: string;
    author: {
      id: string;
      handle: string;
      displayName: string;
      avatarColor: string;
      role: string;
    };
  } | null;
  feedbackTicket?: {
    id: string;
    rank: number;
    status: string;
    deadlineAt: string;
    wasOverdue: boolean;
    cycle: { weekLabel: string };
  } | null;
}

export function formatRelativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "刚刚";
  if (mins < 60) return `${mins}分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}小时前`;
  const days = Math.floor(hours / 24);
  if (days < 14) return `${days}天前`;
  return new Date(iso).toLocaleDateString("zh-CN");
}

export function PostCard({
  post,
  rankNumber,
  scoreLabel,
  scoreKind = "hot",
  onTagClick,
  onQuote,
  onMutated,
}: {
  post: PostItem;
  rankNumber?: number;
  scoreLabel?: string;
  scoreKind?: "hot" | "feedback";
  onTagClick?: (tag: string) => void;
  onQuote?: (post: PostItem) => void;
  onMutated?: () => void;
}) {
  const { user } = useApp();
  const [liked, setLiked] = useState(Boolean(post.likedByMe));
  const [likesCount, setLikesCount] = useState(post.likesCount);
  const [copied, setCopied] = useState(false);

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteReason, setDeleteReason] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [showWechatModal, setShowWechatModal] = useState(false);
  const [wechatNote, setWechatNote] = useState("");
  const [wechatFeedback, setWechatFeedback] = useState("");

  // 被管理员删除的帖子：透明占位卡片
  if (post.status === "DELETED") {
    return (
      <article className="px-5 py-4 text-sm text-[#765f4d]">
        <div className="wood-inset flex items-start gap-3 rounded-xl border p-3.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#9c785c]" />
          <div className="flex-1 space-y-1">
            <div className="text-xs font-semibold text-[#4e3828]">
              该内容已由管理员 @{post.deletedByHandle || "admin"} 透明删除
              {post.deletedAt ? (
                <span className="ml-2 font-normal text-[#8e7663]">
                  {new Date(post.deletedAt).toLocaleString("zh-CN")}
                </span>
              ) : null}
            </div>
            <p className="text-xs leading-relaxed text-[#6b5443]">
              理由：{post.deletedReason || "违反社区底线公约"}
            </p>
            <Link
              href="/transparency"
              className="inline-block text-xs font-semibold text-[#7a451f] underline underline-offset-2 hover:text-[#4e2a11]"
            >
              查看公开《站务透明度日志》
              {post.deletedLogId ? `#${post.deletedLogId}` : ""}
            </Link>
          </div>
        </div>
      </article>
    );
  }

  async function handleLike() {
    const res = await fetch(`/api/posts/${post.id}/like`, { method: "POST" });
    if (res.status === 401) {
      alert("校外访客仅可浏览，请先在「我的」完成本校身份认证后再点赞。");
      return;
    }
    const data = await res.json();
    if (res.ok) {
      setLiked(data.liked);
      setLikesCount(data.likesCount);
    } else if (data.error) {
      alert(data.error);
    }
  }

  async function handleAdminDelete() {
    if (deleteReason.trim().length < 6) {
      alert("必须填写至少 6 字的公开删除理由");
      return;
    }
    setDeleteBusy(true);
    try {
      const res = await fetch("/api/admin/moderate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "DELETE_POST",
          targetId: post.id,
          reason: deleteReason,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "删除失败");
      } else {
        setShowDeleteModal(false);
        onMutated?.();
      }
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handleWechatRequest() {
    setWechatFeedback("");
    const res = await fetch("/api/wechat-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetUserId: post.author.id,
        postId: post.id,
        message: wechatNote,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setWechatFeedback(data.error || "发送失败");
    } else {
      setWechatFeedback("已发出请求，对方同意后双方可在「我的」页查看微信号。");
      setWechatNote("");
    }
  }

  function handleShare() {
    const url = `${window.location.origin}/posts/${post.id}`;
    navigator.clipboard?.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  return (
    <article className="px-4 py-4 transition-colors hover:bg-[#f6efe3]/70 sm:px-5 sm:py-5">
      <div className="flex gap-3">
        {/* 左侧头像 + 排名角标 */}
        <div className="relative shrink-0">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-full text-sm font-semibold text-white ring-2 ring-[#efe4d2]"
            style={{ backgroundColor: post.author.avatarColor }}
          >
            {post.author.displayName.slice(0, 1)}
          </div>
          {rankNumber !== undefined && (
            <span
              className={`absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ring-2 ring-[#fcf9f3] ${
                rankNumber === 1
                  ? "bg-gradient-to-br from-[#ea580c] to-[#b91c1c] text-white"
                  : rankNumber <= 3
                    ? "bg-[#c8661f] text-white"
                    : "bg-[#4f3422] text-[#f8efe3]"
              }`}
            >
              {rankNumber}
            </span>
          )}
        </div>

        {/* 右侧主体 */}
        <div className="min-w-0 flex-1">
          {/* 作者行 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
              <span className="font-semibold text-[#2a1c13]">
                {post.author.displayName}
              </span>
              <RoleBadge role={post.author.role} />
              <span className="text-[#8f7763]">@{post.author.handle}</span>
              <span className="text-[#ccb9a3]">·</span>
              <span className="text-xs text-[#8f7763]">
                {formatRelativeTime(post.createdAt)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* 突出醒目的热度 / 反映分标识 */}
              {scoreLabel && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold text-white shadow-xs ${
                    scoreKind === "hot"
                      ? "bg-gradient-to-r from-[#e04f1e] to-[#be1f1f]"
                      : "bg-gradient-to-r from-[#c76a1d] to-[#9b4415]"
                  }`}
                >
                  {scoreKind === "hot" ? (
                    <Flame className="h-3 w-3 fill-amber-200 text-amber-100" />
                  ) : (
                    <Flag className="h-3 w-3" />
                  )}
                  {scoreLabel}
                </span>
              )}

              {post.isFeedback && !post.feedbackTicket && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#f8e7cf] px-2.5 py-0.5 text-[11px] font-semibold text-[#944d15] ring-1 ring-[#e4c196]">
                  <Flag className="h-3 w-3" />
                  反映榜
                </span>
              )}
              {post.feedbackTicket && (
                <TicketStatusBadge
                  status={post.feedbackTicket.status}
                  wasOverdue={post.feedbackTicket.wasOverdue}
                />
              )}
            </div>
          </div>

          {/* 正文 */}
          <Link href={`/posts/${post.id}`} className="mt-1.5 block">
            <p className="whitespace-pre-wrap text-[15px] leading-[1.7] text-[#2e2016]">
              {post.content}
            </p>
          </Link>

          {/* 附图 */}
          {post.images.length > 0 && (
            <div
              className={`mt-3 grid gap-2 ${
                post.images.length === 1
                  ? "grid-cols-1"
                  : post.images.length === 2
                    ? "grid-cols-2"
                    : "grid-cols-3"
              }`}
            >
              {post.images.map((src, idx) => (
                <img
                  key={idx}
                  src={src}
                  alt="帖子附图"
                  className="max-h-64 w-full rounded-xl border border-[#dfd1bc] object-cover"
                />
              ))}
            </div>
          )}

          {/* 引用帖 */}
          {post.quotePost && (
            <Link
              href={`/posts/${post.quotePost.id}`}
              className="wood-inset mt-3 block rounded-xl border p-3 transition hover:border-[#c8b194]"
            >
              <div className="mb-1 flex items-center gap-1.5 text-xs text-[#7c6450]">
                <span className="font-semibold text-[#382518]">
                  {post.quotePost.author.displayName}
                </span>
                <RoleBadge role={post.quotePost.author.role} compact />
                <span>@{post.quotePost.author.handle}</span>
                {post.quotePost.isFeedback && (
                  <span className="rounded bg-[#f3dfc2] px-1.5 py-0.5 text-[10px] font-semibold text-[#8c4a18]">
                    反映榜
                  </span>
                )}
              </div>
              <p className="line-clamp-3 text-xs leading-relaxed text-[#5c4636]">
                {post.quotePost.content}
              </p>
            </Link>
          )}

          {/* 帖子内自由标签 */}
          {post.tags.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {post.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onTagClick?.(tag)}
                  className="text-xs font-medium text-[#9a5522] transition hover:text-[#6b3610] hover:underline"
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}

          {/* 互动栏 */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#7d6653]">
            <div className="flex items-center gap-4 sm:gap-5">
              <button
                type="button"
                onClick={handleLike}
                className={`inline-flex items-center gap-1.5 rounded-full py-1 pr-2 transition ${
                  liked
                    ? "font-semibold text-[#c93524]"
                    : "hover:text-[#c93524]"
                }`}
              >
                <Heart
                  className={`h-[16px] w-[16px] ${liked ? "fill-[#c93524]" : ""}`}
                />
                {likesCount}
              </button>

              <Link
                href={`/posts/${post.id}`}
                className="inline-flex items-center gap-1.5 py-1 pr-2 transition hover:text-[#2a1c13]"
              >
                <MessageCircle className="h-[16px] w-[16px]" />
                {post.commentsCount}
              </Link>

              <span
                title={`有效点击 ${post.effectiveViews}（本校认证 ${post.verifiedViews}）`}
                className="inline-flex items-center gap-1 text-[#99826e]"
              >
                <Eye className="h-[15px] w-[15px]" />
                {post.effectiveViews}
              </span>

              {onQuote && user && user.role !== "ADMIN" && (
                <button
                  type="button"
                  onClick={() => onQuote(post)}
                  className="inline-flex items-center gap-1 py-1 transition hover:text-[#2a1c13]"
                >
                  <Repeat2 className="h-[16px] w-[16px]" />
                  引用
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {user &&
                user.role === "STUDENT" &&
                post.author.role === "STUDENT" &&
                post.author.id !== user.id &&
                post.author.allowWechatExchange && (
                  <button
                    type="button"
                    onClick={() => setShowWechatModal(true)}
                    className="inline-flex items-center gap-1 rounded-full border border-[#b8d8c2] bg-[#eaf4ed] px-2.5 py-0.5 text-[11px] font-medium text-[#245c3e] hover:bg-[#dceee1]"
                  >
                    <UserPlus className="h-3 w-3" />
                    交换微信
                  </button>
                )}

              <button
                type="button"
                onClick={handleShare}
                className="inline-flex items-center gap-1 py-1 text-[#99826e] transition hover:text-[#3b2618]"
              >
                <Share2 className="h-3.5 w-3.5" />
                {copied ? "已复制" : ""}
              </button>

              {user?.role === "ADMIN" && (
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(true)}
                  className="inline-flex items-center gap-1 rounded-full bg-[#fae8e5] px-2.5 py-0.5 text-[11px] font-medium text-[#a32a1d] hover:bg-[#f5d5cf]"
                >
                  <Trash2 className="h-3 w-3" />
                  透明删帖
                </button>
              )}
            </div>
          </div>

          {/* 管理员透明删帖弹窗 */}
          {showDeleteModal && (
            <div className="mt-3 rounded-xl border border-[#e6bfb9] bg-[#fdf1ef] p-3.5">
              <div className="mb-1.5 text-xs font-semibold text-[#8f2419]">
                执行透明删帖（自动记入《站务透明度日志》并在原位公开理由）
              </div>
              <textarea
                rows={2}
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="请填写明确违规理由（至少 6 字）..."
                className="w-full rounded-lg border border-[#e6bfb9] bg-white p-2 text-xs text-[#2b1d14] focus:border-[#b91c1c] focus:outline-none"
              />
              <div className="mt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(false)}
                  className="rounded-lg px-3 py-1 text-xs text-[#6f5746] hover:bg-white"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={deleteBusy}
                  onClick={handleAdminDelete}
                  className="rounded-lg bg-[#b91c1c] px-3 py-1 text-xs font-semibold text-white hover:bg-[#991b1b] disabled:opacity-50"
                >
                  {deleteBusy ? "提交中..." : "确认删除并公示"}
                </button>
              </div>
            </div>
          )}

          {/* 双向同意交换微信弹窗 */}
          {showWechatModal && (
            <div className="mt-3 rounded-xl border border-[#bddac6] bg-[#eef6f0] p-3.5">
              <div className="mb-1.5 text-xs font-semibold text-[#1e4e34]">
                向 {post.author.displayName} (@{post.author.handle}) 发起交换微信
              </div>
              <input
                type="text"
                value={wechatNote}
                onChange={(e) => setWechatNote(e.target.value)}
                placeholder="附言说明（如：想一起参加下周黑客松组队）..."
                className="w-full rounded-lg border border-[#bddac6] bg-white px-3 py-1.5 text-xs text-[#2b1d14] focus:border-[#2d6a4f] focus:outline-none"
              />
              {wechatFeedback && (
                <div className="mt-1.5 text-xs text-[#1e4e34]">
                  {wechatFeedback}
                </div>
              )}
              <div className="mt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowWechatModal(false);
                    setWechatFeedback("");
                  }}
                  className="rounded-lg px-3 py-1 text-xs text-[#6f5746] hover:bg-white"
                >
                  关闭
                </button>
                <button
                  type="button"
                  onClick={handleWechatRequest}
                  className="rounded-lg bg-[#2d6a4f] px-3 py-1 text-xs font-semibold text-white hover:bg-[#23533e]"
                >
                  发送请求
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
