// konbi: the team's week (components/calendar/team-week.tsx). Who is in it, and what of each
// one's week falls on which day.
import type { BusyPeriod, Principal } from "@/lib/jmap/types";

export interface Member { id: string; name: string; email: string; me: boolean; shared: boolean }

export interface Slot { from: Date; to: Date; allDay: boolean; title: string | null }

/** People, never groups or hidden service accounts; oneself first, then by name. */
export function membersOf(principals: Principal[], sharedIds: Set<string>, myEmail: string, hidden: string[]): Member[] {
  const off = new Set(hidden.map((h) => h.toLowerCase()));
  const me = myEmail.trim().toLowerCase();
  return principals
    .filter((p) => p.type === "individual")
    .map((p) => {
      const email = (p.email ?? p.name).toLowerCase();
      return { id: p.id, email, name: p.description?.trim() || p.name, me: email === me, shared: sharedIds.has(p.id) };
    })
    .filter((m) => m.me || !off.has(m.email.split("@")[0]))
    .sort((a, b) => Number(b.me) - Number(a.me) || a.name.localeCompare(b.name));
}

const localDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** A whole-day period is a date, not an instant: read its UTC date as the local one. */
const dateOfUtc = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };

/** What is on `day` (local) of these busy periods, in order. */
export function slotsOn(periods: BusyPeriod[], day: Date): Slot[] {
  const start = localDay(day);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
  return periods
    .map((p) => {
      const allDay = p.allDay === true;
      return { from: allDay ? dateOfUtc(p.utcStart) : new Date(p.utcStart), to: allDay ? dateOfUtc(p.utcEnd) : new Date(p.utcEnd), allDay, title: p.title ?? null };
    })
    .filter((s) => s.from < end && s.to > start)
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.from.getTime() - b.from.getTime());
}
