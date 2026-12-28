import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { parseDocument } from "opentui-markdown-render"
import {
  createExternalOpener,
  externalCommand,
  findHeadingForFragment,
  githubSlug,
  resolveLink,
  sluggedHeadingKeys,
} from "../src/viewer/links"

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "otmd-links-"))
  const outside = mkdtempSync(path.join(tmpdir(), "otmd-outside-"))
  mkdirSync(path.join(root, "dir"))
  writeFileSync(path.join(root, "note.md"), "# Note\n")
  writeFileSync(path.join(root, "dir", "target.md"), "# T\n")
  writeFileSync(path.join(root, "dir", "target.MARKDOWN"), "# TM\n")
  writeFileSync(path.join(root, "image.png"), "png")
  writeFileSync(path.join(outside, "out.md"), "# Out\n")
  symlinkSync(path.join(root, "note.md"), path.join(root, "link.md"))
  symlinkSync(path.join(root, "dir"), path.join(root, "linkdir"))
  return { root, outside, notePath: path.join(root, "note.md") }
}

describe("heading slugs and fragments", () => {
  test("builds GitHub-style slugs with duplicate suffixes and matches exact heading text", () => {
    expect(githubSlug("Hello, World!")).toBe("hello-world")
    const document = parseDocument("# Hello World\n\n## Hello World\n\n### Exact Text\n")
    expect(sluggedHeadingKeys([{ text: "Hello World" }, { text: "Hello World" }])).toEqual(["hello-world", "hello-world-1"])
    expect(findHeadingForFragment(document, "hello-world-1")?.index).toBe(1)
    expect(findHeadingForFragment(document, "Exact Text")?.index).toBe(2)
    expect(findHeadingForFragment(document, "missing")).toBeUndefined()
  })
})

describe("link resolution", () => {
  test("classifies external, relative note and refusal cases", () => {
    const { root, outside, notePath } = fixture()
    const context = { mode: "file" as const, root, notePath }
    expect(resolveLink("https://example.com", context)).toEqual({ kind: "external", href: "https://example.com" })
    expect(resolveLink("mailto:a@b.c", context)).toEqual({ kind: "external", href: "mailto:a@b.c" })
    expect(resolveLink("file:///etc/passwd", context)).toMatchObject({ kind: "error", message: "Unsupported link" })
    expect(resolveLink("/etc/passwd.md", context)).toMatchObject({ kind: "error", message: "Unsupported link" })
    expect(resolveLink("image.png", context)).toMatchObject({ kind: "error", message: "Unsupported link" })
    expect(resolveLink(`../${path.basename(outside)}/out.md`, context)).toMatchObject({ kind: "error", message: "Link outside folder" })
    expect(resolveLink("link.md", context)).toMatchObject({ kind: "error", message: "Unsupported link" })
    expect(resolveLink("linkdir/target.md", context)).toMatchObject({ kind: "error", message: "Unsupported link" })
    expect(resolveLink("missing.md", context)).toMatchObject({ kind: "error", message: "Link target not found" })
    expect(resolveLink("dir/target.md#target", context)).toEqual({
      kind: "note", path: path.join(root, "dir", "target.md"), fragment: "target",
    })
    expect(resolveLink("dir/target.MARKDOWN", context)).toEqual({
      kind: "note", path: path.join(root, "dir", "target.MARKDOWN"), fragment: undefined,
    })
  })

  test("stdin refuses relative notes but allows external links", () => {
    expect(resolveLink("other.md", { mode: "stdin" })).toMatchObject({ kind: "error", message: "Unsupported link" })
    expect(resolveLink("https://example.com", { mode: "stdin" })).toMatchObject({ kind: "external" })
  })

  test("external opener builds platform arg arrays and reports spawn failures", async () => {
    expect(externalCommand("https://a", "linux")).toEqual(["xdg-open", "https://a"])
    expect(externalCommand("https://a", "darwin")).toEqual(["open", "https://a"])
    expect(externalCommand("https://a", "win32")).toEqual(["cmd", "/c", "start", "", "https://a"])
    let unrefCalled = false
    const ok = createExternalOpener((command, options) => {
      expect(command).toEqual(["xdg-open", "https://a"])
      expect(options?.detached).toBe(true)
      return { unref: () => { unrefCalled = true } }
    }, "linux")
    expect(await ok("https://a")).toBe(true)
    expect(unrefCalled).toBe(true)
    const failing = createExternalOpener(() => { throw new Error("missing") }, "linux")
    expect(await failing("https://a")).toBe(false)
  })
})
