"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  PlusCircle,
  Lock,
  ShieldCheck,
  Users,
  Link2,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { RoleBadge } from "@/components/RoleBadge";
import { fetchWithCache, invalidateCache } from "@/lib/clientCache";

interface PollDTO {
  id: string;
  title: string;
  description: string;
  allowMultiple: boolean;
  quorumPercent: number;
  isBinding: boolean;
  endsAt: string;
  isClosed: boolean;
  createdAt: string;
  creator: { displayName: string; handle: string; role: string };
  ticket: {
    id: string;
    rank: number;
    cycle: { weekLabel: string };
    post: { id: string; content: string };
  } | null;
  uniqueVoterCount: number;
  totalStudents: number;
  participationPercent: number;
  quorumReached: boolean;
  myOptionIds: string[];
  options: Array<{
    id: string;
    label: string;
    votesCount: number;
    percent: number;
  }>;
}

export default function PollsPage() {
  const { user } = useApp();
  const [polls, setPolls] = useState<PollDTO[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [showCreate, setShowCreate] = useState(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [optionsText, setOptionsText] = useState(
    "方案 A：\n方案 B：\n方案 C：维持现状"
  );
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [quorumPercent, setQuorumPercent] = useState(20);
  const [isBinding, setIsBinding] = useState(true);
  const [durationDays, setDurationDays] = useState(7);
  const [submitting, setSubmitting] = useState(false);

  const loadPolls = useCallback(async (force = false) => {
    await fetchWithCache<{ polls: PollDTO[] }>(
      "/api/polls",
      (data) => {
        setPolls(data.polls || []);
        setHasLoaded(true);
      },
      { force }
    );
    setHasLoaded(true);
  }, []);

  useEffect(() => {
    loadPolls();
  }, [loadPolls]);

  async function handleVote(poll: PollDTO, optionId: string) {
    if (!user || user.role !== "STUDENT") {
      alert("仅已验证本校学生可参与投票（一人一票匿名计票）。");
      return;
    }
    if (poll.isClosed) return;

    let nextIds: string[];
    if (poll.allowMultiple) {
      nextIds = poll.myOptionIds.includes(optionId)
        ? poll.myOptionIds.filter((id) => id !== optionId)
        : [...poll.myOptionIds, optionId];
      if (nextIds.length === 0) return;
    } else {
      nextIds = [optionId];
    }

    const res = await fetch(`/api/polls/${poll.id}/vote`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ optionIds: nextIds }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "投票失败");
    } else {
      invalidateCache("/api/polls");
      await loadPolls(true);
    }
  }

  async function handleCreatePoll(e: React.FormEvent) {
    e.preventDefault();
    const options = optionsText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (options.length < 2) {
      alert("请至少填写 2 个投票选项（每行一个）");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/polls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          options,
          allowMultiple,
          quorumPercent,
          isBinding,
          durationDays,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "创建失败");
      } else {
        setShowCreate(false);
        setTitle("");
        setDescription("");
        invalidateCache("/api/polls");
        await loadPolls(true);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="wood-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-4">
        <div>
          <h1 className="text-base font-bold tracking-tight text-[#2a1c13]">
            校方公开投票
          </h1>
          <p className="mt-0.5 text-xs text-[#7d6552]">
            认证学生一人一票匿名计票，截止前可改票，实时公开参与率与法定门槛约束力
          </p>
        </div>

        {user?.role === "OFFICIAL" && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#4f3422] px-3.5 py-1.5 text-xs font-semibold text-[#fbf5ec] transition hover:bg-[#3a2518]"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            发起公开投票
          </button>
        )}
      </div>

      {showCreate && user?.role === "OFFICIAL" && (
        <form
          onSubmit={handleCreatePoll}
          className="wood-card space-y-3 rounded-2xl border p-5"
        >
          <div className="text-sm font-bold text-[#2a1c13]">
            发起新的全校公开投票
          </div>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="投票标题，例如：关于调整宿舍门禁时间的方案表决"
            className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm focus:border-[#9a5b2c] focus:outline-none"
          />
          <textarea
            rows={3}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="说明议题背景、可行性与执行计划..."
            className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm focus:border-[#9a5b2c] focus:outline-none"
          />
          <div>
            <label className="mb-1 block text-xs font-medium text-[#745c49]">
              投票选项（每行 1 项，2-8 项）
            </label>
            <textarea
              rows={3}
              value={optionsText}
              onChange={(e) => setOptionsText(e.target.value)}
              className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm focus:border-[#9a5b2c] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="text-xs text-[#745c49]">
              法定参与率 (%)
              <input
                type="number"
                min={1}
                max={100}
                value={quorumPercent}
                onChange={(e) => setQuorumPercent(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#dfd1bc] bg-white px-2.5 py-1.5 text-sm text-[#2a1c13]"
              />
            </label>
            <label className="text-xs text-[#745c49]">
              持续天数
              <input
                type="number"
                min={1}
                max={30}
                value={durationDays}
                onChange={(e) => setDurationDays(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#dfd1bc] bg-white px-2.5 py-1.5 text-sm text-[#2a1c13]"
              />
            </label>
            <label className="flex items-center gap-2 pt-5 text-xs font-medium text-[#4a3627]">
              <input
                type="checkbox"
                checked={isBinding}
                onChange={(e) => setIsBinding(e.target.checked)}
              />
              达标后具约束力
            </label>
            <label className="flex items-center gap-2 pt-5 text-xs font-medium text-[#4a3627]">
              <input
                type="checkbox"
                checked={allowMultiple}
                onChange={(e) => setAllowMultiple(e.target.checked)}
              />
              允许多选
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg px-4 py-1.5 text-xs text-[#745c49] hover:bg-[#efe5d6]"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-full bg-[#4f3422] px-4 py-1.5 text-xs font-semibold text-[#fbf5ec] hover:bg-[#3a2518] disabled:opacity-50"
            >
              {submitting ? "发布中..." : "正式公开投票"}
            </button>
          </div>
        </form>
      )}

      {!hasLoaded ? (
        <div className="wood-card h-52 animate-pulse rounded-2xl border" />
      ) : (
        <div className="space-y-4">
          {polls.map((poll) => (
            <article
              key={poll.id}
              className="wood-card rounded-2xl border p-5"
            >
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-semibold text-[#2a1c13]">
                    {poll.creator.displayName}
                  </span>
                  <RoleBadge role={poll.creator.role} />
                  {poll.isBinding ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#e6f2ea] px-2.5 py-0.5 font-medium text-[#245c3e] ring-1 ring-[#b8dcc4]">
                      <ShieldCheck className="h-3 w-3" />
                      具执行约束力
                    </span>
                  ) : (
                    <span className="rounded-full bg-[#ede3d2] px-2.5 py-0.5 font-medium text-[#68503e]">
                      民意征询
                    </span>
                  )}
                </div>
                <span className="text-xs text-[#8d7663]">
                  {poll.isClosed ? (
                    <span className="inline-flex items-center gap-1 font-medium text-[#5e4635]">
                      <Lock className="h-3.5 w-3.5" />
                      已截止
                    </span>
                  ) : (
                    `截止于 ${new Date(poll.endsAt).toLocaleDateString("zh-CN")}`
                  )}
                </span>
              </div>

              <h2 className="text-[16px] font-bold tracking-tight text-[#2a1c13]">
                {poll.title}
              </h2>
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#5c4636]">
                {poll.description}
              </p>

              {poll.ticket && (
                <Link
                  href={`/posts/${poll.ticket.post.id}`}
                  className="mt-3 flex items-center gap-1.5 rounded-xl border border-[#e3c6a0] bg-[#f7ebd9] px-3 py-2 text-xs text-[#7d4416] transition hover:bg-[#f2dfc3]"
                >
                  <Link2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    关联反映榜第 {poll.ticket.rank} 名 —{" "}
                    {poll.ticket.post.content}
                  </span>
                </Link>
              )}

              <div className="mt-4 space-y-2">
                {poll.options.map((opt) => {
                  const selected = poll.myOptionIds.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={poll.isClosed}
                      onClick={() => handleVote(poll, opt.id)}
                      className={`relative w-full overflow-hidden rounded-xl border p-3 text-left transition ${
                        selected
                          ? "border-[#5d3c26] bg-[#faf4ea] ring-1 ring-[#5d3c26]"
                          : "border-[#dfd1bc] bg-[#fffdf9] hover:border-[#b59777]"
                      } disabled:cursor-default`}
                    >
                      <div
                        className={`pointer-events-none absolute inset-y-0 left-0 transition-all ${
                          selected ? "bg-[#c78b4b]/25" : "bg-[#e7d8c1]/55"
                        }`}
                        style={{ width: `${opt.percent}%` }}
                      />
                      <div className="relative flex items-center justify-between gap-3">
                        <span className="flex items-center gap-2 text-sm font-medium text-[#2a1c13]">
                          {selected && (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#5d3c26]" />
                          )}
                          {opt.label}
                        </span>
                        <span className="shrink-0 font-mono text-xs font-semibold text-[#5e4635]">
                          {opt.percent}% ({opt.votesCount} 票)
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="wood-inset mt-4 rounded-xl border p-3 text-xs">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[#5e4635]">
                    <Users className="h-3.5 w-3.5 text-[#8d7663]" />
                    当前参与率 {poll.participationPercent}%（
                    {poll.uniqueVoterCount} / {poll.totalStudents} 认证学生）
                  </span>
                  <span
                    className={`font-semibold ${
                      poll.quorumReached ? "text-[#245c3e]" : "text-[#9c5319]"
                    }`}
                  >
                    法定门槛 {poll.quorumPercent}%{" "}
                    {poll.quorumReached ? "· 已达成" : "· 未达成"}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#e3d5c0]">
                  <div
                    className={`h-full rounded-full transition-all ${
                      poll.quorumReached ? "bg-[#2d6a4f]" : "bg-[#9a5b2c]"
                    }`}
                    style={{ width: `${poll.participationPercent}%` }}
                  />
                </div>
                <div className="mt-1.5 text-[11px] text-[#8d7663]">
                  {poll.myOptionIds.length > 0
                    ? "你已匿名投票；截止前点击其他选项可随时修改。"
                    : "匿名计票：系统禁止按个人反查具体投票选项。"}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
