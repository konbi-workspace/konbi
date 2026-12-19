import { describe, expect, it } from "vitest";
import { columnsOf, dateGroups, dayNumber, mondayOf, spansOf, weeksOf } from "@/lib/task-views";
import { placeOfSearch, searchOfPlace } from "@/components/calendar/task-view-switch";
import type { CalendarTask } from "@/lib/jmap/types";

const task = (id: string, more: Partial<CalendarTask> = {}) => ({ id, title: id, progress: "needs-action", start: null, due: null, ...more }) as CalendarTask;
const today = dayNumber("2026-12-19");

describe("task views", () => {
  it("puts tasks in the column of their progress, leaving cancelled ones out", () => {
    const c = columnsOf([task("a"), task("b", { progress: "in-process" }), task("c", { progress: "completed" }), task("d", { progress: "cancelled" })]);
    expect([c["needs-action"], c["in-process"], c.completed].map((l) => l.map((t) => t.id))).toEqual([["a"], ["b"], ["c"]]);
  });
  it("covers start to due, or the one date, and says what is late", () => {
    const spans = spansOf([task("late", { due: "2026-12-10T00:00:00" }), task("both", { start: "2026-12-20T00:00:00", due: "2026-12-27T18:00:00" }),
      task("idea"), task("done", { due: "2026-12-01", progress: "completed" })], today);
    expect(spans.map((s) => [s.task.id, s.to - s.from, s.late])).toEqual([["done", 0, false], ["late", 0, true], ["both", 7, false]]);
    const g = dateGroups(spans, today);
    expect([g.overdue, g.week, g.later].map((l) => l.map((s) => s.task.id))).toEqual([["late"], ["both"], []]);
  });
  it("shows whole weeks from a Monday, at least six and at most a year", () => {
    expect(new Date(mondayOf(today) * 86_400_000).getUTCDay()).toBe(1);
    expect(weeksOf([], today)).toHaveLength(6);
    const long = weeksOf(spansOf([task("old", { due: "2020-01-01" }), task("new", { due: "2027-01-01" })], today), today);
    expect(long).toHaveLength(53);
    expect(long[0]).toBeLessThanOrEqual(today);
    expect(long.at(-1)!).toBeGreaterThan(today);
  });
});

describe("a place in Tasks as its address", () => {
  it("goes to the address and back, the plain list having none", () => {
    expect(searchOfPlace({ layout: "list", filter: "all", who: null })).toBe("");
    const place = { layout: "kanban", filter: "overdue", who: "lip@noreply.forge.konbi.cc" } as const;
    expect(placeOfSearch(searchOfPlace(place), "gantt")).toEqual(place);
    expect(placeOfSearch("", "gantt").layout).toBe("gantt");
    expect(placeOfSearch("?view=nonsense&filter=x", null)).toEqual({ layout: "list", filter: "all", who: null });
  });
});
