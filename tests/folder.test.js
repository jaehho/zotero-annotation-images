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

test("parseProjects expands folders, parses collections and drops incomplete projects", () => {
  const projects = F.parseProjects(
    JSON.stringify([
      { tag: " fig:lab ", folder: "~/lab/figures/", collection: "1/ABCD2345" },
      { tag: "fig:thesis", folder: "/t/figs", collection: "bad" },
      { tag: "fig:none", folder: "/n" },
      { tag: "", folder: "/x" },
      { tag: "e", folder: "" },
      {},
    ]),
    "/home/u",
  );
  assert.deepEqual(projects, [
    { tag: "fig:lab", folder: "/home/u/lab/figures", collection: { libraryID: 1, key: "ABCD2345" } },
    { tag: "fig:thesis", folder: "/t/figs", collection: null },
    { tag: "fig:none", folder: "/n", collection: null },
  ]);
  assert.deepEqual(F.parseProjects("", "/home/u"), []);
});

test("parseProjects rejects anything but an array of projects with string fields", () => {
  for (const bad of ["[", "{}", "null", '"x"', '[{"tag": 1, "folder": "/x"}]', '[{"tag": "t", "folder": 2}]']) {
    assert.throws(() => F.parseProjects(bad, "/home/u"), undefined, bad);
  }
});

test("foldersOf groups tags by folder", () => {
  const folders = F.foldersOf([
    { tag: "a", folder: "/f" },
    { tag: "b", folder: "/f" },
    { tag: "c", folder: "/g" },
  ]);
  assert.deepEqual([...folders].map(([folder, tags]) => [folder, [...tags]]), [
    ["/f", ["a", "b"]],
    ["/g", ["c"]],
  ]);
});

test("projectsFromFolders converts version 0.2's tag -> folder object", () => {
  assert.deepEqual(F.projectsFromFolders('{"fig:lab": "~/lab/figures", "": "/x", "e": " ", "n": 1}'), [
    { tag: "fig:lab", folder: "~/lab/figures" },
  ]);
  assert.deepEqual(F.projectsFromFolders(""), []);
  assert.throws(() => F.projectsFromFolders("[]"));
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
