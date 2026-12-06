"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  KeyRound,
  Mail,
  IdCard,
  Ticket,
  MessageSquareHeart,
  Bell,
  Settings,
  LogOut,
  Check,
  X,
  Sparkles,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { RoleBadge } from "@/components/RoleBadge";
import { invalidateCache } from "@/lib/clientCache";

interface WechatReqDTO {
  id: string;
  message: string;
  status: string;
  createdAt: string;
  peer: { id: string; handle: string; displayName: string; avatarColor: string };
  revealedWechatId: string | null;
}

interface NotificationDTO {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string;
  read: boolean;
  createdAt: string;
}

const DEMO_ACCOUNTS = [
  {
    label: "认证学生 · 林间夜猫",
    handle: "midnight_cat",
    pass: "student123",
    desc: "发帖、提交反映榜、点赞评论、投票与交换微信",
  },
  {
    label: "认证学生 · 自习室猫头鹰",
    handle: "library_owl",
    pass: "student123",
    desc: "收件箱内有待处理的交换微信请求可测试解锁",
  },
  {
    label: "校方官方 · 校务公开办",
    handle: "campus_office",
    pass: "official123",
    desc: "回应反映榜必答事项、发起投票、发布校园大事",
  },
  {
    label: "站点管理员 · 站务治理",
    handle: "agora_steward",
    pass: "admin123",
    desc: "透明删帖、合规实名溯源、审核学生证与参数配置",
  },
];

export default function MePage() {
  const { user, config, refreshSession, logout } = useApp();

  const [authTab, setAuthTab] = useState<"login" | "email" | "invite" | "card">(
    "login"
  );
  const [loginHandle, setLoginHandle] = useState("");
  const [loginPass, setLoginPass] = useState("");
  const [authMsg, setAuthMsg] = useState("");

  const [regEmail, setRegEmail] = useState("");
  const [regCode, setRegCode] = useState("");
  const [devCodeHint, setDevCodeHint] = useState("");
  const [regHandle, setRegHandle] = useState("");
  const [regDisplay, setRegDisplay] = useState("");
  const [regPass, setRegPass] = useState("");

  const [inviteCode, setInviteCode] = useState("AGORA-2026-DEMO1");

  const [studentId, setStudentId] = useState("");
  const [cardNote, setCardNote] = useState("");
  const [cardImageData, setCardImageData] = useState("");

  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [wechatId, setWechatId] = useState("");
  const [allowWechat, setAllowWechat] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");

  const [incomingWechat, setIncomingWechat] = useState<WechatReqDTO[]>([]);
  const [outgoingWechat, setOutgoingWechat] = useState<WechatReqDTO[]>([]);
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);

  const [cfgLikeWeight, setCfgLikeWeight] = useState(10);
  const [cfgViewWeight, setCfgViewWeight] = useState(1);
  const [cfgGravity, setCfgGravity] = useState(1.5);
  const [cfgTopN, setCfgTopN] = useState(10);
  const [cfgSlaDays, setCfgSlaDays] = useState(7);
  const [cfgReason, setCfgReason] = useState("");

  const loadPersonalData = useCallback(async () => {
    if (!user) return;
    const [wxRes, notifRes] = await Promise.all([
      fetch("/api/wechat-requests", { cache: "no-store" }),
      fetch("/api/notifications", { cache: "no-store" }),
    ]);
    if (wxRes.ok) {
      const d = await wxRes.json();
      setIncomingWechat(d.incoming || []);
      setOutgoingWechat(d.outgoing || []);
    }
    if (notifRes.ok) {
      const d = await notifRes.json();
      setNotifications(d.notifications || []);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setBio(user.bio);
      setAllowWechat(user.allowWechatExchange);
      loadPersonalData();
    }
    if (config) {
      setCfgLikeWeight(config.likeWeight);
      setCfgViewWeight(config.viewWeight);
      setCfgGravity(config.gravity);
      setCfgTopN(config.feedbackTopN);
      setCfgSlaDays(config.responseSlaDays);
    }
  }, [user, config, loadPersonalData]);

  async function doLogin(handle: string, password: string) {
    setAuthMsg("");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ handle, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAuthMsg(data.error || "登录失败");
    } else {
      invalidateCache();
      await refreshSession();
    }
  }

  async function handleSendEmailCode() {
    setAuthMsg("");
    setDevCodeHint("");
    const res = await fetch("/api/auth/register/email/send-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: regEmail }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAuthMsg(data.error || "发送失败");
    } else {
      setAuthMsg(data.message);
      if (data.devCode) {
        setDevCodeHint(data.devCode);
        setRegCode(data.devCode);
      }
    }
  }

  async function handleRegisterEmail(e: React.FormEvent) {
    e.preventDefault();
    setAuthMsg("");
    const res = await fetch("/api/auth/register/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: regEmail,
        code: regCode,
        handle: regHandle,
        displayName: regDisplay,
        password: regPass,
      }),
    });
    const data = await res.json();
    if (!res.ok) setAuthMsg(data.error || "注册失败");
    else {
      invalidateCache();
      await refreshSession();
    }
  }

  async function handleRegisterInvite(e: React.FormEvent) {
    e.preventDefault();
    setAuthMsg("");
    const res = await fetch("/api/auth/register/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        inviteCode,
        handle: regHandle,
        displayName: regDisplay,
        password: regPass,
      }),
    });
    const data = await res.json();
    if (!res.ok) setAuthMsg(data.error || "注册失败");
    else {
      invalidateCache();
      await refreshSession();
    }
  }

  async function handleRegisterCard(e: React.FormEvent) {
    e.preventDefault();
    setAuthMsg("");
    const res = await fetch("/api/auth/register/card", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        studentId,
        handle: regHandle,
        displayName: regDisplay,
        password: regPass,
        note: cardNote,
        cardImageData: cardImageData || undefined,
      }),
    });
    const data = await res.json();
    setAuthMsg(data.message || data.error || "已提交");
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaveMsg("");
    const res = await fetch("/api/users/me/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        displayName,
        bio,
        allowWechatExchange: allowWechat,
        ...(wechatId.trim() ? { wechatId: wechatId.trim() } : {}),
      }),
    });
    if (res.ok) {
      setSaveMsg("设置已保存（微信号已独立加密存储）");
      setWechatId("");
      await refreshSession();
    }
  }

  async function handleWechatDecision(
    id: string,
    decision: "ACCEPTED" | "REJECTED"
  ) {
    const res = await fetch(`/api/wechat-requests/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision }),
    });
    if (res.ok) {
      await loadPersonalData();
      await refreshSession();
    }
  }

  async function handleMarkAllRead() {
    await fetch("/api/notifications", { method: "PATCH" });
    await loadPersonalData();
    await refreshSession();
  }

  async function handleSaveGovConfig(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/config", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        likeWeight: cfgLikeWeight,
        viewWeight: cfgViewWeight,
        gravity: cfgGravity,
        feedbackTopN: cfgTopN,
        responseSlaDays: cfgSlaDays,
        reason: cfgReason,
      }),
    });
    const data = await res.json();
    if (!res.ok) alert(data.error || "更新失败");
    else {
      alert("治理参数已更新并写入《站务透明度日志》！");
      setCfgReason("");
      invalidateCache();
      await refreshSession();
    }
  }

  if (!user) {
    return (
      <div className="space-y-4">
        <section className="wood-card rounded-2xl border p-5">
          <div className="mb-3 flex items-center gap-1.5 text-sm font-bold text-[#2a1c13]">
            <Sparkles className="h-4 w-4 text-[#c76a1d]" />
            本地演示一键体验
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.handle}
                type="button"
                onClick={() => doLogin(acc.handle, acc.pass)}
                className="wood-inset rounded-xl border p-3 text-left transition hover:border-[#7a4b26] hover:bg-[#fffdf9]"
              >
                <div className="text-xs font-semibold text-[#2a1c13]">
                  {acc.label}
                </div>
                <div className="mt-0.5 text-[11px] text-[#745c49]">
                  {acc.desc}
                </div>
              </button>
            ))}
          </div>
        </section>

        <section className="wood-card overflow-hidden rounded-2xl border">
          <div className="flex flex-wrap border-b border-[#e6d9c5] px-2">
            {[
              { id: "login" as const, label: "用户名登录", icon: KeyRound, show: true },
              {
                id: "email" as const,
                label: "校园邮箱",
                icon: Mail,
                show: config?.enableEmailVerify ?? true,
              },
              {
                id: "invite" as const,
                label: "邀请码",
                icon: Ticket,
                show: config?.enableInviteVerify ?? true,
              },
              {
                id: "card" as const,
                label: "学生证审核",
                icon: IdCard,
                show: config?.enableCardVerify ?? true,
              },
            ]
              .filter((t) => t.show)
              .map((tab) => {
                const Icon = tab.icon;
                const active = authTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setAuthTab(tab.id);
                      setAuthMsg("");
                    }}
                    className={`relative inline-flex items-center gap-1.5 px-4 py-3 text-xs transition ${
                      active
                        ? "font-semibold text-[#2a1c13]"
                        : "font-medium text-[#8d7663] hover:text-[#4e3422]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                    {active && (
                      <span className="absolute inset-x-3 bottom-0 h-[2.5px] rounded-full bg-[#4f3422]" />
                    )}
                  </button>
                );
              })}
          </div>

          <div className="p-5">
            {authMsg && (
              <div className="mb-3 rounded-xl bg-[#f8e7cf] px-3.5 py-2 text-xs text-[#8d4712]">
                {authMsg}
              </div>
            )}

            {authTab === "login" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  doLogin(loginHandle, loginPass);
                }}
                className="space-y-3"
              >
                <input
                  type="text"
                  required
                  value={loginHandle}
                  onChange={(e) => setLoginHandle(e.target.value)}
                  placeholder="用户名（如 midnight_cat）"
                  className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2.5 text-sm focus:border-[#9a5b2c] focus:outline-none"
                />
                <input
                  type="password"
                  required
                  value={loginPass}
                  onChange={(e) => setLoginPass(e.target.value)}
                  placeholder="密码"
                  className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2.5 text-sm focus:border-[#9a5b2c] focus:outline-none"
                />
                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#4f3422] py-2.5 text-sm font-semibold text-[#fbf5ec] transition hover:bg-[#3a2518]"
                >
                  登录信权
                </button>
              </form>
            )}

            {authTab === "email" && (
              <form onSubmit={handleRegisterEmail} className="space-y-3">
                <div className="text-xs text-[#745c49]">
                  允许后缀：
                  {(config?.allowedEmailDomains || ["edu.cn"]).join("、")}
                  （验证后邮箱仅加密存于底层隔离表，前台仅展示用户名与昵称）
                </div>
                <div className="flex gap-2">
                  <input
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="例如 20260001@stu.qingwu.edu.cn"
                    className="flex-1 rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={handleSendEmailCode}
                    className="shrink-0 rounded-xl bg-[#4f3422] px-3.5 py-2 text-xs font-semibold text-[#fbf5ec]"
                  >
                    获取验证码
                  </button>
                </div>
                {devCodeHint && (
                  <div className="rounded-lg bg-[#e6f2ea] px-3 py-1.5 text-xs font-semibold text-[#245c3e]">
                    本地演示验证码：{devCodeHint}（已自动填入）
                  </div>
                )}
                <input
                  type="text"
                  required
                  value={regCode}
                  onChange={(e) => setRegCode(e.target.value)}
                  placeholder="6 位邮箱验证码"
                  className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
                />
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    value={regHandle}
                    onChange={(e) => setRegHandle(e.target.value)}
                    placeholder="自选用户名（字母/数字）"
                    className="rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
                  />
                  <input
                    type="text"
                    required
                    value={regDisplay}
                    onChange={(e) => setRegDisplay(e.target.value)}
                    placeholder="显示昵称"
                    className="rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
                  />
                </div>
                <input
                  type="password"
                  required
                  value={regPass}
                  onChange={(e) => setRegPass(e.target.value)}
                  placeholder="设置密码（至少 6 位）"
                  className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#4f3422] py-2.5 text-sm font-semibold text-[#fbf5ec] hover:bg-[#3a2518]"
                >
                  完成学生认证并注册
                </button>
              </form>
            )}

            {authTab === "invite" && (
              <form onSubmit={handleRegisterInvite} className="space-y-3">
                <div className="text-xs text-[#745c49]">
                  演示可用一次性邀请码：
                  <code className="font-mono font-semibold text-[#3a2518]">
                    AGORA-2026-DEMO1
                  </code>
                </div>
                <input
                  type="text"
                  required
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="一次性邀请码"
                  className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 font-mono text-sm"
                />
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    value={regHandle}
                    onChange={(e) => setRegHandle(e.target.value)}
                    placeholder="自选用户名"
                    className="rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
                  />
                  <input
                    type="text"
                    required
                    value={regDisplay}
                    onChange={(e) => setRegDisplay(e.target.value)}
                    placeholder="显示昵称"
                    className="rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
                  />
                </div>
                <input
                  type="password"
                  required
                  value={regPass}
                  onChange={(e) => setRegPass(e.target.value)}
                  placeholder="设置密码（至少 6 位）"
                  className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#4f3422] py-2.5 text-sm font-semibold text-[#fbf5ec] hover:bg-[#3a2518]"
                >
                  使用邀请码注册
                </button>
              </form>
            )}

            {authTab === "card" && (
              <form onSubmit={handleRegisterCard} className="space-y-3">
                <div className="text-xs text-[#745c49]">
                  上传学生证/学信网截图，过审后自动永久删除原图。
                </div>
                <input
                  type="text"
                  required
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  placeholder="学号（仅加密存于隔离库）"
                  className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
                />
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    value={regHandle}
                    onChange={(e) => setRegHandle(e.target.value)}
                    placeholder="自选用户名"
                    className="rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
                  />
                  <input
                    type="text"
                    required
                    value={regDisplay}
                    onChange={(e) => setRegDisplay(e.target.value)}
                    placeholder="显示昵称"
                    className="rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
                  />
                </div>
                <input
                  type="password"
                  required
                  value={regPass}
                  onChange={(e) => setRegPass(e.target.value)}
                  placeholder="设置密码（至少 6 位）"
                  className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
                />
                <input
                  type="text"
                  value={cardNote}
                  onChange={(e) => setCardNote(e.target.value)}
                  placeholder="学院/年级补充说明（可选）"
                  className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-sm"
                />
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () =>
                      setCardImageData(String(reader.result || ""));
                    reader.readAsDataURL(file);
                  }}
                  className="block w-full text-xs text-[#745c49]"
                />
                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#4f3422] py-2.5 text-sm font-semibold text-[#fbf5ec] hover:bg-[#3a2518]"
                >
                  提交学生证审核
                </button>
              </form>
            )}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <section className="wood-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-5">
        <div className="flex items-center gap-3.5">
          <div
            className="flex h-12 w-12 items-center justify-center rounded-full text-lg font-bold text-white ring-2 ring-[#e8dcc9]"
            style={{ backgroundColor: user.avatarColor }}
          >
            {user.displayName.slice(0, 1)}
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-base font-bold text-[#2a1c13]">
                {user.displayName}
              </h1>
              <RoleBadge role={user.role} />
            </div>
            <div className="text-xs text-[#8d7663]">
              @{user.handle} · 仅展示用户名，真实学籍已加密隔离
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            invalidateCache();
            logout();
          }}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#d8c7af] px-3.5 py-1.5 text-xs font-medium text-[#5e4635] transition hover:bg-[#efe5d5]"
        >
          <LogOut className="h-3.5 w-3.5" />
          切换账号
        </button>
      </section>

      <section className="wood-card rounded-2xl border p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-bold text-[#2a1c13]">
            <Bell className="h-4 w-4 text-[#8d7663]" />
            站内通知（{notifications.filter((n) => !n.read).length} 未读）
          </h2>
          {notifications.some((n) => !n.read) && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="text-xs font-medium text-[#7a451f] hover:underline"
            >
              全部标为已读
            </button>
          )}
        </div>
        {notifications.length === 0 ? (
          <p className="text-xs text-[#9b8471]">暂无通知</p>
        ) : (
          <div className="space-y-2">
            {notifications.slice(0, 8).map((n) => (
              <Link
                key={n.id}
                href={n.link || "/"}
                className={`block rounded-xl border p-3 text-xs transition ${
                  n.read
                    ? "border-[#ece1cf] bg-[#f8f2e8] text-[#745c49]"
                    : "border-[#c7a882] bg-[#fffdf9] text-[#2a1c13]"
                }`}
              >
                <div className="font-semibold">{n.title}</div>
                <div className="mt-0.5 text-[#745c49]">{n.body}</div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {user.role === "STUDENT" && (
        <section className="wood-card space-y-4 rounded-2xl border p-5">
          <h2 className="flex items-center gap-2 text-sm font-bold text-[#2a1c13]">
            <MessageSquareHeart className="h-4 w-4 text-[#2d6a4f]" />
            用户名资料与双向交换微信设置
          </h2>

          <form onSubmit={handleSaveSettings} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-[#745c49]">
                显示昵称
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#dfd1bc] bg-white px-3 py-2 text-sm text-[#2a1c13]"
                />
              </label>
              <label className="text-xs text-[#745c49]">
                微信号（{user.hasWechatConfigured ? "已加密保存，留空不修改" : "未填写"}）
                <input
                  type="text"
                  value={wechatId}
                  onChange={(e) => setWechatId(e.target.value)}
                  placeholder="双方同意后才可见"
                  className="mt-1 w-full rounded-xl border border-[#dfd1bc] bg-white px-3 py-2 text-sm text-[#2a1c13]"
                />
              </label>
            </div>
            <input
              type="text"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="一句话简介..."
              className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3 py-2 text-sm"
            />
            <label className="flex items-center gap-2 text-xs text-[#5e4635]">
              <input
                type="checkbox"
                checked={allowWechat}
                onChange={(e) => setAllowWechat(e.target.checked)}
              />
              允许本校认证同学向我发起交换微信请求（默认关闭）
            </label>
            {saveMsg && (
              <div className="text-xs text-[#245c3e]">{saveMsg}</div>
            )}
            <button
              type="submit"
              className="rounded-full bg-[#4f3422] px-4 py-2 text-xs font-semibold text-[#fbf5ec] hover:bg-[#3a2518]"
            >
              保存设置
            </button>
          </form>

          <div className="border-t border-[#ebe0ce] pt-3">
            <div className="mb-2 text-xs font-semibold text-[#5e4635]">
              收到的交换请求（{incomingWechat.length}）
            </div>
            {incomingWechat.length === 0 ? (
              <p className="text-xs text-[#9b8471]">暂无收到的请求</p>
            ) : (
              <div className="space-y-2">
                {incomingWechat.map((r) => (
                  <div
                    key={r.id}
                    className="wood-inset flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[#2a1c13]">
                        {r.peer.displayName} (@{r.peer.handle})
                      </div>
                      <div className="mt-0.5 text-[#745c49]">
                        附言：{r.message}
                      </div>
                      {r.status === "ACCEPTED" && r.revealedWechatId && (
                        <div className="mt-1 inline-block rounded bg-[#e6f2ea] px-2 py-0.5 font-mono font-semibold text-[#1e4e34]">
                          对方微信号：{r.revealedWechatId}
                        </div>
                      )}
                    </div>
                    {r.status === "PENDING" ? (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleWechatDecision(r.id, "ACCEPTED")}
                          className="inline-flex items-center gap-1 rounded-full bg-[#2d6a4f] px-3 py-1 font-semibold text-white"
                        >
                          <Check className="h-3.5 w-3.5" />
                          同意
                        </button>
                        <button
                          type="button"
                          onClick={() => handleWechatDecision(r.id, "REJECTED")}
                          className="inline-flex items-center gap-1 rounded-full border border-[#d8c7af] bg-white px-3 py-1 text-[#5e4635]"
                        >
                          <X className="h-3.5 w-3.5" />
                          婉拒
                        </button>
                      </div>
                    ) : (
                      <span className="text-[#8d7663]">
                        {r.status === "ACCEPTED" ? "已同意" : "已婉拒"}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {outgoingWechat.length > 0 && (
            <div className="border-t border-[#ebe0ce] pt-3">
              <div className="mb-2 text-xs font-semibold text-[#5e4635]">
                我发起的请求（{outgoingWechat.length}）
              </div>
              <div className="space-y-2">
                {outgoingWechat.map((r) => (
                  <div
                    key={r.id}
                    className="wood-inset rounded-xl border p-3 text-xs"
                  >
                    <div className="flex justify-between">
                      <span className="font-semibold text-[#38261a]">
                        发给 {r.peer.displayName} (@{r.peer.handle})
                      </span>
                      <span className="text-[#8d7663]">
                        {r.status === "PENDING"
                          ? "待对方同意"
                          : r.status === "ACCEPTED"
                            ? "已同意"
                            : "已婉拒"}
                      </span>
                    </div>
                    {r.status === "ACCEPTED" && r.revealedWechatId && (
                      <div className="mt-1 inline-block rounded bg-[#e6f2ea] px-2 py-0.5 font-mono font-semibold text-[#1e4e34]">
                        对方微信号：{r.revealedWechatId}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {user.role === "ADMIN" && (
        <form
          onSubmit={handleSaveGovConfig}
          className="wood-card space-y-3 rounded-2xl border p-5"
        >
          <h2 className="flex items-center gap-2 text-sm font-bold text-[#2a1c13]">
            <Settings className="h-4 w-4 text-[#8d7663]" />
            治理与榜单参数配置（修改自动记入公开日志）
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <label className="text-xs text-[#745c49]">
              点赞权重
              <input
                type="number"
                value={cfgLikeWeight}
                onChange={(e) => setCfgLikeWeight(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#dfd1bc] bg-white px-2.5 py-1.5 text-sm text-[#2a1c13]"
              />
            </label>
            <label className="text-xs text-[#745c49]">
              点击权重
              <input
                type="number"
                step="0.5"
                value={cfgViewWeight}
                onChange={(e) => setCfgViewWeight(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#dfd1bc] bg-white px-2.5 py-1.5 text-sm text-[#2a1c13]"
              />
            </label>
            <label className="text-xs text-[#745c49]">
              热榜衰减
              <input
                type="number"
                step="0.1"
                value={cfgGravity}
                onChange={(e) => setCfgGravity(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#dfd1bc] bg-white px-2.5 py-1.5 text-sm text-[#2a1c13]"
              />
            </label>
            <label className="text-xs text-[#745c49]">
              周结前 N 名
              <input
                type="number"
                value={cfgTopN}
                onChange={(e) => setCfgTopN(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#dfd1bc] bg-white px-2.5 py-1.5 text-sm text-[#2a1c13]"
              />
            </label>
            <label className="text-xs text-[#745c49]">
              回应期限(天)
              <input
                type="number"
                value={cfgSlaDays}
                onChange={(e) => setCfgSlaDays(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#dfd1bc] bg-white px-2.5 py-1.5 text-sm text-[#2a1c13]"
              />
            </label>
          </div>
          <input
            type="text"
            required
            value={cfgReason}
            onChange={(e) => setCfgReason(e.target.value)}
            placeholder="必填：本次调整参数的公开理由（至少 6 字）"
            className="w-full rounded-xl border border-[#dfd1bc] bg-white px-3.5 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-full bg-[#4f3422] px-4 py-2 text-xs font-semibold text-[#fbf5ec] hover:bg-[#3a2518]"
          >
            保存并公示
          </button>
        </form>
      )}
    </div>
  );
}
