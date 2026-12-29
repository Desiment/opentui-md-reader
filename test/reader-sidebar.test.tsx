import { describe, expect, test } from "bun:test"
import { testRender, useRenderer } from "@opentui/solid"
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { discoverFolder, unreadableNotice, TRUNCATED_NOTICE } from "../src/files/discovery"
import { StandaloneViewer, type StandaloneViewerProps } from "../src/viewer/app"
import { sidebarWidthFor } from "../src/viewer/sidebar"

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const tempDir = (prefix = "otmd-sidebar-") => mkdtempSync(path.join(tmpdir(), prefix))

async function renderViewer(
  props: Omit<StandaloneViewerProps, "renderer" | "cwd" | "onExit">,
  size: { width: number; height: number },
) {
  const cwd = props.root ?? process.cwd()
  return testRender(() => (
    <StandaloneViewer renderer={useRenderer()} cwd={cwd} onExit={() => {}} {...props} />
  ), size)
}

// The column where the document text starts: the sidebar occupies
// `sidebarWidthFor(cols)` columns and the document pane adds one padding column.
function documentColumn(frame: string, text: string): number {
  for (const line of frame.split("\n")) {
    const index = line.indexOf(text)
    if (index >= 0) return index
  }
  return -1
}

describe("sidebar geometry", () => {
  test("the sidebar width clamps to clamp(20, floor(cols * 0.28), 36)", () => {
    expect(sidebarWidthFor(10)).toBe(20)
    expect(sidebarWidthFor(71)).toBe(20)
    expect(sidebarWidthFor(72)).toBe(20)
    expect(sidebarWidthFor(100)).toBe(28)
    expect(sidebarWidthFor(128)).toBe(35)
    expect(sidebarWidthFor(129)).toBe(36)
    expect(sidebarWidthFor(200)).toBe(36)
  })

  test("the rendered sidebar takes the clamped width at several terminal widths", async () => {
    for (const width of [60, 100, 140]) {
      const root = tempDir()
      writeFileSync(path.join(root, "alpha.md"), "# Alpha\n\nalpha body\n")
      const setup = await renderViewer({ mode: "folder", root, config: {} }, { width, height: 12 })
      await setup.renderOnce()
      await setup.renderOnce()
      setup.mockInput.pressEnter()
      await setup.renderOnce()
      await setup.renderOnce()
      const frame = setup.captureCharFrame()
      expect(frame).toContain("# Alpha")
      expect(documentColumn(frame, "# Alpha")).toBe(sidebarWidthFor(width) + 1)
      await setup.dispose()
    }
  })
})

describe("sidebar notices", () => {
  test("a truncated folder marks the header and shows one toast", async () => {
    const root = tempDir()
    // One directory deeper than the depth cap so discovery reports truncation.
    let current = root
    for (let depth = 1; depth <= 16; depth++) {
      current = path.join(current, `d${depth}`)
      mkdirSync(current, { recursive: true })
      if (depth <= 15) writeFileSync(path.join(current, `f${depth}.md`), "# F\n")
    }
    expect(discoverFolder(root).truncated).toBe(true)

    const setup = await renderViewer({ mode: "folder", root, config: {} }, { width: 90, height: 12 })
    await setup.renderOnce()
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    expect(frame).toContain("truncated")
    expect(frame).toContain(TRUNCATED_NOTICE)
    // One toast, not one per truncated item.
    expect(frame.split(TRUNCATED_NOTICE)).toHaveLength(2)
    await setup.dispose()
  })

  test("unreadable items are counted into one aggregate toast", async () => {
    expect(unreadableNotice(1)).toBe("Skipped 1 unreadable items")
    expect(unreadableNotice(3)).toBe("Skipped 3 unreadable items")

    const root = tempDir()
    writeFileSync(path.join(root, "ok.md"), "# Ok\n")
    const blocked = path.join(root, "blocked.md")
    writeFileSync(blocked, "# Blocked\n")
    const closed = path.join(root, "closed")
    mkdirSync(closed)
    writeFileSync(path.join(closed, "inside.md"), "# Inside\n")
    chmodSync(blocked, 0o000)
    chmodSync(closed, 0o000)
    try {
      const setup = await renderViewer({ mode: "folder", root, config: {} }, { width: 90, height: 12 })
      await setup.renderOnce()
      await setup.renderOnce()
      const frame = setup.captureCharFrame()
      expect(frame).toContain("ok.md")
      if (process.getuid?.() !== 0) {
        // The unreadable file and the unreadable directory are counted together.
        expect(frame).toContain(unreadableNotice(2))
        expect(frame.split(unreadableNotice(2))).toHaveLength(2)
      }
      await setup.dispose()
    } finally {
      chmodSync(blocked, 0o644)
      chmodSync(closed, 0o755)
    }
  })
})

describe("narrow terminal layout", () => {
  test("shrinking below 60 columns closes the drawer and shows the document again", async () => {
    const root = tempDir()
    writeFileSync(path.join(root, "alpha.md"), "# Alpha\n\nalpha body\n")
    const setup = await renderViewer({ mode: "folder", root, config: {} }, { width: 90, height: 12 })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("# Alpha")

    // Shrinking must not leave the full-width drawer covering the document.
    setup.resize(50, 12)
    await setup.renderOnce()
    await setup.renderOnce()
    const narrow = setup.captureCharFrame()
    expect(narrow).toContain("# Alpha")
    expect(narrow).toContain("alpha body")

    // Tab still opens the narrow full-width drawer, which covers the document.
    setup.mockInput.pressKey("\t")
    await setup.renderOnce()
    await setup.renderOnce()
    const drawer = setup.captureCharFrame()
    expect(drawer).toContain("Files")
    expect(drawer).toContain("alpha.md")
    expect(drawer).not.toContain("alpha body")

    // Esc returns to the document.
    setup.mockInput.pressEscape()
    await wait(120)
    await setup.renderOnce()
    await setup.renderOnce()
    const closed = setup.captureCharFrame()
    expect(closed).toContain("alpha body")
    expect(closed).not.toContain("Files")
    await setup.dispose()
  })

  test("growing the window back restores the docked sidebar", async () => {
    const root = tempDir()
    writeFileSync(path.join(root, "alpha.md"), "# Alpha\n\nalpha body\n")
    const setup = await renderViewer({ mode: "folder", root, config: {} }, { width: 90, height: 12 })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    await setup.renderOnce()
    setup.resize(50, 12)
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).not.toContain("Files")
    setup.resize(90, 12)
    await setup.renderOnce()
    await setup.renderOnce()
    const wide = setup.captureCharFrame()
    expect(wide).toContain("Files")
    expect(wide).toContain("alpha.md")
    expect(wide).toContain("# Alpha")
    await setup.dispose()
  })
})

describe("file tree keyboard navigation", () => {
  test("Right expands the first directory row when nothing is selected", async () => {
    const root = tempDir()
    mkdirSync(path.join(root, "sub"))
    writeFileSync(path.join(root, "sub", "beta.md"), "# Beta\n")
    writeFileSync(path.join(root, "alpha.md"), "# Alpha\n")
    const setup = await renderViewer({ mode: "folder", root, config: {} }, { width: 90, height: 12 })
    await setup.renderOnce()
    await setup.renderOnce()
    // The first row is the "sub" directory and nothing is selected yet.
    expect(setup.captureCharFrame()).toContain("▸ sub")
    expect(setup.captureCharFrame()).not.toContain("beta.md")
    setup.mockInput.pressArrow("right")
    await setup.renderOnce()
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    expect(frame).toContain("▾ sub")
    expect(frame).toContain("beta.md")
    await setup.dispose()
  })

  test("Left selects the first row when nothing is selected", async () => {
    const root = tempDir()
    mkdirSync(path.join(root, "sub"))
    writeFileSync(path.join(root, "sub", "beta.md"), "# Beta\n")
    writeFileSync(path.join(root, "alpha.md"), "# Alpha\n")
    const setup = await renderViewer({ mode: "folder", root, config: {} }, { width: 90, height: 12 })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressArrow("left")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toMatch(/❯\s+▸ sub/)
    await setup.dispose()
  })
})
