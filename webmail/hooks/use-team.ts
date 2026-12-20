"use client";

// konbi: the people of the team, and the team's own task list (the group's calendar).
import { useEffect, useState } from "react";
import { useAuthStore } from "@/stores/auth-store";
import { usePolicyStore } from "@/stores/policy-store";
import { membersOf, type Member } from "@/lib/team-week";
import type { Calendar } from "@/lib/jmap/types";

export function useTeamMembers(): Member[] {
  const client = useAuthStore((s) => s.client);
  const hidden = usePolicyStore((s) => s.policy.directoryHiddenLocalparts);
  const [members, setMembers] = useState<Member[]>([]);
  useEffect(() => {
    if (!client?.listPrincipals) return;
    let live = true;
    void (async () => {
      try {
        const { principals } = await client.listPrincipals!();
        const shared = new Set((client.getSharedAccounts?.() ?? []).filter((a) => !a.isPrimary).map((a) => a.id));
        if (live) setMembers(membersOf(principals, shared, client.getUsername(), hidden ?? []));
      } catch { /* no list: nobody to give a task to */ }
    })();
    return () => { live = false; };
  }, [client, hidden]);
  return members;
}

export function useTeamList(calendars: Calendar[]): Calendar | undefined {
  const group = usePolicyStore((s) => s.policy.organisation?.calendars?.freeBusyGroup ?? "").toLowerCase();
  return group ? calendars.find((c) => c.isShared && !c.isCompany && c.accountName?.toLowerCase() === group) : undefined;
}
