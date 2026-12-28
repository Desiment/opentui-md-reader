import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { FolderIndex, indexDocumentText, MAX_INDEX_BYTES } from "../src/files/index"

describe("switcher file index", () => {
  test("extracts top-level headings and source lines with offsets", () => {
    const text = "# First\n\nbody line\n\n> ## Quoted\n\n## Second\n"
    const indexed = indexDocumentText(text)
    expect(indexed.headings.map((heading) => ({ text: heading.text, level: heading.level, line: heading.line }))).toEqual([
      { text: "First", level: 1, line: 1 },
      { text: "Second", level: 2, line: 7 },
    ])
    expect(indexed.lines.find((line) => line.line === 3)?.text).toBe("body line")
    expect(indexed.lines.find((line) => line.text === "## Second")?.offset).toBe(text.indexOf("## Second"))
  })

  test("indexes asynchronously, invalidates changed/removed files and treats oversized files as note-only", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "otmd-index-"))
    mkdirSync(root, { recursive: true })
    writeFileSync(path.join(root, "a.md"), "# Alpha\n\nneedle line\n")
    writeFileSync(path.join(root, "big.md"), "# Big\n\n" + "x".repeat(100))
    let updates = 0
    const index = new FolderIndex(root, ["a.md", "big.md"], () => updates++, 60)
    await index.waitForIdle()
    expect(updates).toBeGreaterThan(0)
    expect(index.get("a.md")?.headings[0]?.text).toBe("Alpha")
    expect(index.get("a.md")?.lines.some((line) => line.text.includes("needle"))).toBe(true)
    expect(index.get("big.md")?.oversized).toBe(true)
    expect(index.get("big.md")?.headings).toEqual([])
    expect(index.get("big.md")?.lines).toEqual([])

    writeFileSync(path.join(root, "a.md"), "# Beta\n\nchanged\n")
    index.refresh(["a.md", "big.md", "c.md"], new Set(["a.md"]))
    expect(index.get("a.md")?.headings[0]?.text).not.toBe("Alpha")
    await index.waitForIdle()
    expect(index.get("a.md")?.headings[0]?.text).toBe("Beta")
    // Removed files disappear from the index.
    index.refresh(["a.md"], new Set())
    expect(index.get("big.md")).toBeUndefined()
    expect(MAX_INDEX_BYTES).toBe(1024 * 1024)
    index.dispose()
    expect(index.get("a.md")).toBeDefined()
  })
})
