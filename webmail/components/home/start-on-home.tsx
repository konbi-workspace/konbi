"use client";

// konbi: "Open on Home": once per load of the webmail, and only for its bare address, so a
// link or a notification still goes where it says.
import { useEffect } from "react";
import { useRouter, usePathname } from "@/i18n/navigation";
import { useSettingsStore } from "@/stores/settings-store";
import { homeLayoutOf } from "@/lib/home/layout";

let done = false;

export function StartOnHome() {
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (done) return;
    done = true;
    if (pathname === "/" && !window.location.search && !window.location.hash && homeLayoutOf(useSettingsStore.getState().homeLayout).start) {
      router.replace("/home" as never);
    }
  }, [pathname, router]);
  return null;
}
