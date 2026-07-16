import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { assertPublishableProject, buildCliArguments, parseArguments } from "./wechat-cli.mjs";

describe("WeChat DevTools CLI wrapper", () => {
  it("builds preview arguments for a generated project", () => {
    const options = parseArguments(["preview", "--qr-format", "image", "--qr-output", "qr.png"]);
    expect(buildCliArguments(options, "C:/project/dist")).toEqual([
      "preview",
      "--project",
      "C:/project/dist",
      "--qr-format",
      "image",
      "--qr-output",
      path.resolve("qr.png"),
    ]);
  });

  it("requires upload metadata", () => {
    expect(() => buildCliArguments({ command: "upload", version: "0.1.0" }, "dist")).toThrow(
      "both --version and --desc",
    );
  });

  it("blocks release commands for the visitor AppID", () => {
    expect(() => assertPublishableProject({ appid: "touristappid" })).toThrow("real AppID");
    expect(() => assertPublishableProject({ appid: "wx123" })).not.toThrow();
  });
});
