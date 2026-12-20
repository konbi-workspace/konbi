import { describe, it, expect, beforeEach } from "vitest";
import { appSegments, isAppsPath, shorterAppPath } from "../plugin-pages-host";
import { pagePath, resetPages, resolvePage, setPluginPages } from "@/lib/plugin-sandbox/pages";
import { isPluginPageActive } from "@/hooks/use-plugin-pages";

describe("appSegments", () => {
  it("takes the segments after /apps/, decoded once", () => {
    expect(appSegments("/en/apps/sftpgo/files/My%20folder/a%2520b")).toEqual(["sftpgo", "files", "My folder", "a%20b"]);
    expect(appSegments("/apps/x/y")).toEqual(["x", "y"]);
    expect(appSegments("/en/mail")).toEqual([]);
  });
});

describe("isAppsPath", () => {
  it("knows a plugin page's address from the rest of the app", () => {
    expect(isAppsPath("/apps/vault")).toBe(true);
    expect(isAppsPath("/en/apps/drive/folder")).toBe(true);
    expect(isAppsPath("/en/calendar")).toBe(false);
    expect(isAppsPath("/en/files/apps")).toBe(false);
    expect(isAppsPath("/")).toBe(false);
  });
});

// konbi: the page a plugin names after itself is at /apps/<pluginId>.
describe("short plugin page routes", () => {
  beforeEach(() => {
    resetPages();
    setPluginPages("projects", "Projects", [{ id: "projects", title: "Projects" }]);
    setPluginPages("drive", "Drive", [{ id: "files", title: "Drive" }]);
  });

  it("leaves the repeated id out, and keeps another page id", () => {
    expect(pagePath("projects", "projects")).toBe("/apps/projects");
    expect(pagePath("projects", "projects", ["p", "dupont villa"])).toBe("/apps/projects/p/dupont%20villa");
    expect(pagePath("drive", "files", ["konbi"])).toBe("/apps/drive/files/konbi");
  });

  it("reads short and long addresses alike", () => {
    const page = { pluginId: "projects", pageId: "projects", path: ["p", "x"] };
    expect(resolvePage(["projects", "p", "x"])).toEqual(page);
    expect(resolvePage(["projects", "projects", "p", "x"])).toEqual(page);
    expect(resolvePage(["projects"])).toEqual({ ...page, path: [] });
    expect(resolvePage(["drive", "files", "a"])).toEqual({ pluginId: "drive", pageId: "files", path: ["a"] });
  });

  it("keeps the long route for a path that starts like a page id", () => {
    const long = pagePath("projects", "projects", ["projects", "y"]);
    expect(long).toBe("/apps/projects/projects/projects/y");
    expect(resolvePage(appSegments(long))).toEqual({ pluginId: "projects", pageId: "projects", path: ["projects", "y"] });
    expect(shorterAppPath(appSegments(long))).toBeNull();
  });

  it("shortens an old address, once the page is registered", () => {
    expect(shorterAppPath(["projects", "projects", "p", "x"])).toBe("/apps/projects/p/x");
    expect(shorterAppPath(["projects", "p", "x"])).toBeNull();
    expect(shorterAppPath(["drive", "files", "a"])).toBeNull();
    resetPages();
    expect(shorterAppPath(["projects", "projects"])).toBeNull();
  });

  it("marks the app bar entry on both", () => {
    const page = { pluginId: "projects", id: "projects" };
    for (const at of ["/apps/projects", "/apps/projects/p/x", "/apps/projects/projects/p/x"]) expect(isPluginPageActive(at, page)).toBe(true);
    expect(isPluginPageActive("/apps/drive/files", page)).toBe(false);
    expect(isPluginPageActive("/mail", page)).toBe(false);
  });
});
