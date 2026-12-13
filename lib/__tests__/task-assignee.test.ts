import { describe, expect, it } from "vitest";
import { assigneeOf, isDueOn, withAssignee } from "@/lib/task-assignee";

describe("a task given to someone", () => {
  it("keeps the owner, replaces the one before, and can be taken back", () => {
    const owner = { o: { "@type": "Participant", calendarAddress: "mailto:team@x.fr", roles: { owner: true } } } as never;
    const given = withAssignee(withAssignee(owner, { name: "Hugo", email: "hugo@x.fr" }), { name: "Inès", email: "ines@x.fr" });
    expect(Object.keys(given!)).toEqual(["o", "assignee"]);
    expect(assigneeOf({ participants: given })).toEqual({ name: "Inès", email: "ines@x.fr" });
    expect(assigneeOf({ participants: withAssignee(given, null) })).toBeNull();
    expect(withAssignee(null, null)).toBeNull();
  });
  it("is due on the day written", () => {
    expect(isDueOn({ due: "2026-12-15T12:00:00" }, new Date(2026, 11, 15))).toBe(true);
    expect(isDueOn({ due: null }, new Date(2026, 11, 15))).toBe(false);
  });
});
