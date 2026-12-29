import { describe, expect, test } from "bun:test"
import { formatSwitcherPreview, notePreview, searchSwitcher, snippetPreview, stripMarkdownExtension } from "../src/viewer/switcher"
import type { IndexedFile } from "../src/files/index"

const files = ["docs/beta.md", "alpha.markdown", "gamma.md"]
const index: Record<string, IndexedFile> = {
  "alpha.markdown": {
    path: "alpha.markdown", indexed: true, oversized: false,
    headings: [{ level: 1, text: "Alpha heading", offset: 0, line: 1 }],
    lines: [
      { line: 1, text: "# Alpha heading", offset: 0 },
      { line: 3, text: "common needle line", offset: 19 },
    ],
  },
  "docs/beta.md": {
    path: "docs/beta.md", indexed: true, oversized: false,
    headings: [{ level: 1, text: "Needle heading", offset: 0, line: 1 }],
    lines: [{ line: 1, text: "# Needle heading", offset: 0 }],
  },
  "gamma.md": {
    path: "gamma.md", indexed: true, oversized: false,
    headings: [], lines: [],
  },
}

describe("quick switcher search", () => {
  test("empty query lists recent notes newest first excluding current, capped at 10", () => {
    const many = Array.from({ length: 14 }, (_, i) => `note-${i}.md`)
    const options = {
      query: "", files: [...files, ...many], currentPath: "docs/beta.md",
      recents: ["gamma.md", "docs/beta.md", "alpha.markdown", "gamma.md", ...many],
      index: (path: string) => index[path],
    }
    const result = searchSwitcher(options)
    expect(result.results.map((entry) => entry.path)).toEqual([
      "gamma.md", "alpha.markdown", ...many.slice(0, 8),
    ])
    expect(result.results).toHaveLength(10)
    expect(result.results.every((entry) => entry.kind === "note" && entry.offset === 0)).toBe(true)
  })

  test("empty query never lists deleted notes, even when the folder currently has zero files", () => {
    const result = searchSwitcher({
      query: "", files: [], currentPath: null,
      recents: ["deleted.md"], index: () => undefined,
    })
    expect(result.results).toEqual([])
    expect(result.notice).toBe("No recent notes")
    const filtered = searchSwitcher({
      query: "", files: ["other.md"], currentPath: null,
      recents: ["deleted.md", "other.md"], index: () => undefined,
    })
    expect(filtered.results.map((entry) => entry.path)).toEqual(["other.md"])
  })

  test("groups note, heading and line hits in order with literal case-insensitive matching", () => {
    const result = searchSwitcher({
      query: "NEEDLE", files, currentPath: null, recents: [],
      index: (path: string) => index[path],
    })
    expect(result.results.map((entry) => `${entry.kind}:${entry.relativePath}:${entry.line ?? ""}`)).toEqual([
      "heading:docs/beta.md:1",
      "line:alpha.markdown:3",
      "line:docs/beta.md:1",
    ])
    const byNote = searchSwitcher({
      query: "alpha", files, currentPath: null, recents: [],
      index: () => undefined,
    })
    // Note hits appear without waiting for the background index.
    expect(byNote.results[0]).toMatchObject({ kind: "note", path: "alpha.markdown", label: "alpha" })
  })

  test("caps results at 100 and adds refine notice; stdin searches headings and lines", () => {
    const manyIndex: Record<string, IndexedFile> = {}
    const manyFiles = Array.from({ length: 105 }, (_, i) => `f${String(i).padStart(3, "0")}.md`)
    for (const file of manyFiles) {
      manyIndex[file] = { path: file, indexed: true, oversized: false, headings: [], lines: [{ line: 1, text: "hit", offset: 0 }] }
    }
    const capped = searchSwitcher({
      query: "f", files: manyFiles, currentPath: null, recents: [],
      index: (path: string) => manyIndex[path],
    })
    expect(capped.results).toHaveLength(100)
    expect(capped.truncated).toBe(true)
    expect(capped.notice).toContain("refine query")

    const stdin = searchSwitcher({
      query: "second", files: [], currentPath: null, recents: [],
      index: () => undefined,
      stdin: {
        headings: [{ level: 2, text: "Second", offset: 10, line: 3 }],
        lines: [{ line: 3, text: "## Second", offset: 10 }],
      },
    })
    expect(stdin.results.map((entry) => entry.kind)).toEqual(["heading", "line"])
    expect(searchSwitcher({ query: "", files: [], currentPath: null, recents: [], index: () => undefined, stdin: { headings: [], lines: [] } }).notice).toBe("No recent notes")
  })

  test("note results match the relative path with or without its Markdown extension", () => {
    const noteFiles = ["docs/beta.md", "alpha.md", "gamma.markdown"]
    const search = (query: string) => searchSwitcher({
      query, files: noteFiles, currentPath: null, recents: [],
      index: () => undefined,
    })
    // The extension is part of the matched path.
    expect(search("alpha.md").results.map((entry) => entry.path)).toEqual(["alpha.md"])
    expect(search("docs/beta.md").results.map((entry) => entry.path)).toEqual(["docs/beta.md"])
    // So is the extension-stripped path.
    expect(search("alpha").results.map((entry) => entry.path)).toEqual(["alpha.md"])
    expect(search("docs/beta").results.map((entry) => entry.path)).toEqual(["docs/beta.md"])
    // Matching stays case-insensitive and literal.
    expect(search("ALPHA.MD").results.map((entry) => entry.path)).toEqual(["alpha.md"])
    expect(search("gamma.markdown").results.map((entry) => entry.path)).toEqual(["gamma.markdown"])
    expect(search("gamma").results.map((entry) => entry.path)).toEqual(["gamma.markdown"])
    // A path that only matches one of the two forms is still found exactly once.
    expect(search("alpha.md").results).toHaveLength(1)
    // The row keeps the stripped label and the relative path with extension.
    expect(search("alpha.md").results[0]).toMatchObject({
      kind: "note", label: "alpha", relativePath: "alpha.md",
    })
  })

  test("previews note heads and marked line snippets", () => {
    expect(stripMarkdownExtension("A/b.MARKDOWN")).toBe("A/b")
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`)
    const preview = notePreview(lines.join("\n") + "\n" + "x".repeat(3000))
    expect(preview.split("\n")).toHaveLength(20)
    expect(preview.length).toBeLessThanOrEqual(2000)
    const snippet = snippetPreview(lines.join("\n"), 10)
    expect(snippet.map((line) => line.number)).toEqual([7, 8, 9, 10, 11, 12, 13])
    expect(snippet.filter((line) => line.match).map((line) => line.number)).toEqual([10])
    expect(formatSwitcherPreview(snippet)).toContain(">   10 line 10")
  })
})
