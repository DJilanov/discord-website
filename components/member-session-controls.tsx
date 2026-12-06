"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { MEMBER_SESSION_REFRESH_INTERVAL_MS } from "@/lib/member-session-policy";

interface MemberSessionControlsProps {
  signOutAction: () => Promise<void>;
}

export function MemberSessionControls({
  signOutAction,
}: MemberSessionControlsProps): React.JSX.Element {
  const router = useRouter();
  const stopRefresh = useRef<() => void>(() => {});

  useEffect(() => {
    let active = true;
    let nextAttemptAt = 0;
    let request: AbortController | null = null;

    async function refresh(): Promise<void> {
      if (
        !active ||
        request ||
        document.visibilityState !== "visible" ||
        Date.now() < nextAttemptAt
      )
        return;
      const controller = new AbortController();
      request = controller;
      nextAttemptAt = Date.now() + 60000;
      const timeout = window.setTimeout(() => controller.abort(), 10000);
      try {
        // Server Component reads cannot deliver Auth.js's renewed cookie.
        const response = await fetch("/api/community/auth/session", {
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: controller.signal,
        });
        if (!active || !response.ok) return;
        const session: unknown = await response.json();
        if (!active) return;
        nextAttemptAt = Date.now() + MEMBER_SESSION_REFRESH_INTERVAL_MS;
        if (
          !session ||
          typeof session !== "object" ||
          !("user" in session) ||
          !session.user ||
          typeof session.user !== "object" ||
          !("id" in session.user) ||
          typeof session.user.id !== "string" ||
          !session.user.id
        )
          router.refresh();
      } catch {
        // Offline/transient failures retry after a minute without sending people
        // through OAuth or discarding their existing session.
      } finally {
        window.clearTimeout(timeout);
        request = null;
      }
    }
    const check = (): void => {
      void refresh();
    };
    const interval = window.setInterval(check, 60000);
    const stop = (): void => {
      active = false;
      request?.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
    stopRefresh.current = stop;
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    check();
    return stop;
  }, [router]);

  return (
    <form action={signOutAction} onSubmit={() => stopRefresh.current()}>
      <button className="button secondary">Sign out</button>
    </form>
  );
}
