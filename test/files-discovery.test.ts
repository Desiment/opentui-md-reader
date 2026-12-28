import { describe, expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { discoverFolder, isReadableDirectory } from "../src/files/discovery"

function tempRoot(prefix = "otmd-discovery-"): string {
  return mkdtempSync(path.join(tmpdir(), prefix))
}

describe("folder discovery", () => {
  test("includes Markdown files, excludes hidden/node_modules/symlinks, and sorts deterministically", () => {
    const root = tempRoot()
    mkdirSync(path.join(root, "zeta"))
    mkdirSync(path.join(root, "Alpha"))
    mkdirSync(path.join(root, "empty"))
    mkdirSync(path.join(root, ".hidden"))
    mkdirSync(path.join(root, "node_modules"))
    writeFileSync(path.join(root, "b.md"), "# B\n")
    writeFileSync(path.join(root, "A.MARKDOWN"), "# A\n")
    writeFileSync(path.join(root, "a.md"), "# a\n")
    writeFileSync(path.join(root, "note.txt"), "not markdown\n")
    writeFileSync(path.join(root, ".secret.md"), "# secret\n")
    writeFileSync(path.join(root, "Alpha", "one.md"), "# One\n")
    writeFileSync(path.join(root, "zeta", "two.markdown"), "# Two\n")
    writeFileSync(path.join(root, "empty", "readme.txt"), "ignored\n")
    writeFileSync(path.join(root, ".hidden", "hidden.md"), "# hidden\n")
    writeFileSync(path.join(root, "node_modules", "dep.md"), "# dep\n")
    symlinkSync(path.join(root, "b.md"), path.join(root, "link.md"))
    symlinkSync(path.join(root, "Alpha"), path.join(root, "linkdir"))

    const result = discoverFolder(root)
    expect(result.files).toEqual(["Alpha/one.md", "zeta/two.markdown", "A.MARKDOWN", "a.md", "b.md"])
    expect(result.truncated).toBe(false)
    expect(result.unreadable).toBe(0)
    // Dirs before files, case-insensitive then exact name tie-break.
    expect(result.tree.children.map((child) => child.name)).toEqual(["Alpha", "zeta", "A.MARKDOWN", "a.md", "b.md"])
    // Directories without eligible files are omitted.
    expect(result.tree.children.some((child) => child.name === "empty")).toBe(false)
    expect(result.tree.children.some((child) => child.name === ".hidden")).toBe(false)
    expect(result.tree.children.some((child) => child.name === "node_modules")).toBe(false)
  })

  test("caps depth, per-directory entries and global files deterministically", () => {
    const root = tempRoot()
    mkdirSync(path.join(root, "b"))
    mkdirSync(path.join(root, "a", "deep", "deeper"), { recursive: true })
    writeFileSync(path.join(root, "a", "deep", "deeper", "too-deep.md"), "# X\n")
    writeFileSync(path.join(root, "a", "deep", "ok.md"), "# ok\n")
    writeFileSync(path.join(root, "a", "a2.md"), "# a2\n")
    writeFileSync(path.join(root, "a", "a1.md"), "# a1\n")
    writeFileSync(path.join(root, "b", "b1.md"), "# b1\n")
    writeFileSync(path.join(root, "c.md"), "# c\n")
    writeFileSync(path.join(root, "d.md"), "# d\n")

    const perDir = discoverFolder(root, { maxEntriesPerDirectory: 2 })
    expect(perDir.truncated).toBe(true)
    // In "a", sorted entries are dir "deep" then files a1.md, a2.md; cap keeps deep and a1.md.
    expect(perDir.files).toContain("a/a1.md")
    expect(perDir.files).not.toContain("a/a2.md")

    const depth = discoverFolder(root, { maxDepth: 3 })
    expect(depth.truncated).toBe(true)
    // root depth 0, a depth 1, deep depth 2 (<3) => files in deep at depth 3 allowed; deeper not.
    expect(depth.files).toContain("a/deep/ok.md")
    expect(depth.files).not.toContain("a/deep/deeper/too-deep.md")

    const global = discoverFolder(root, { maxFiles: 2 })
    expect(global.truncated).toBe(true)
    expect(global.files).toHaveLength(2)
    // DFS visits directories before root files, sorted dirs before files.
    expect(global.files).toEqual(["a/deep/deeper/too-deep.md", "a/deep/ok.md"])
  })

  test("empty and unreadable entries are handled", () => {
    const empty = tempRoot()
    const emptyResult = discoverFolder(empty)
    expect(emptyResult.files).toEqual([])
    expect(emptyResult.tree.children).toEqual([])
    expect(emptyResult.truncated).toBe(false)

    const root = tempRoot()
    mkdirSync(path.join(root, "closed"))
    writeFileSync(path.join(root, "closed", "inside.md"), "# Inside\n")
    writeFileSync(path.join(root, "blocked.md"), "# blocked\n")
    writeFileSync(path.join(root, "ok.md"), "# ok\n")
    try {
      chmodSync(path.join(root, "blocked.md"), 0o000)
      chmodSync(path.join(root, "closed"), 0o000)
      if (process.getuid?.() !== 0) {
        const result = discoverFolder(root)
        expect(result.files).toEqual(["ok.md"])
        expect(result.unreadable).toBeGreaterThan(0)
      }
      expect(isReadableDirectory(root)).toBe(true)
      expect(isReadableDirectory(path.join(root, "ok.md"))).toBe(false)
    } finally {
      chmodSync(path.join(root, "closed"), 0o755)
      chmodSync(path.join(root, "blocked.md"), 0o644)
    }
  })
})
