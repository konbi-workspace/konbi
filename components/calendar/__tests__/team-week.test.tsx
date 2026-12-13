import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TeamWeek } from "@/components/calendar/team-week";
import { useAuthStore } from "@/stores/auth-store";
import { useLocaleStore } from "@/stores/locale-store";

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
    render(<TeamWeek weekStartsOn={1} hour12={false} onAssign={() => {}} />);
    expect(await screen.findByText("Inventaire")).toBeTruthy();
    expect(screen.getByText("Camille")).toBeTruthy();
    expect(screen.getAllByTestId("day-strip")).toHaveLength(14);                 // two people, seven days
    expect(parseFloat(screen.getByTestId("day-bar").style.width)).toBeCloseTo(100 / 15, 3);   // one hour of fifteen
  });
});
