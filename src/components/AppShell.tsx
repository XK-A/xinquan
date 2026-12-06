"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Flame,
  MessageSquare,
  Vote,
  CalendarDays,
  ShieldCheck,
  UserCircle2,
  LogOut,
  Landmark,
  ArrowUpRight,
} from "lucide-react";
import { useApp } from "./AppProvider";
import { RoleBadge } from "./RoleBadge";
import { prefetchApi } from "@/lib/clientCache";

const NAV_ITEMS = [
  {
    href: "/",
    label: "广场",
    fullLabel: "校园广场",
    icon: MessageSquare,
    prefetchUrl: "/api/posts?feed=latest",
  },
  {
    href: "/rankings",
    label: "双榜",
    fullLabel: "热榜与反映",
    icon: Flame,
    prefetchUrl: "/api/feedback/tickets",
  },
  {
    href: "/polls",
    label: "投票",
    fullLabel: "公开投票",
    icon: Vote,
    prefetchUrl: "/api/polls",
  },
  {
    href: "/events",
    label: "大事",
    fullLabel: "校园大事",
    icon: CalendarDays,
    prefetchUrl: "/api/events",
  },
  {
    href: "/transparency",
    label: "透明日志",
    fullLabel: "透明日志",
    icon: ShieldCheck,
    prefetchUrl: "/api/transparency-logs",
  },
  {
    href: "/me",
    label: "我的",
    fullLabel: "我的与认证",
    icon: UserCircle2,
    prefetchUrl: null,
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, config, unreadNotifications, logout } = useApp();

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  return (
    <div className="min-h-screen text-[#2b1d14]">
      {/* 移动端顶部栏：深胡桃木质纹理 */}
      <header className="wood-sidebar-grain sticky top-0 z-30 flex items-center justify-between border-b border-[#463124] px-4 py-3 text-[#f5ecdf] lg:hidden">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#c5823d] text-[#22150d]">
            <Landmark className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-[#f8f1e6]">
            {config?.siteName || "信权"}
          </span>
        </Link>
        <Link
          href="/transparency"
          onMouseEnter={() => prefetchApi("/api/transparency-logs")}
          className="inline-flex items-center gap-1 rounded-full border border-[#5c4232] bg-[#3d2a1e] px-2.5 py-1 text-xs font-medium text-[#ebd8bf]"
        >
          <ShieldCheck className="h-3.5 w-3.5 text-[#7cc297]" />
          透明日志
        </Link>
      </header>

      {/* 桌面端：紧贴最左侧的深胡桃木纹固定侧栏 */}
      <aside className="wood-sidebar-grain fixed inset-y-0 left-0 z-30 hidden w-60 flex-col justify-between border-r border-[#463124] px-3 py-5 text-[#efe4d4] lg:flex">
        <div>
          <Link
            href="/"
            className="mb-7 flex items-center gap-2.5 px-2.5 py-1 transition opacity-95 hover:opacity-100"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#d39552] to-[#a76228] text-[#22140c] shadow-sm">
              <Landmark className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-[15px] font-bold tracking-tight text-[#fbf5ec]">
                信权
              </div>
              <div className="text-[11px] font-medium text-[#b59c84]">
                {config?.campusName || "青梧大学"} · 公开透明治理
              </div>
            </div>
          </Link>

          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={true}
                  onMouseEnter={() => {
                    if (item.prefetchUrl) prefetchApi(item.prefetchUrl);
                  }}
                  className={`group relative flex items-center justify-between rounded-xl px-3 py-2.5 text-[14px] transition-colors ${
                    active
                      ? "bg-[#eadbc6] font-semibold text-[#2a1c13] shadow-xs"
                      : "font-medium text-[#d8c7b3] hover:bg-[#3f2c20] hover:text-[#fbf5ec]"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon
                      className={`h-[18px] w-[18px] ${
                        active
                          ? "text-[#7a461e]"
                          : "text-[#a9917b] group-hover:text-[#eadbc6]"
                      }`}
                    />
                    {item.fullLabel}
                  </span>
                  {item.href === "/me" && unreadNotifications > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        active
                          ? "bg-[#9e3522] text-white"
                          : "bg-[#d4572c] text-white"
                      }`}
                    >
                      {unreadNotifications}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* 左下角：用户卡片 */}
        <div className="space-y-3 border-t border-[#473326] pt-4">
          {user ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#4c372a] bg-[#3a281d]/85 p-2.5">
              <Link href="/me" className="flex min-w-0 items-center gap-2.5">
                <div
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ring-1 ring-[#d8c1a3]/30"
                  style={{ backgroundColor: user.avatarColor }}
                >
                  {user.displayName.slice(0, 1)}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="truncate text-[13px] font-semibold text-[#fbf5ec]">
                      {user.displayName}
                    </span>
                    <RoleBadge role={user.role} compact />
                  </div>
                  <div className="truncate text-[11px] text-[#b49b83]">
                    @{user.handle}
                  </div>
                </div>
              </Link>
              <button
                onClick={logout}
                title="退出登录"
                className="rounded-lg p-1.5 text-[#b49b83] transition hover:bg-[#4e3729] hover:text-[#fbf5ec]"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <Link
              href="/me"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#d29452] to-[#b46b2c] px-3.5 py-2.5 text-[13px] font-semibold text-[#23150c] shadow-xs transition hover:brightness-105"
            >
              <UserCircle2 className="h-4 w-4" />
              身份认证 / 登录
            </Link>
          )}
          <div className="px-2 text-[11px] text-[#9b826c]">
            AGPL-3.0 开源 · 阳光治理
          </div>
        </div>
      </aside>

      {/* 右侧主内容区 */}
      <div className="lg:pl-60">
        <main className="mx-auto w-full max-w-[740px] px-3.5 pb-24 pt-4 sm:px-6 lg:py-7 lg:pb-14">
          {!user && (
            <div className="wood-card mb-5 flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs text-[#6a5240]">
              <span>
                公开浏览模式 · 认证本校身份后可发帖、点赞、评论与参与投票
              </span>
              <Link
                href="/me"
                className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-[#6b3c1a] hover:text-[#442511]"
              >
                去认证
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* 移动端底部导航栏：浅橡木质感 */}
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[#d8c8b1] bg-[#faf4ea] lg:hidden">
        {NAV_ITEMS.filter((i) => i.href !== "/transparency").map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={true}
              className={`relative flex flex-col items-center justify-center py-2 text-[11px] font-medium ${
                active ? "text-[#3c2415] font-semibold" : "text-[#8a725e]"
              }`}
            >
              <Icon className="mb-0.5 h-5 w-5" />
              {item.label}
              {item.href === "/me" && unreadNotifications > 0 && (
                <span className="absolute right-4 top-1.5 h-2 w-2 rounded-full bg-[#c9411e]" />
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
