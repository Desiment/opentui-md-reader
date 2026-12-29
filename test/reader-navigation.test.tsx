import { describe, expect, test } from "bun:test"
import { testRender, useRenderer } from "@opentui/solid"
import { mkdirSync, mkdtempSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { StandaloneViewer, type StandaloneViewerProps } from "../src/viewer/app"

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function tempDir(prefix = "otmd-ui-"): string {
  return mkdtempSync(path.join(tmpdir(), prefix))
}

async function renderViewer(
  props: Omit<StandaloneViewerProps, "renderer" | "cwd" | "onExit">,
  size: { width: number; height: number },
) {
  const cwd = props.root ?? process.cwd()
  return testRender(() => (
    <StandaloneViewer
      renderer={useRenderer()}
      cwd={cwd}
      onExit={() => {}}
      {...props}
    />
  ), size)
}

function longDocument(): string {
  const lines = ["# First", ""]
  for (let i = 0; i < 20; i++) lines.push(`first paragraph ${i}`, "")
  lines.push("## Second", "")
  for (let i = 0; i < 20; i++) lines.push(`middle paragraph ${i}`, "")
  lines.push("### Third", "", "tail paragraph", "")
  return lines.join("\n")
}

describe("folder browser and file mode", () => {
  test("folder mode starts with Files tab, empty root message and opens notes through the tree", async () => {
    const root = tempDir()
    mkdirSync(path.join(root, "sub"))
    writeFileSync(path.join(root, "alpha.md"), "# Alpha\n\nalpha body\n")
    writeFileSync(path.join(root, "sub", "beta.md"), "# Beta\n\nbeta body\n")
    const setup = await renderViewer({ mode: "folder", root, config: {} }, { width: 90, height: 18 })
    await setup.renderOnce()
    let frame = setup.captureCharFrame()
    expect(frame).toContain("● Files")
    expect(frame).toContain("Outline")
    expect(frame).toContain("Folder:")
    expect(frame).toContain("alpha.md")
    // First row is the sub directory; enter toggles expansion, down/down/enter opens alpha.md.
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("beta.md")
    setup.mockInput.pressArrow("down")
    setup.mockInput.pressArrow("down")
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    await setup.renderOnce()
    frame = setup.captureCharFrame()
    expect(frame).toContain("# Alpha")
    expect(frame).toContain("alpha body")
    expect(frame).toContain("❯   alpha.md")
    // Left on a nested file selects its parent directory.
    setup.mockInput.pressKey("\t")
    await setup.renderOnce()
    setup.mockInput.pressArrow("up")
    await setup.renderOnce()
    setup.mockInput.pressArrow("left")
    await setup.renderOnce()
    frame = setup.captureCharFrame()
    expect(frame).toMatch(/❯\s+▾ sub/)
    setup.mockInput.pressKey("\t")
    await setup.dispose()

    // Empty root shows the no-files message and keeps the empty document pane.
    const empty = tempDir()
    const emptySetup = await renderViewer({ mode: "folder", root: empty, config: {} }, { width: 70, height: 12 })
    await emptySetup.renderOnce()
    const emptyFrame = emptySetup.captureCharFrame()
    expect(emptyFrame).toContain("No Markdown files")
    expect(emptyFrame).toContain("Folder:")
    await emptySetup.dispose()
  })

  test("file mode selects the explicit note and shows hidden/non-Markdown/symlink explicit files in the tree", async () => {
    const root = tempDir()
    writeFileSync(path.join(root, "note.md"), "# Note\n\nbody\n")
    writeFileSync(path.join(root, "secret.txt"), "not markdown\n")
    writeFileSync(path.join(root, "target.md"), "# Target\n")
    symlinkSync(path.join(root, "target.md"), path.join(root, "link.md"))
    const setup = await renderViewer({
      mode: "file", root, notePath: path.join(root, "secret.txt"), content: "not markdown\n", config: {},
    }, { width: 80, height: 14 })
    await setup.renderOnce()
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    expect(frame).toContain("secret.txt")
    expect(frame).toContain("❯   secret.txt")
    expect(frame).toContain("not markdown")
    await setup.dispose()

    const linkSetup = await renderViewer({
      mode: "file", root, notePath: path.join(root, "link.md"), content: "# Target\n", config: {},
    }, { width: 80, height: 14 })
    await linkSetup.renderOnce()
    expect(linkSetup.captureCharFrame()).toContain("link.md")
    // Discovery filters symlinks, so target.md appears only via explicit file links, not a scan of link.md.
    await linkSetup.dispose()
  })

  test("opening another note drops a previously pinned explicit hidden/non-Markdown file", async () => {
    const root = tempDir()
    writeFileSync(path.join(root, "note.md"), "# Note\n\nnormal note body\n")
    const secret = path.join(root, "secret.txt")
    writeFileSync(secret, "not markdown\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: secret, content: "not markdown\n", config: {},
    }, { width: 80, height: 14 })
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("secret.txt")
    setup.mockInput.pressKey("p", { ctrl: true })
    await setup.renderOnce()
    await setup.mockInput.typeText("note")
    await setup.renderOnce()
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    expect(frame).toContain("normal note body")
    expect(frame).toContain("note.md")
    expect(frame).not.toContain("secret.txt")
    await setup.dispose()
  })

  test("below 60 columns the sidebar starts hidden and Tab opens a full-width drawer", async () => {
    const root = tempDir()
    writeFileSync(path.join(root, "alpha.md"), "# Alpha\n\nbody\n")
    const setup = await renderViewer({ mode: "folder", root, config: {} }, { width: 50, height: 12 })
    await setup.renderOnce()
    let frame = setup.captureCharFrame()
    expect(frame).not.toContain("Files")
    expect(frame).not.toContain("alpha.md")
    setup.mockInput.pressKey("\t")
    await setup.renderOnce()
    frame = setup.captureCharFrame()
    expect(frame).toContain("Files")
    expect(frame).toContain("alpha.md")
    // Tab while sidebar focused returns to the document and closes the drawer.
    setup.mockInput.pressKey("\t")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).not.toContain("alpha.md")
    await setup.dispose()
  })
})

describe("outline and heading jumps", () => {
  test("outline indents headings, selects current heading and jumps on Enter", async () => {
    const root = tempDir()
    const file = path.join(root, "long.md")
    writeFileSync(file, longDocument())
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined, config: {},
    }, { width: 80, height: 12 })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("]")
    await setup.renderOnce()
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("## Second")
    // Entering outline selects the current heading (Second).
    setup.mockInput.pressKey("\t")
    setup.mockInput.pressKey("2")
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    expect(frame).toContain("Outline")
    expect(frame).toContain("Second")
    expect(frame).toContain("First")
    expect(frame).toMatch(/❯\s+Second/)
    // Moving selection does not scroll the document; Enter jumps to Third and focuses doc.
    setup.mockInput.pressArrow("down")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Second")
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("tail paragraph")
    // From the top, ] jumps to Second and [ jumps back to First.
    setup.mockInput.pressKey("g")
    await setup.renderOnce()
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("]")
    await setup.renderOnce()
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("## Second")
    setup.mockInput.pressKey("[")
    await setup.renderOnce()
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("# First")
    await setup.dispose()
  })
})

describe("quick switcher", () => {
  test("preview panel appears only at 80 columns and opens heading results", async () => {
    const root = tempDir()
    const long = longDocument()
    writeFileSync(path.join(root, "long.md"), long)
    writeFileSync(path.join(root, "alpha.md"), "# Alpha\n\nalpha body\n")
    for (const width of [79, 80]) {
      const setup = await renderViewer({ mode: "folder", root, config: {} }, { width, height: 16 })
      await setup.renderOnce()
      await setup.renderOnce()
      setup.mockInput.pressKey("p", { ctrl: true })
      await setup.renderOnce()
      expect(setup.captureCharFrame()).toContain("No recent notes")
      await setup.mockInput.typeText("second")
      await setup.renderOnce()
      await wait(40)
      await setup.renderOnce()
      const frame = setup.captureCharFrame()
      if (width < 80) {
        expect(frame).not.toContain("Preview")
      } else {
        expect(frame).toContain("Preview")
        expect(frame).toContain("## Second")
        expect(frame).toContain("Second")
        setup.mockInput.pressEnter()
        await setup.renderOnce()
        await setup.renderOnce()
        await setup.renderOnce()
        const opened = setup.captureCharFrame()
        expect(opened).toContain("Second")
        expect(opened).toContain("middle paragraph")
        // Reopen with empty query: recents excludes the current note.
        setup.mockInput.pressKey("p", { ctrl: true })
        await setup.renderOnce()
        await setup.renderOnce()
        expect(setup.captureCharFrame()).toContain("No recent notes")
      }
      await setup.dispose()
    }
  })

  test("switcher keeps the current note when a selected file has disappeared and follows selection previews", async () => {
    const root = tempDir()
    writeFileSync(path.join(root, "note-a.md"), "# Note A\n\nunique alpha preview\n")
    const missing = path.join(root, "note-b.md")
    writeFileSync(missing, "# Note B\n\nunique beta preview\n")
    const setup = await renderViewer({
      mode: "folder", root, config: {}, watchDebounceMs: 5000,
    }, { width: 100, height: 16 })
    await setup.renderOnce()
    await setup.renderOnce()
    // Open note-a first.
    setup.mockInput.pressKey("p", { ctrl: true })
    await setup.renderOnce()
    await setup.mockInput.typeText("note-a")
    await setup.renderOnce()
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("unique alpha preview")
    setup.mockInput.pressKey("p", { ctrl: true })
    await setup.renderOnce()
    await setup.mockInput.typeText("note-")
    await setup.renderOnce()
    await wait(40)
    await setup.renderOnce()
    // Preview follows the selected result across rapid selection changes.
    expect(setup.captureCharFrame()).toContain("unique alpha preview")
    setup.mockInput.pressArrow("down")
    await setup.renderOnce()
    await wait(40)
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("unique beta preview")
    setup.mockInput.pressArrow("up")
    await setup.renderOnce()
    await wait(40)
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("unique alpha preview")
    setup.mockInput.pressArrow("down")
    await setup.renderOnce()
    await wait(40)
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("unique beta preview")
    // Delete the selected file before its watcher debounce fires, then open it.
    unlinkSync(missing)
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    expect(frame).toContain("File not found: note-b.md")
    expect(frame).toContain("unique alpha preview")
    await setup.dispose()
  })

  test("empty query lists opened notes as recent rows, newest first, excluding the current note", async () => {
    const base = tempDir()
    const one = path.join(base, "one")
    const two = path.join(base, "two")
    mkdirSync(one)
    mkdirSync(two)
    writeFileSync(path.join(one, "a.md"), "# A\n\nbody a\n")
    writeFileSync(path.join(one, "b.md"), "# B\n\nbody b\n")
    writeFileSync(path.join(one, "c.md"), "# C\n\nbody c\n")
    writeFileSync(path.join(two, "d.md"), "# D\n\nbody d\n")
    const setup = await renderViewer({ mode: "folder", root: one, config: {} }, { width: 90, height: 16 })
    await setup.renderOnce()
    await setup.renderOnce()
    // Open a, then b, then c; every opened note becomes a recent.
    for (const query of ["a", "b", "c"]) {
      setup.mockInput.pressKey("p", { ctrl: true })
      await setup.renderOnce()
      await setup.mockInput.typeText(query)
      await setup.renderOnce()
      setup.mockInput.pressEnter()
      await setup.renderOnce()
      await setup.renderOnce()
    }
    expect(setup.captureCharFrame()).toContain("body c")
    // The empty query lists the recents as rows, not as free text.
    setup.mockInput.pressKey("p", { ctrl: true })
    await setup.renderOnce()
    await setup.renderOnce()
    const recentsFrame = setup.captureCharFrame()
    expect(recentsFrame).toContain("note: b  b.md")
    expect(recentsFrame).toContain("note: a  a.md")
    // The current note is excluded.
    expect(recentsFrame).not.toContain("note: c  c.md")
    // Most recent first.
    expect(recentsFrame.indexOf("note: b  b.md")).toBeLessThan(recentsFrame.indexOf("note: a  a.md"))
    // Switch folder: recents are cleared.
    setup.mockInput.pressEscape()
    await wait(100)
    await setup.renderOnce()
    setup.mockInput.pressKey("o")
    await setup.renderOnce()
    for (let i = 0; i < one.length; i++) setup.mockInput.pressBackspace()
    await setup.mockInput.typeText(two)
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("p", { ctrl: true })
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("No recent notes")
    await setup.dispose()
  })

  test("empty query caps the recent rows at ten", async () => {
    const root = tempDir()
    const names = Array.from({ length: 12 }, (_, index) => `note-${String(index).padStart(2, "0")}.md`)
    for (const name of names) writeFileSync(path.join(root, name), `# ${name}\n\nbody ${name}\n`)
    const setup = await renderViewer({ mode: "folder", root, config: {} }, { width: 90, height: 16 })
    await setup.renderOnce()
    await setup.renderOnce()
    // Open every note through the switcher; the rows are sorted by path.
    for (const [index, name] of names.entries()) {
      setup.mockInput.pressKey("p", { ctrl: true })
      await setup.renderOnce()
      await setup.mockInput.typeText("note-")
      await setup.renderOnce()
      for (let step = 0; step < index; step++) setup.mockInput.pressArrow("down")
      setup.mockInput.pressEnter()
      await setup.renderOnce()
      await setup.renderOnce()
      expect(setup.captureCharFrame()).toContain(`body ${name}`)
    }
    // Twelve recents, the current note excluded, are capped at ten rows.
    setup.mockInput.pressKey("p", { ctrl: true })
    await setup.renderOnce()
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    const rows = frame.split("\n").filter((line) => line.includes("note: note-"))
    expect(rows).toHaveLength(10)
    expect(frame).toContain("note: note-10  note-10.md")
    expect(frame).toContain("note: note-01  note-01.md")
    // The current note and the oldest recent are not listed.
    expect(frame).not.toContain("note: note-11  note-11.md")
    expect(frame).not.toContain("note: note-00  note-00.md")
    await setup.dispose()
  })

  test("the switcher matches a note path with its Markdown extension", async () => {
    const root = tempDir()
    writeFileSync(path.join(root, "alpha.md"), "# Alpha\n\nalpha body\n")
    writeFileSync(path.join(root, "beta.md"), "# Beta\n\nbeta body\n")
    const setup = await renderViewer({ mode: "folder", root, config: {} }, { width: 90, height: 16 })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("p", { ctrl: true })
    await setup.renderOnce()
    await setup.mockInput.typeText("alpha.md")
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    expect(frame).toContain("note: alpha  alpha.md")
    expect(frame).not.toContain("No matches")
    await setup.dispose()
  })
})

describe("find in document", () => {
  test("highlights all matches and active match, supports n/N wrapping, Enter/Esc and reopen", async () => {
    const root = tempDir()
    const file = path.join(root, "find.md")
    writeFileSync(file, "# Find\n\nalpha needle one\n\n## Later\n\nbeta needle two\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined, config: {},
    }, { width: 80, height: 14 })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("/")
    await setup.renderOnce()
    await setup.mockInput.typeText("needle")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("1/2")
    const spans = setup.captureSpans().lines.flatMap((line) => line.spans)
    const highlighted = spans.filter((span) => span.text.includes("needle") && span.bg.toInts()[0] < 255)
    expect(highlighted.length).toBe(2)
    expect(new Set(highlighted.map((span) => span.bg.toInts().join(","))).size).toBe(2)
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).not.toContain("Find:")
    // Lowercase n goes to next match; uppercase N returns previous.
    setup.mockInput.pressKey("n")
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("/")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("needle")
    expect(setup.captureCharFrame()).toContain("1/2")
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    const needleBackgrounds = () => setup.captureSpans().lines.flatMap((line) => line.spans)
      .filter((span) => span.text.includes("needle") && span.bg.toInts()[0] < 255)
      .map((span) => span.bg.toInts().join(","))
    const before = needleBackgrounds()
    setup.mockInput.pressKey("N")
    await setup.renderOnce()
    const after = needleBackgrounds()
    expect(before).toHaveLength(2)
    expect(after).toHaveLength(2)
    expect(after[0]).not.toBe(before[0])
    // Reopen the find bar, then Esc clears query and highlights but remembers the last query.
    setup.mockInput.pressKey("/")
    await setup.renderOnce()
    setup.mockInput.pressEscape()
    await wait(100)
    await setup.renderOnce()
    await setup.renderOnce()
    const clearedSpans = setup.captureSpans().lines.flatMap((line) => line.spans)
    expect(clearedSpans.filter((span) => span.text.includes("needle") && span.bg.toInts()[0] < 255)).toHaveLength(0)
    setup.mockInput.pressKey("/")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("needle")
    // Printable commands while find is open edit the query.
    await setup.mockInput.typeText("q")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("needleq")
    await setup.dispose()
  })

  test("stdin mode supports outline, find and switcher over the buffer without a file tree", async () => {
    const setup = await renderViewer({
      mode: "stdin",
      content: "# Start\n\nneedle line\n\n## Second\n\nmore text\n",
      title: "stdin",
      assetBase: process.cwd(),
      config: {},
    }, { width: 80, height: 14 })
    await setup.renderOnce()
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    expect(frame).toContain("No folder open")
    expect(frame).toContain("Start")
    setup.mockInput.pressKey("/")
    await setup.renderOnce()
    await setup.mockInput.typeText("needle")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("1/1")
    setup.mockInput.pressEscape()
    await wait(100)
    await setup.renderOnce()
    setup.mockInput.pressKey("p", { ctrl: true })
    await setup.renderOnce()
    await setup.mockInput.typeText("second")
    await setup.renderOnce()
    const switcher = setup.captureCharFrame()
    expect(switcher).toContain("heading: Second")
    expect(switcher).toContain("line: ## Second")
    await setup.dispose()
  })
})

describe("history and links", () => {
  test("history H/L restores notes and anchors; links follow fragments and refuse unsafe targets", async () => {
    const root = tempDir()
    const outside = tempDir("otmd-outside-")
    writeFileSync(path.join(outside, "out.md"), "# Out\n")
    const bLines = ["# B", ""]
    for (let i = 0; i < 30; i++) bLines.push(`line ${i}`, "")
    bLines.push("## Target Heading", "", "target body")
    writeFileSync(path.join(root, "b.md"), bLines.join("\n") + "\n")
    writeFileSync(path.join(root, "a.md"), [
      "# A", "", "one", "",
      "[b](b.md#target-heading)", "[ext](https://example.com)",
      "[missing](missing.md)", `[out](../${path.basename(outside)}/out.md)`,
      "[sym](link.md)", "",
    ].join("\n"))
    symlinkSync(path.join(root, "b.md"), path.join(root, "link.md"))
    const opened: string[] = []
    const setup = await renderViewer({
      mode: "file", root, notePath: path.join(root, "a.md"), content: undefined, config: {},
      openExternal: async (href) => { opened.push(href); return true },
    }, { width: 80, height: 12 })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("f")
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    expect(frame).toContain("1 b → b.md#target-heading")
    expect(frame).toContain("2 ext → https://example.com")
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Target Heading")
    // Back to a, then forward to b.
    setup.mockInput.pressKey("h", { shift: true })
    await wait(80)
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("# A")
    setup.mockInput.pressKey("l", { shift: true })
    await wait(80)
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Target Heading")
    // External quick-pick opens via injected handler without changing view.
    setup.mockInput.pressKey("h", { shift: true })
    await wait(80)
    await setup.renderOnce()
    setup.mockInput.pressKey("f")
    await setup.renderOnce()
    setup.mockInput.pressKey("2")
    await wait(20)
    expect(opened).toEqual(["https://example.com"])
    // Missing target and outside-folder and symlink refusals keep the view with toasts.
    setup.mockInput.pressKey("f")
    await setup.renderOnce()
    setup.mockInput.pressKey("3")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Link target not found")
    setup.mockInput.pressKey("f")
    await setup.renderOnce()
    setup.mockInput.pressKey("4")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Link outside folder")
    setup.mockInput.pressKey("f")
    await setup.renderOnce()
    setup.mockInput.pressKey("5")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Unsupported link")
    await setup.dispose()
  })
})
