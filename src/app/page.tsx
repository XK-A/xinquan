"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Flag, ImagePlus, Send, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { PostCard, PostItem } from "@/components/PostCard";
import { fetchWithCache, invalidateCache } from "@/lib/clientCache";

interface PostsResponse {
  posts: PostItem[];
}

export default function PlazaPage() {
  const { user } = useApp();
  const [feed, setFeed] = useState<"latest" | "hot" | "feedback">("latest");
  const [selectedTag, setSelectedTag] = useState<string>("");
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);

  const [content, setContent] = useState("");
  const [isFeedback, setIsFeedback] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [quotePost, setQuotePost] = useState<PostItem | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [composerError, setComposerError] = useState("");

  const loadPosts = useCallback(
    async (force = false) => {
      const params = new URLSearchParams({ feed });
      if (selectedTag) params.set("tag", selectedTag);
      const url = `/api/posts?${params.toString()}`;

      await fetchWithCache<PostsResponse>(
        url,
        (data) => {
          setPosts(data.posts || []);
          setHasLoaded(true);
        },
        { force }
      );
      setHasLoaded(true);
    },
    [feed, selectedTag]
  );

  useEffect(() => {
    loadPosts();
  }, [loadPosts]);

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    if (images.length + files.length > 9) {
      setComposerError("每条帖子最多上传 9 张图片");
      return;
    }
    setUploading(true);
    setComposerError("");
    try {
      const uploaded: string[] = [];
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/upload", { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) {
          setComposerError(data.error || "图片上传失败");
          break;
        }
        uploaded.push(data.url);
      }
      if (uploaded.length > 0) {
        setImages((prev) => [...prev, ...uploaded]);
      }
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function handleSubmitPost(e: React.FormEvent) {
    e.preventDefault();
    if (!content.trim()) return;
    setSubmitting(true);
    setComposerError("");
    try {
      const res = await fetch("/api/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content,
          images,
          isFeedback,
          quotePostId: quotePost?.id ?? null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setComposerError(data.error || "发布失败");
        return;
      }
      setContent("");
      setImages([]);
      setIsFeedback(false);
      setQuotePost(null);
      invalidateCache("/api/posts");
      await loadPosts(true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="wood-card overflow-hidden rounded-2xl border">
        {/* 顶部下划线 Tab 栏（不再悬挂标签条） */}
        <div className="flex items-center border-b border-[#e6d9c5] px-2">
          {[
            { id: "latest" as const, label: "最新" },
            { id: "hot" as const, label: "热榜" },
            { id: "feedback" as const, label: "反映榜" },
          ].map((tab) => {
            const active = feed === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFeed(tab.id)}
                className={`relative px-5 py-3.5 text-sm transition-colors ${
                  active
                    ? "font-semibold text-[#2a1c13]"
                    : "font-medium text-[#8d7663] hover:text-[#4e3422]"
                }`}
              >
                {tab.label}
                {active && (
                  <span
                    className={`absolute inset-x-4 bottom-0 h-[2.5px] rounded-full ${
                      tab.id === "hot"
                        ? "bg-[#d9481f]"
                        : tab.id === "feedback"
                          ? "bg-[#c76a1d]"
                          : "bg-[#4f3422]"
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* 仅当用户主动点击某条帖子中的 #标签 时，才显示极简筛选提示 */}
        {selectedTag && (
          <div className="flex items-center justify-between border-b border-[#e6d9c5] bg-[#f4ebdc] px-5 py-2 text-xs text-[#69472e]">
            <span>
              正在按话题筛选：<strong>#{selectedTag}</strong>
            </span>
            <button
              type="button"
              onClick={() => setSelectedTag("")}
              className="inline-flex items-center gap-1 rounded-full bg-[#4f3422] px-2.5 py-0.5 text-[11px] font-medium text-[#fbf5ec] hover:bg-[#3a2518]"
            >
              清除筛选
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {/* 内联发帖区 */}
        {user && user.role !== "ADMIN" && (
          <form
            onSubmit={handleSubmitPost}
            className="border-b border-[#e6d9c5] px-4 py-4 sm:px-5"
          >
            <div className="flex gap-3">
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white ring-2 ring-[#efe4d2]"
                style={{ backgroundColor: user.avatarColor }}
              >
                {user.displayName.slice(0, 1)}
              </div>
              <div className="min-w-0 flex-1">
                <textarea
                  rows={3}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="说点什么……支持 #自由话题 与 @提及，反映校内问题可勾选下方「提交至反映榜」"
                  maxLength={2000}
                  className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-[#2b1d14] placeholder:text-[#a08b78] focus:outline-none"
                />

                {quotePost && (
                  <div className="wood-inset mb-2.5 flex items-start justify-between gap-2 rounded-xl border p-2.5 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#3d281a]">
                        引用 @{quotePost.author.handle}
                      </div>
                      <p className="line-clamp-2 text-[#6e5746]">
                        {quotePost.content}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setQuotePost(null)}
                      className="rounded p-1 text-[#8d7663] hover:bg-white hover:text-[#3d281a]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {images.length > 0 && (
                  <div className="mb-2.5 flex flex-wrap gap-2">
                    {images.map((url, idx) => (
                      <div key={idx} className="relative">
                        <img
                          src={url}
                          alt="预览"
                          className="h-16 w-16 rounded-lg border border-[#dfd1bc] object-cover"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setImages((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          className="absolute -right-1.5 -top-1.5 rounded-full bg-[#3b2618] p-0.5 text-white"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {composerError && (
                  <div className="mb-2 rounded-lg bg-[#fae8e5] px-3 py-1.5 text-xs text-[#9c2a1d]">
                    {composerError}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ece1cf] pt-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-[#705846] transition hover:bg-[#efe5d5] hover:text-[#382417]">
                      <ImagePlus className="h-4 w-4" />
                      {uploading
                        ? "上传中..."
                        : `图片${images.length > 0 ? ` (${images.length}/9)` : ""}`}
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        disabled={uploading}
                        onChange={handleImageUpload}
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => setIsFeedback((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
                        isFeedback
                          ? "bg-[#c76a1d] text-white"
                          : "border border-[#dccbb2] text-[#6d5440] hover:border-[#c76a1d] hover:bg-[#f7ebd8] hover:text-[#8f4812]"
                      }`}
                    >
                      <Flag className="h-3.5 w-3.5" />
                      {isFeedback ? "已勾选：提交至反映榜" : "提交至反映榜"}
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || !content.trim()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#4f3422] px-4 py-1.5 text-xs font-semibold text-[#fbf5ec] transition hover:bg-[#3a2518] disabled:opacity-40"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {submitting ? "发布中" : "发布"}
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}

        {/* 帖子流 */}
        {!hasLoaded ? (
          <div className="divide-y divide-[#ece1cf]">
            {[1, 2, 3].map((i) => (
              <div key={i} className="space-y-2.5 p-5">
                <div className="h-4 w-36 animate-pulse rounded bg-[#ede3d2]" />
                <div className="h-12 w-full animate-pulse rounded bg-[#ede3d2]" />
              </div>
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="p-12 text-center text-sm text-[#8d7663]">
            当前筛选下暂无帖子
          </div>
        ) : (
          <div className="divide-y divide-[#ece1cf]">
            {posts.map((post, index) => (
              <PostCard
                key={post.id}
                post={post}
                rankNumber={feed !== "latest" ? index + 1 : undefined}
                scoreKind={feed === "feedback" ? "feedback" : "hot"}
                scoreLabel={
                  feed === "hot"
                    ? `热度 ${post.hotScore?.toFixed(1)}`
                    : feed === "feedback"
                      ? `反映分 ${post.feedbackScore}`
                      : undefined
                }
                onTagClick={(tag) => setSelectedTag(tag)}
                onQuote={(target) => {
                  setQuotePost(target);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                onMutated={() => {
                  invalidateCache("/api/posts");
                  loadPosts(true);
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
