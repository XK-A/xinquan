"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export interface SessionUser {
  id: string;
  handle: string;
  displayName: string;
  bio: string;
  avatarColor: string;
  role: "STUDENT" | "OFFICIAL" | "ADMIN" | string;
  status: string;
  allowWechatExchange: boolean;
  hasWechatConfigured: boolean;
}

export interface SiteConfigDTO {
  siteName: string;
  campusName: string;
  allowedEmailDomains: string[];
  enableEmailVerify: boolean;
  enableCardVerify: boolean;
  enableInviteVerify: boolean;
  likeWeight: number;
  viewWeight: number;
  gravity: number;
  feedbackTopN: number;
  responseSlaDays: number;
}

interface AppContextValue {
  user: SessionUser | null;
  config: SiteConfigDTO | null;
  unreadNotifications: number;
  loading: boolean;
  refreshSession: () => Promise<void>;
  logout: () => Promise<void>;
}

const AppContext = createContext<AppContextValue>({
  user: null,
  config: null,
  unreadNotifications: 0,
  loading: true,
  refreshSession: async () => {},
  logout: async () => {},
});

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [config, setConfig] = useState<SiteConfigDTO | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setUser(data.user ?? null);
        setConfig(data.config ?? null);
        setUnreadNotifications(data.unreadNotifications ?? 0);
      }
    } catch (err) {
      console.error("Failed to fetch session", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setUnreadNotifications(0);
    await refreshSession();
  }, [refreshSession]);

  return (
    <AppContext.Provider
      value={{
        user,
        config,
        unreadNotifications,
        loading,
        refreshSession,
        logout,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  return useContext(AppContext);
}
