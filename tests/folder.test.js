"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../addon/folder.js");

test("folderPath expands ~ and ~/ only and drops a trailing slash", () => {
  assert.equal(F.folderPath("~/projects/lab/notes/figures/", "/home/u"), "/home/u/projects/lab/notes/figures");
  assert.equal(F.folderPath(" ~ ", "/home/u"), "/home/u");
  assert.equal(F.folderPath("/abs/figures", "/home/u"), "/abs/figures");
  assert.equal(F.folderPath("/", "/home/u"), "/");
  assert.equal(F.folderPath("~other/figures", "/home/u"), "~other/figures");
  assert.equal(F.folderPath("", "/home/u"), null);
  assert.equal(F.folderPath(undefined, "/home/u"), null);
});

test("strayFiles lists only key-named PNGs that no wanted annotation has", () => {
  const isKey = (key) => /^[23456789ABCDEFGHIJKLMNPQRSTUVWXYZ]{8}$/.test(key);
  const names = ["ABCD2345.png", "WXYZ6789.png", "notes.png", "abcd2345.png", "ABCD2345.png.part", "README.md"];
  assert.deepEqual(F.strayFiles(names, new Set(["ABCD2345"]), isKey), ["WXYZ6789.png"]);
});

test("sameBytes compares length and content", () => {
  assert.equal(F.sameBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2])), true);
  assert.equal(F.sameBytes(new Uint8Array([1, 2]), new Uint8Array([1, 3])), false);
  assert.equal(F.sameBytes(new Uint8Array([1]), new Uint8Array([1, 2])), false);
});
