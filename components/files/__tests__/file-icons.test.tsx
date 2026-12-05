import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { getFileIconByName, getFolderIcon } from "@/components/files/file-icons";

const svg = (name: string) => render(getFileIconByName(name, "sm")).container.querySelector("svg")!;
const cls = (name: string) => svg(name).getAttribute("class") ?? "";

describe("konbi: file type icons", () => {
  it("gives Markdown its own icon, apart from code", () => {
    for (const name of ["notes.md", "NOTES.Markdown", "a.mkd", "b.mdown"]) expect(cls(name)).toContain("tabler-icon-markdown");
    expect(cls("main.ts")).toContain("tabler-icon-file-code");
    expect(cls("README")).toContain("tabler-icon-file-code");
  });

  it("gives an Excalidraw whiteboard the brush", () => {
    expect(cls("plan.excalidraw")).toContain("tabler-icon-brush");
    expect(cls("excalidraw")).not.toContain("tabler-icon-brush");
  });

  it("colours types from the theme, as Drive's menus do", () => {
    expect(render(getFolderIcon("sm")).container.querySelector("svg")!.getAttribute("class")).toContain("text-warning/80");
    expect(cls("a.docx")).toContain("text-chart-1/80");
    expect(cls("a.xlsx")).toContain("text-chart-2/80");
    expect(cls("a.md")).toContain("text-chart-3/80");
    expect(cls("a.toml")).toContain("text-info/80");
    expect(cls("a.excalidraw")).toContain("text-chart-5/80");
    expect(cls("a.pdf")).toContain("text-chart-4/80");
  });
});
