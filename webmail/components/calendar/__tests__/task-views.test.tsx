import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TaskBoard } from "@/components/calendar/task-board";
import { TaskGantt } from "@/components/calendar/task-gantt";
import type { CalendarTask } from "@/lib/jmap/types";

const task = (id: string, more: Partial<CalendarTask> = {}) => ({ id, title: id, progress: "needs-action", start: null, due: null, calendarIds: {}, showWithoutTime: true, ...more }) as CalendarTask;
// next-intl is mocked (vitest.setup.ts): a label is its key.
const show = render;

describe("Kanban and Gantt", () => {
  it("moves a card with its select, and asks a date of a task without one", () => {
    const onMove = vi.fn(), onSetDate = vi.fn();
    show(<TaskBoard tasks={[task("idea")]} calendars={[]} onSelectTask={() => {}} onMove={onMove} onSetDate={onSetDate} />);
    fireEvent.change(screen.getByLabelText("move"), { target: { value: "in-process" } });
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ id: "idea" }), "in-process");
    fireEvent.change(screen.getByLabelText("add_date_to"), { target: { value: "2027-01-05" } });
    expect(onSetDate).toHaveBeenCalledWith(expect.objectContaining({ id: "idea" }), "2027-01-05");
  });
  it("draws a bar per dated task and lists the others as ideas", () => {
    const { container } = show(<TaskGantt tasks={[task("dated", { start: "2026-12-20", due: "2026-12-27" }), task("idea")]} onSelectTask={() => {}} onSetDate={() => {}} />);
    expect(container.querySelectorAll("[data-bar]")).toHaveLength(1);
    expect(screen.getByTestId("task-ideas").textContent).toContain("ideas");
  });
});
