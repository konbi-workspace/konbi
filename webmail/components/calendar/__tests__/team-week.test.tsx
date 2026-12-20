import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TeamWeek } from "@/components/calendar/team-week";
import { useAuthStore } from "@/stores/auth-store";
import { useLocaleStore } from "@/stores/locale-store";
import { useTaskStore } from "@/stores/task-store";

vi.mock("next-intl", () => ({ useLocale: () => "fr", useTranslations: () => (key: string) => key }));

describe("the team's week on screen", () => {
  it("draws each person's week, though no language was ever chosen", async () => {
    expect(useLocaleStore.getState().locale).toBe("");
    const monday = new Date();
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    monday.setHours(12, 0, 0, 0);
    useAuthStore.setState({ client: {
      listPrincipals: async () => ({ status: "ok", principals: [
        { id: "e", type: "individual", name: "lip@x.fr", email: "lip@x.fr", description: "lip" },
        { id: "p", type: "individual", name: "camille@x.fr", email: "camille@x.fr", description: "Camille" },
      ] }),
      getSharedAccounts: () => [{ id: "p", isPrimary: false }],
      getUsername: () => "lip@x.fr",
      getPrincipalsAvailability: async () => ({
        e: { periods: [] },
        p: { periods: [{ utcStart: monday.toISOString(), utcEnd: new Date(monday.getTime() + 3600_000).toISOString(), busyStatus: null, title: "Inventaire" }] },
      }),
    } as never });
    const due = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}T12:00:00`;
    const given = (name: string) => ({ a: { "@type": "Participant", calendarAddress: `mailto:${name}@x.fr`, roles: { attendee: true } } });
    useTaskStore.setState({ fetchTasks: async () => {}, tasks: [
      { id: "t1", title: "Commander le pain", due, progress: "needs-action", participants: given("camille") },
      { id: "t2", title: "Nettoyer", due, progress: "needs-action", participants: null, isShared: true },
    ] as never });
    const opened: string[] = [];
    render(<TeamWeek weekStartsOn={1} hour12={false} onAssign={() => {}} onNewTask={() => {}} onOpenTask={(x) => opened.push(x.id)} />);
    expect(await screen.findByText("Inventaire")).toBeTruthy();
    expect(screen.getByText("Camille")).toBeTruthy();
    const camille = screen.getByText("Commander le pain").closest("tr")!;
    expect(camille.getAttribute("data-member")).toBe("camille@x.fr");
    expect(screen.getByTestId("team-unassigned").textContent).toContain("Nettoyer");
    screen.getByText("Commander le pain").click();
    expect(opened).toEqual(["t1"]);
    expect(screen.getAllByTestId("day-strip")).toHaveLength(14);                 // two people, seven days
    expect(parseFloat(screen.getByTestId("day-bar").style.width)).toBeCloseTo(100 / 15, 3);   // one hour of fifteen
  });
});
