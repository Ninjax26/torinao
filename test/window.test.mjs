import assert from "node:assert/strict";
import test from "node:test";
import { recordingChrome } from "../dist/window.js";

test("Windows recording explains how to install Chrome before launching a browser", () => {
  for (const env of [{}, { PROGRAMFILES: "C:\\Program Files" }]) {
    assert.throws(() => recordingChrome("win32", env, () => false), /Recording on Windows needs Google Chrome.*google\.com\/chrome/);
  }
});

test("Windows recording finds machine-wide and per-user installations", () => {
  const paths = {
    ProgramW6432: "C:\\Program Files", PROGRAMFILES: "D:\\Program Files",
    "PROGRAMFILES(X86)": "C:\\Program Files (x86)", LOCALAPPDATA: "C:\\Users\\Test User\\AppData\\Local",
  };
  for (const root of Object.values(paths)) {
    const expected = root + "\\Google\\Chrome\\Application\\chrome.exe";
    assert.equal(recordingChrome("win32", paths, path => path === expected), expected);
  }
});

test("other systems can still fall back to Chromium", () => {
  for (const platform of ["linux", "darwin"]) assert.equal(recordingChrome(platform, {}, () => false), undefined);
});
