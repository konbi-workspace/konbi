// konbi: a shared task is given to one person, as the task's attendee (JSCalendar participants).
import type { CalendarParticipant, CalendarTask } from "@/lib/jmap/types";

export interface Assignee { name: string; email: string }

type Participants = Record<string, CalendarParticipant> | null | undefined;
const emailOf = (p: CalendarParticipant) =>
  ((p as { calendarAddress?: string }).calendarAddress ?? p.sendTo?.imip ?? p.email ?? "").replace(/^mailto:/i, "").toLowerCase();

export function assigneeOf(task: Pick<CalendarTask, "participants">): Assignee | null {
  const found = Object.values(task.participants ?? {}).find((p) => p.roles?.attendee);
  if (!found || !emailOf(found)) return null;
  return { name: found.name || emailOf(found), email: emailOf(found) };
}

/** The participants with `person` as the one it is given to; whoever owns the task stays. */
export function withAssignee(participants: Participants, person: Assignee | null): Record<string, CalendarParticipant> | null {
  const kept = Object.entries(participants ?? {}).filter(([, p]) => !p.roles?.attendee);
  if (person) {
    kept.push(["assignee", { "@type": "Participant", name: person.name, calendarAddress: `mailto:${person.email}`, roles: { attendee: true } } as unknown as CalendarParticipant]);
  }
  return kept.length ? Object.fromEntries(kept) : null;
}

/** The task is due on `day` (local): its date as written. */
export function isDueOn(task: Pick<CalendarTask, "due">, day: Date): boolean {
  const two = (n: number) => String(n).padStart(2, "0");
  return !!task.due && task.due.slice(0, 10) === `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}
