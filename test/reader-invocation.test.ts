import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { discoverFolder } from "../src/files/discovery"
import { resolveInvocation } from "../src/invocation"
import { resolvePathInput } from "../src/viewer/paths"

const tempDir = (prefix = "otmd-invocation-"): string => mkdtempSync(path.join(tmpdir(), prefix))

const neverReadStdin = async (): Promise<string> => {
  throw new Error("stdin must not be read for this invocation")
}

describe("CLI invocation resolution", () => {
  test("a directory argument opens the folder browser rooted at the real path", async () => {
    const base = tempDir()
    const real = path.join(base, "real")
    const link = path.join(base, "link")
    mkdirSync(real)
    writeFileSync(path.join(real, "note.md"), "# Note\n")
    symlinkSync(real, link)
    const expected = realpathSync(real)

    const resolved = await resolveInvocation({
      argument: link, cwd: base, isTTY: true, readStdin: neverReadStdin,
    })
    expect(resolved).toEqual({ mode: "folder", root: expected })
  })

  test("a file argument opens that note with the sidebar rooted at its directory", async () => {
    const base = tempDir()
    const folder = path.join(base, "notes")
    mkdirSync(folder)
    const file = path.join(folder, "note.md")
    writeFileSync(file, "# Note\n\nbody\n")
    const expectedRoot = realpathSync(folder)

    const resolved = await resolveInvocation({
      argument: file, cwd: base, isTTY: true, readStdin: neverReadStdin,
    })
    expect(resolved).toEqual({
      mode: "file",
      root: expectedRoot,
      notePath: path.join(expectedRoot, "note.md"),
      content: "# Note\n\nbody\n",
    })
  })

  test("a relative argument resolves against the working directory", async () => {
    const base = tempDir()
    mkdirSync(path.join(base, "notes"))
    const resolved = await resolveInvocation({
      argument: "notes", cwd: base, isTTY: true, readStdin: neverReadStdin,
    })
    expect(resolved).toEqual({ mode: "folder", root: realpathSync(path.join(base, "notes")) })
  })

  test("`-` reads stdin even on a terminal", async () => {
    const resolved = await resolveInvocation({
      argument: "-", cwd: "/tmp", isTTY: true, readStdin: async () => "piped body",
    })
    expect(resolved).toEqual({ mode: "stdin", content: "piped body", cwd: "/tmp" })
  })

  test("a bare invocation reads stdin when stdin is not a terminal", async () => {
    const resolved = await resolveInvocation({
      argument: undefined, cwd: "/tmp", isTTY: false, readStdin: async () => "piped body",
    })
    expect(resolved).toEqual({ mode: "stdin", content: "piped body", cwd: "/tmp" })
  })

  test("a bare invocation on a terminal opens the folder browser at the working directory", async () => {
    const base = tempDir()
    const resolved = await resolveInvocation({
      argument: undefined, cwd: base, isTTY: true, readStdin: neverReadStdin,
    })
    expect(resolved).toEqual({ mode: "folder", root: realpathSync(base) })
  })

  test("a missing path reports the resolved absolute path", async () => {
    const base = tempDir()
    await expect(resolveInvocation({
      argument: "missing.md", cwd: base, isTTY: true, readStdin: neverReadStdin,
    })).rejects.toThrow(`file not found: ${path.join(base, "missing.md")}`)
  })

  test("the canonical root does not make discovery follow symlinks inside the tree", async () => {
    const base = tempDir()
    const real = path.join(base, "real")
    const outside = path.join(base, "outside")
    mkdirSync(real)
    mkdirSync(outside)
    writeFileSync(path.join(real, "kept.md"), "# Kept\n")
    writeFileSync(path.join(outside, "hidden.md"), "# Hidden\n")
    symlinkSync(path.join(outside, "hidden.md"), path.join(real, "linked.md"))
    symlinkSync(outside, path.join(real, "linked-dir"))

    const resolved = await resolveInvocation({
      argument: real, cwd: base, isTTY: true, readStdin: neverReadStdin,
    })
    expect(resolved.mode).toBe("folder")
    if (resolved.mode !== "folder") throw new Error("unreachable")
    const discovery = discoverFolder(resolved.root)
    expect(discovery.files).toEqual(["kept.md"])
    expect(discovery.files).not.toContain("linked.md")
    expect(discovery.files).not.toContain("linked-dir/hidden.md")
  })
})

describe("path prompt input resolution", () => {
  const base = "/vault"
  const home = "/home/reader"

  test("expands `~` and `~/` to the home directory", () => {
    expect(resolvePathInput("~", { base, home })).toBe(home)
    expect(resolvePathInput("~/notes", { base, home })).toBe(path.join(home, "notes"))
    expect(resolvePathInput("~/notes/", { base, home })).toBe(path.join(home, "notes"))
  })

  test("resolves relative paths against the current root", () => {
    expect(resolvePathInput("notes", { base, home })).toBe(path.resolve(base, "notes"))
    expect(resolvePathInput("./notes", { base, home })).toBe(path.resolve(base, "notes"))
    expect(resolvePathInput("../notes", { base, home })).toBe(path.resolve(base, "../notes"))
  })

  test("keeps absolute paths absolute and does not expand a `~user` prefix", () => {
    expect(resolvePathInput("/srv/notes", { base, home })).toBe("/srv/notes")
    expect(resolvePathInput("~other/notes", { base, home })).toBe(path.resolve(base, "~other/notes"))
  })
})
