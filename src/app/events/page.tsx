"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CalendarDays, List, Pin, MapPin, PlusCircle } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { RoleBadge } from "@/components/RoleBadge";
import { fetchWithCache, invalidateCache } from "@/lib/clientCache";

interface CampusEventDTO {
  id: string;
  title: string;
  summary: string;
  content: string;
  category: "ANNOUNCEMENT" | "POLICY" | "CALENDAR" | "ACTIVITY" | string;
  eventDate: string;
  location: string;
  pinned: boolean;
  createdAt: string;
  author: { displayName: string; handle: string; role: string };
}

const CATEGORY_META: Record<string, { label: string; style: string }> = {
  ANNOUNCEMENT: {
    label: "重大通知",
    style: "bg-[#f3e4cf] text-[#7c4317] ring-1 ring-[#e1c6a0]",
  },
  POLICY: {
    label: "制度变动",
    style: "bg-[#efe5ec] text-[#6d385c] ring-1 ring-[#dcc4d5]",
  },
  CALENDAR: {
    label: "校历节点",
    style: "bg-[#f7e9cd] text-[#8a5114] ring-1 ring-[#e6cca0]",
  },
  ACTIVITY: {
    label: "全校活动",
    style: "bg-[#e5f0e8] text-[#245c3e] ring-1 ring-[#bedbc7]",
  },
};

export default function EventsPage() {
  const { user } = useApp();
  const [events, setEvents] = useState<CampusEventDTO[]>([]);
  const [category, setCategory] = useState<string>("");
  const [viewMode, setViewMode] = useState<"list" | "timeline">("list");
  const [hasLoaded, setHasLoaded] = useState(false);
  const [showCreate, setShowCreate] = useState(false);

  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [content, setContent] = useState("");
  const [newCategory, setNewCategory] = useState("ANNOUNCEMENT");
  const [eventDate, setEventDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [location, setLocation] = useState("");
  const [pinned, setPinned] = useState(false);

  const loadEvents = useCallback(
    async (force = false) => {
      const qs = category ? `?category=${category}` : "";
      await fetchWithCache<{ events: CampusEventDTO[] }>(
        `/api/events${qs}`,
        (data) => {
          setEvents(data.events || []);
          setHasLoaded(true);
        },
        { force }
      );
      setHasLoaded(true);
    },
    [category]
  );

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        summary,
        content,
        category: newCategory,
        eventDate,
        location,
        pinned,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "发布失败");
    } else {
      setShowCreate(false);
      setTitle("");
      setSummary("");
      setContent("");
      setLocation("");
      setPinned(false);
      invalidateCache("/api/events");
      await loadEvents(true);
    }
  }

  const groupedByMonth = events.reduce<Record<string, CampusEventDTO[]>>(
    (acc, ev) => {
      const d = new Date(ev.eventDate);
      const key = `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`;
      if (!acc[key]) acc[key] = [];
      acc[key].push(ev);
      return acc;
    },
    {}
  );

  return (
    <div className="space-y-4">
      <div className="wood-card overflow-hidden rounded-2xl border">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <h1 className="text-base font-bold tracking-tight text-[#2a1c13]">
              校园大事
            </h1>
            <p className="mt-0.5 text-xs text-[#7d6552]">
              校方重大公告、制度政策变动、校历节点与大型活动日程
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-full border border-[#dccbb2] bg-[#f6eee2] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium ${
                  viewMode === "list"
                    ? "bg-[#4f3422] text-[#fbf5ec]"
                    : "text-[#745c49] hover:text-[#2a1c13]"
                }`}
              >
                <List className="h-3.5 w-3.5" />
                公告流
              </button>
              <button
                type="button"
                onClick={() => setViewMode("timeline")}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium ${
                  viewMode === "timeline"
                    ? "bg-[#4f3422] text-[#fbf5ec]"
                    : "text-[#745c49] hover:text-[#2a1c13]"
                }`}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                日程表
              </button>
            </div>

            {user?.role === "OFFICIAL" && (
              <button
                type="button"
                onClick={() => setShowCreate((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full bg-[#4f3422] px-3.5 py-1.5 text-xs font-semibold text-[#fbf5ec] hover:bg-[#3a2518]"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                发布大事
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 border-t border-[#e6d9c5] bg-[#f5ede0]/70 px-5 py-2.5">
          <button
            type="button"
            onClick={() => setCategory("")}
            className={`rounded-full px-3 py-1 text-xs font-medium transition ${
              category === ""
                ? "bg-[#4f3422] text-[#fbf5ec]"
                : "text-[#745c49] hover:bg-[#e8dcc9] hover:text-[#2a1c13]"
            }`}
          >
            全部
          </button>
          {Object.entries(CATEGORY_META).map(([key, meta]) => (
            <button
              key={key}
              type="button"
              onClick={() => setCategory(key)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                category === key
                  ? "bg-[#4f3422] text-[#fbf5ec]"
                  : "text-[#745c49] hover:bg-[#e8dcc9] hover:text-[#2a1c13]"
              }`}
            >
              {meta.label}
            </button>
          ))}
        </div>
      </div>

      {showCreate && user?.role === "OFFICIAL" && (
        <form
          onSubmit={handleCreate}
          className="wood-card space-y-3 rounded-2xl border p-5"
        >
          <div className="text-sm font-bold text-[#2a1c13]">
            发布校方重大公告 / 校园日程
          </div>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="标题"
            className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
          />
          <input
            type="text"
            required
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="一句话摘要"
            className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
          />
          <textarea
            rows={4}
            required
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="详细正文..."
            className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="rounded-xl border border-[#dfd1bc] bg-white px-2.5 py-1.5 text-xs"
            >
              {Object.entries(CATEGORY_META).map(([k, m]) => (
                <option key={k} value={k}>
                  {m.label}
                </option>
              ))}
            </select>
            <input
              type="date"
              required
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="rounded-xl border border-[#dfd1bc] bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="地点（可选）"
              className="rounded-xl border border-[#dfd1bc] bg-white px-2.5 py-1.5 text-xs"
            />
            <label className="flex items-center gap-2 text-xs font-medium text-[#4a3627]">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
              />
              置顶公告
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg px-4 py-1.5 text-xs text-[#745c49]"
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded-full bg-[#4f3422] px-4 py-1.5 text-xs font-semibold text-[#fbf5ec]"
            >
              确认发布
            </button>
          </div>
        </form>
      )}

      {!hasLoaded ? (
        <div className="wood-card h-44 animate-pulse rounded-2xl border" />
      ) : viewMode === "list" ? (
        <div className="space-y-3">
          {events.map((ev) => {
            const meta =
              CATEGORY_META[ev.category] || CATEGORY_META.ANNOUNCEMENT;
            return (
              <article
                key={ev.id}
                className={`wood-card rounded-2xl border p-5 ${
                  ev.pinned ? "border-[#a87544]" : ""
                }`}
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {ev.pinned && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#4f3422] px-2.5 py-0.5 text-[11px] font-semibold text-[#fbf5ec]">
                        <Pin className="h-3 w-3" />
                        置顶
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${meta.style}`}
                    >
                      {meta.label}
                    </span>
                    <span className="text-xs font-medium text-[#745c49]">
                      {new Date(ev.eventDate).toLocaleDateString("zh-CN")}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 text-xs text-[#8d7663]">
                    <span>{ev.author.displayName}</span>
                    <RoleBadge role={ev.author.role} compact />
                  </div>
                </div>

                <h2 className="text-[16px] font-bold tracking-tight text-[#2a1c13]">
                  {ev.title}
                </h2>
                <p className="mt-1 text-xs text-[#745c49]">{ev.summary}</p>
                <p className="wood-inset mt-3 whitespace-pre-wrap rounded-xl border p-3.5 text-sm leading-relaxed text-[#463224]">
                  {ev.content}
                </p>
                {ev.location && (
                  <div className="mt-2.5 inline-flex items-center gap-1 text-xs text-[#8d7663]">
                    <MapPin className="h-3.5 w-3.5" />
                    {ev.location}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="space-y-5">
          {Object.entries(groupedByMonth).map(([month, items]) => (
            <section key={month} className="space-y-2.5">
              <h2 className="inline-block rounded-full bg-[#4f3422] px-3 py-1 text-xs font-semibold text-[#fbf5ec]">
                {month}
              </h2>
              <div className="space-y-2 border-l-2 border-[#d3bfa3] pl-4">
                {items.map((ev) => {
                  const meta =
                    CATEGORY_META[ev.category] || CATEGORY_META.ANNOUNCEMENT;
                  return (
                    <div
                      key={ev.id}
                      className="wood-card rounded-xl border p-4"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#4f3422]">
                          {new Date(ev.eventDate).toLocaleDateString("zh-CN")}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${meta.style}`}
                        >
                          {meta.label}
                        </span>
                        {ev.location && (
                          <span className="text-[#8d7663]">· {ev.location}</span>
                        )}
                      </div>
                      <div className="mt-1 text-sm font-semibold text-[#2a1c13]">
                        {ev.title}
                      </div>
                      <p className="mt-0.5 text-xs text-[#745c49]">
                        {ev.summary}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
