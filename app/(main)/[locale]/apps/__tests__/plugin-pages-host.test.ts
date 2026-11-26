import { describe, it, expect } from "vitest";
import { appSegments } from "../plugin-pages-host";

describe("appSegments", () => {
  it("takes the segments after /apps/, decoded once", () => {
    expect(appSegments("/en/apps/sftpgo/files/My%20folder/a%2520b")).toEqual(["sftpgo", "files", "My folder", "a%20b"]);
    expect(appSegments("/apps/x/y")).toEqual(["x", "y"]);
    expect(appSegments("/en/mail")).toEqual([]);
  });
});
