import { describe, expect, it } from "vitest";
import { membersOf, slotsOn } from "@/lib/team-week";

describe("the team's week", () => {
  it("lists people, oneself first, without groups or hidden accounts", () => {
    const list = membersOf([
      { id: "p", type: "individual", name: "camille@x.fr", email: "camille@x.fr", description: "Camille" },
      { id: "c", type: "group", name: "team@x.fr", email: "team@x.fr" },
      { id: "b", type: "individual", name: "booking@x.fr", email: "booking@x.fr" },
      { id: "e", type: "individual", name: "zoe@x.fr", email: "zoe@x.fr" },
    ], new Set(["p"]), "Zoe@x.fr", ["booking"]);
    expect(list.map((m) => [m.name, m.me, m.shared])).toEqual([["zoe@x.fr", true, false], ["Camille", false, true]]);
  });
  it("puts each period on its days, whole days by their date", () => {
    const periods = [
      { utcStart: "2026-12-18T10:00:00Z", utcEnd: "2026-12-18T11:00:00Z", busyStatus: null, title: "Point" },
      { utcStart: "2026-12-18T00:00:00Z", utcEnd: "2026-12-19T00:00:00Z", busyStatus: null, allDay: true },
    ];
    expect(slotsOn(periods, new Date(2026, 11, 18)).map((s) => [s.allDay, s.title])).toEqual([[true, null], [false, "Point"]]);
    expect(slotsOn(periods, new Date(2026, 11, 19))).toEqual([]);
  });
});
