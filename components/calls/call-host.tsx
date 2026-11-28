"use client";

// konbi: the webmail's calls (bulwark-chatto SPEC 10, change K2). Mounted above every
// app, so a call goes on while the person moves between them: the question before
// joining, the bar, the pictures and the device settings. Present only while the
// server names a call server (CHAT_CALLS_URL).

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { configureCalls, endCall, leaveByPlugin, useCallStore } from "@/lib/calls/controller";
import { useAccountStore } from "@/stores/account-store";
import { useAuthStore } from "@/stores/auth-store";
import { usePluginStore } from "@/stores/plugin-store";
import { toast } from "@/stores/toast-store";
import { CallBar } from "./call-bar";
import { CallQuestion } from "./call-question";
import { CallSettings } from "./call-settings";
import { CallStage } from "./call-stage";

/** Ends the call when its reason to exist goes: the sign-in, the account, the plugin. */
function useCallGuards() {
  useEffect(() => {
    const account = () => useAccountStore.getState().activeAccountId;
    let current = account();
    const stops = [
      useAccountStore.subscribe(() => {
        if (account() === current) return;
        current = account();
        endCall("left");
      }),
      useAuthStore.subscribe((auth, before) => {
        if (before.isAuthenticated && !auth.isAuthenticated) endCall("left");
      }),
      usePluginStore.subscribe((plugins) => {
        const { call, question } = useCallStore.getState();
        for (const id of new Set([call?.plugin.id, question?.plugin.id])) {
          if (id && !plugins.plugins.some((p) => p.id === id && p.enabled)) leaveByPlugin(id);
        }
      }),
    ];
    return () => {
      stops.forEach((stop) => stop());
      // The app is going away (signed out, locked): so is the microphone.
      endCall("left");
    };
  }, []);
}

/** The screen stays awake during a call, where the browser allows it. */
function useAwake(active: boolean) {
  useEffect(() => {
    if (!active || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    let lock: { release: () => Promise<void> } | null = null;
    let done = false;
    const take = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then((taken) => {
        if (done) void taken.release();
        else lock = taken;
      }).catch(() => {});
    };
    take();
    document.addEventListener("visibilitychange", take);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", take);
      void lock?.release().catch(() => {});
    };
  }, [active]);
}

function useCallMessages() {
  const t = useTranslations("calls");
  const ended = useCallStore((s) => s.ended);
  const problem = useCallStore((s) => s.problem);
  useEffect(() => {
    if (!ended) return;
    if (ended.reason === "removed") toast.info(t("ended_removed"), ended.title);
    if (ended.reason === "elsewhere") toast.info(t("ended_elsewhere"), ended.title);
    if (ended.reason === "closed") toast.info(t("ended_closed"), ended.title);
    if (ended.reason === "disconnected") toast.error(t("ended_lost"), ended.title);
    if (ended.reason === "failed") toast.error(t("failed"), ended.title);
  }, [ended, t]);
  useEffect(() => {
    if (!problem) return;
    const { source, problem: what } = problem;
    toast.error(t(what === "missing" && source !== "screen" ? `missing_${source}` : `blocked_${source}`));
  }, [problem, t]);
}

function Calls() {
  useCallGuards();
  useAwake(useCallStore((s) => s.call?.status === "connected"));
  useCallMessages();
  return (
    <>
      <CallBar />
      <CallStage />
      <CallQuestion />
      <CallSettings />
    </>
  );
}

export function CallHost({ url }: { url: string | null }) {
  useEffect(() => {
    configureCalls(url);
  }, [url]);
  return url ? <Calls /> : null;
}
