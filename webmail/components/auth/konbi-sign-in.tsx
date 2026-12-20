"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "next-intl";
import { AlertCircle, Loader2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { LoginFrame } from "@/components/auth/login-frame";
import { apiFetch } from "@/lib/browser-navigation";
import { useAuthStore } from "@/stores/auth-store";
import { autheliaSignOutUrl } from "@/lib/konbi/sign-out";

/** On the address Authelia sends back to: still unknown there means stop, not go again. */
const RETURNED = "from_authelia";

// konbi: kept here rather than in locales/, so upstream's files stay as they are.
const TEXT = {
  en: {
    busy: "Signing you in…",
    title: "Sign-in didn't work",
    refused: "Your account isn't allowed to open mail. Ask your administrator.",
    failed: "Your mailbox couldn't be opened. Try again in a moment.",
    retry: "Try again",
    other: "Sign out",
  },
  fr: {
    busy: "Connexion en cours…",
    title: "La connexion n'a pas abouti",
    refused: "Votre compte n'a pas accès à la messagerie. Contactez votre administrateur.",
    failed: "Impossible d'ouvrir votre boîte pour l'instant. Réessayez dans un moment.",
    retry: "Réessayer",
    other: "Se déconnecter",
  },
};

/**
 * konbi: the login page when Authelia is the sign-in. It opens the mailbox of
 * whoever is signed in there, and otherwise goes to Authelia's page, which
 * comes back here. After a sign-out it ends the Authelia session first. The
 * page around it leaves for the mailbox once the sign-in is done.
 */
export function KonbiSignIn({ autheliaUrl, signedOut }: { autheliaUrl: string; signedOut: () => boolean }) {
  const text = useLocale().startsWith("fr") ? TEXT.fr : TEXT.en;
  const login = useAuthStore((s) => s.login);
  const [problem, setProblem] = useState<"refused" | "failed" | null>(null);
  const started = useRef(false);

  const signOut = useCallback(() => {
    window.location.replace(autheliaSignOutUrl(autheliaUrl));
  }, [autheliaUrl]);

  const signIn = useCallback(async (asked: boolean) => {
    setProblem(null);
    try {
      const res = await apiFetch("/api/auth/konbi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (res.status === 401) {
        // Just back from Authelia and still unknown: stop rather than loop.
        if (!asked && new URLSearchParams(window.location.search).has(RETURNED)) return setProblem("failed");
        const back = `${window.location.origin}${window.location.pathname}?${RETURNED}=1`;
        window.location.replace(`${autheliaUrl}/?rd=${encodeURIComponent(back)}&rm=GET`);
        return;
      }
      if (!res.ok) return setProblem(res.status === 403 ? "refused" : "failed");
      const { serverUrl, username, password } = await res.json();
      if (!(await login(serverUrl, username, password, undefined, true))) setProblem("failed");
    } catch {
      setProblem("failed");
    }
  }, [autheliaUrl, login]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (signedOut()) signOut();
    else void signIn(false);
  }, [signedOut, signOut, signIn]);

  return (
    <LoginFrame cardClassName="p-8 text-center">
      {problem ? (
        <div role="alert" data-testid="konbi-sign-in-problem">
          <AlertCircle className="mx-auto mb-4 h-8 w-8 text-destructive" aria-hidden="true" />
          <h1 className="mb-2 text-xl font-semibold text-foreground">{text.title}</h1>
          <p className="mb-6 text-sm leading-relaxed text-muted-foreground">{text[problem]}</p>
          <div className="flex justify-center gap-2">
            <Button onClick={() => void signIn(true)}>{text.retry}</Button>
            <Button variant="outline" onClick={signOut}>{text.other}</Button>
          </div>
        </div>
      ) : (
        <div role="status" data-testid="konbi-sign-in">
          <Loader2 className="mx-auto mb-4 h-8 w-8 animate-spin text-muted-foreground" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">{text.busy}</p>
        </div>
      )}
    </LoginFrame>
  );
}
