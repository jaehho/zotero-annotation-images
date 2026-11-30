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

test("parseFolders groups tags by folder and expands paths", () => {
  const folders = F.parseFolders(
    JSON.stringify({ "figure:lab": "~/lab/figures/", "figure:lab2": "~/lab/figures", "figure:thesis": "/t/figs", "": "/x", "e": "" }),
    "/home/u",
  );
  assert.deepEqual(
    [...folders].map(([folder, tags]) => [folder, [...tags]]),
    [
      ["/home/u/lab/figures", ["figure:lab", "figure:lab2"]],
      ["/t/figs", ["figure:thesis"]],
    ],
  );
  assert.equal(F.parseFolders("", "/home/u").size, 0);
  assert.equal(F.parseFolders("{}", "/home/u").size, 0);
});

test("parseFolders rejects anything but an object of strings", () => {
  for (const bad of ["{", "[]", "null", '"x"', '{"figure": 1}']) {
    assert.throws(() => F.parseFolders(bad, "/home/u"), undefined, bad);
  }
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
