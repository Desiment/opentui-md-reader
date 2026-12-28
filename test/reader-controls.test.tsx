import { describe, expect, test } from "bun:test"
import { testRender, useRenderer } from "@opentui/solid"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { StandaloneViewer, type StandaloneViewerProps } from "../src/viewer/app"

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const tempDir = (prefix = "otmd-controls-") => mkdtempSync(path.join(tmpdir(), prefix))

async function renderViewer(
  props: Omit<StandaloneViewerProps, "renderer" | "cwd" | "onExit"> & { onExit?: () => void },
  size: { width: number; height: number },
) {
  const cwd = props.root ?? process.cwd()
  return testRender(() => (
    <StandaloneViewer
      renderer={useRenderer()}
      cwd={cwd}
      onExit={props.onExit ?? (() => {})}
      {...props}
    />
  ), size)
}

function bgOf(frame: ReturnType<Awaited<ReturnType<typeof testRender>>["captureSpans"]>, text: string): number[] | undefined {
  return frame.lines.flatMap((line) => line.spans).find((span) => span.text.includes(text))?.bg.toInts()
}

describe("theme picker and settings", () => {
  test("theme picker live-previews viewer and sample, commits on Enter, restores on Esc", async () => {
    const root = tempDir()
    const file = path.join(root, "x.md")
    writeFileSync(file, "# Heading sample\n\nbody text visible here\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined,
      config: { theme: { name: "light" } },
    }, { width: 200, height: 16 })
    await setup.renderOnce()
    await setup.renderOnce()
    expect(bgOf(setup.captureSpans(), "body text visible")).toEqual([255, 255, 255, 255])
    setup.mockInput.pressKey("t")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Themes")
    expect(setup.captureCharFrame()).toContain("Auto")
    // Current preference light; Down selects dark and live-previews it.
    setup.mockInput.pressArrow("down")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(bgOf(setup.captureSpans(), "body text visible")).toEqual([13, 17, 23, 255])
    expect(setup.captureCharFrame()).toContain("Preview: dark")
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).not.toContain("Themes")
    expect(setup.captureCharFrame()).toContain("theme:dark")
    expect(bgOf(setup.captureSpans(), "body text visible")).toEqual([13, 17, 23, 255])

    // Reopen at committed dark; preview solarized-light then Esc restores dark.
    setup.mockInput.pressKey("t")
    await setup.renderOnce()
    setup.mockInput.pressArrow("down")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Preview: solarized-light")
    expect(bgOf(setup.captureSpans(), "body text visible")).toEqual([253, 246, 227, 255])
    setup.mockInput.pressEscape()
    await wait(100)
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).not.toContain("Themes")
    expect(setup.captureCharFrame()).toContain("theme:dark")
    expect(bgOf(setup.captureSpans(), "body text visible")).toEqual([13, 17, 23, 255])
    await setup.dispose()
  })

  test("auto theme follows renderer theme events and updates while the picker is open", async () => {
    const root = tempDir()
    const file = path.join(root, "x.md")
    writeFileSync(file, "# Auto\n\nbody text here\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined,
      config: { theme: { name: "auto" } },
    }, { width: 200, height: 16 })
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("theme:light (auto)")
    setup.renderer.emit("theme_mode", "dark" as "dark")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("theme:dark (auto)")
    expect(bgOf(setup.captureSpans(), "body text here")).toEqual([13, 17, 23, 255])
    setup.mockInput.pressKey("t")
    await setup.renderOnce()
    await setup.renderOnce()
    // Picker starts on Auto; renderer event updates preview immediately.
    setup.renderer.emit("theme_mode", "light" as "light")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Preview: light")
    expect(bgOf(setup.captureSpans(), "body text here")).toEqual([255, 255, 255, 255])
    setup.mockInput.pressEscape()
    await wait(100)
    await setup.renderOnce()
    await setup.dispose()
  })

  test("auto theme resolves the mode returned by waitForThemeMode", async () => {
    const root = tempDir()
    const file = path.join(root, "x.md")
    writeFileSync(file, "# Wait\n\nbody after wait\n")
    const setup = await testRender(() => {
      const renderer = useRenderer()
      Object.defineProperty(renderer, "waitForThemeMode", {
        configurable: true,
        value: async () => "dark",
      })
      return (
        <StandaloneViewer
          renderer={renderer}
          mode="file"
          root={root}
          notePath={file}
          cwd={root}
          config={{ theme: { name: "auto" } }}
          onExit={() => {}}
        />
      )
    }, { width: 100, height: 14 })
    await setup.renderOnce()
    await wait(10)
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("theme:dark (auto)")
    expect(bgOf(setup.captureSpans(), "body after wait")).toEqual([13, 17, 23, 255])
    await setup.dispose()
  })

  test("settings Theme row cycles the auto + manual preference list and status shows auto", async () => {
    const root = tempDir()
    const file = path.join(root, "x.md")
    writeFileSync(file, "# Settings\n\nbody\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined, config: {},
    }, { width: 90, height: 16 })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("c")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Configuration")
    expect(setup.captureCharFrame()).toContain("Theme: light")
    setup.mockInput.pressArrow("right")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Theme: dark")
    setup.mockInput.pressArrow("left")
    setup.mockInput.pressArrow("left")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Theme: auto")
    expect(setup.captureCharFrame()).toContain("theme:light (auto)")
    setup.mockInput.pressKey("c")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).not.toContain("Configuration")
    expect(setup.captureCharFrame()).toContain("theme:light (auto)")
    await setup.dispose()
  })
})

describe("zen mode", () => {
  test("centers the document in a capped column, hides chrome, and restores anchor and layout", async () => {
    const root = tempDir()
    const file = path.join(root, "zen.md")
    const lines = ["# Zen Top", ""]
    for (let i = 0; i < 20; i++) lines.push(`top body ${i}`, "")
    lines.push("## Zen Middle", "", "zen anchor body text", "")
    for (let i = 0; i < 20; i++) lines.push(`bottom body ${i}`, "")
    writeFileSync(file, lines.join("\n") + "\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined,
      config: { frame: { enabled: true, style: "box" } },
    }, { width: 100, height: 16 })
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Files")
    expect(setup.captureCharFrame()).toContain("theme:light")
    // With the frame border, the first ] reaches the first heading and the
    // second reaches Zen Middle.
    setup.mockInput.pressKey("]")
    await setup.renderOnce()
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("]")
    await setup.renderOnce()
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Zen Middle")
    setup.mockInput.pressKey("z")
    await setup.renderOnce()
    await setup.renderOnce()
    await setup.renderOnce()
    const zenFrame = setup.captureCharFrame().split("\n")
    expect(setup.captureCharFrame()).not.toContain("Files")
    expect(setup.captureCharFrame()).not.toContain("theme:light")
    expect(setup.captureCharFrame()).toContain("Zen Middle")
    const contentLines = zenFrame.filter((line) => line.includes("zen") || line.includes("body") || line.includes("Zen"))
    for (const line of contentLines) {
      const leading = line.length - line.trimStart().length
      expect(leading).toBeGreaterThanOrEqual(11)
      expect(line.replace(/[█▀▄║│]+$/, "").trimEnd().length).toBeLessThanOrEqual(89)
    }
    const sample = contentLines.find((line) => line.includes("zen anchor body text"))
    expect(sample).toBeDefined()
    expect(sample).toContain("zen anchor body text")
    // Exit zen restores chrome and the reading anchor.
    setup.mockInput.pressKey("z")
    await setup.renderOnce()
    await setup.renderOnce()
    await setup.renderOnce()
    const restored = setup.captureCharFrame()
    expect(restored).toContain("Files")
    expect(restored).toContain("theme:light")
    expect(restored).toContain("Zen Middle")
    await setup.dispose()
  })

  test("restores saved sidebar visibility and focus when exiting zen", async () => {
    const root = tempDir()
    const file = path.join(root, "zen.md")
    writeFileSync(file, "# One\n\nbody one\n\n## Two\n\nbody two\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined, config: {},
    }, { width: 80, height: 14 })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("\t")
    setup.mockInput.pressKey("2")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toMatch(/❯\s+One/)
    setup.mockInput.pressKey("z")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).not.toContain("Outline")
    setup.mockInput.pressKey("z")
    await setup.renderOnce()
    await setup.renderOnce()
    // Focus returned to the sidebar, so Down moves outline selection without scrolling the doc.
    setup.mockInput.pressArrow("down")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toMatch(/❯\s+Two/)
    await setup.dispose()
  })
})

describe("path prompt, stdin links, and quit", () => {
  test("path prompt validates errors, switches folders clearing state, and closes on the same root", async () => {
    const base = tempDir()
    const one = path.join(base, "one")
    const two = path.join(base, "two")
    mkdirSync(one)
    mkdirSync(two)
    writeFileSync(path.join(one, "a.md"), "# A\n\nbody a\n")
    writeFileSync(path.join(two, "b.md"), "# B\n\nbody b\n")
    const setup = await renderViewer({ mode: "folder", root: one, config: {} }, { width: 90, height: 16 })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("# A")
    // Same canonical root closes the prompt without clearing the open note.
    setup.mockInput.pressKey("o")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Open folder")
    expect(setup.captureCharFrame()).toContain(one)
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).not.toContain("Open folder")
    expect(setup.captureCharFrame()).toContain("# A")
    // Invalid directory keeps the prompt open with an error.
    setup.mockInput.pressKey("o")
    await setup.renderOnce()
    for (let i = 0; i < one.length; i++) setup.mockInput.pressBackspace()
    await setup.mockInput.typeText(path.join(base, "missing"))
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Open folder")
    expect(setup.captureCharFrame()).toContain("Not a readable directory")
    // Fix path and switch; note, history, recents and overlays are cleared.
    for (let i = 0; i < path.join(base, "missing").length; i++) setup.mockInput.pressBackspace()
    await setup.mockInput.typeText(two)
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    await setup.renderOnce()
    const switched = setup.captureCharFrame()
    expect(switched).toContain("b.md")
    expect(switched).toContain("Folder:")
    expect(switched).not.toContain("# A")
    setup.mockInput.pressKey("p", { ctrl: true })
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("No recent notes")
    await setup.dispose()
  })

  test("stdin mode allows external links, refuses relative note links, and o switches to a folder", async () => {
    const cwd = tempDir()
    writeFileSync(path.join(cwd, "local.md"), "# Local\n")
    const opened: string[] = []
    const setup = await renderViewer({
      mode: "stdin",
      content: "# Stdin\n\n[rel](other.md) and [ext](https://example.com)\n",
      title: "stdin",
      assetBase: cwd,
      config: {},
      openExternal: async (href) => { opened.push(href); return true },
    }, { width: 80, height: 14 })
    // renderViewer cwd defaults to process.cwd(); path prompt uses props.cwd, set via root fallback not available for stdin.
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("f")
    await setup.renderOnce()
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Unsupported link")
    setup.mockInput.pressKey("f")
    await setup.renderOnce()
    setup.mockInput.pressKey("2")
    await wait(20)
    expect(opened).toEqual(["https://example.com"])
    setup.mockInput.pressKey("o")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Open folder")
    await setup.dispose()
  })

  test("q confirms exit and Ctrl+C exits immediately", async () => {
    const root = tempDir()
    const file = path.join(root, "x.md")
    writeFileSync(file, "# X\n")
    let exits = 0
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined, config: {},
      onExit: () => { exits++ },
    }, { width: 60, height: 12 })
    await setup.renderOnce()
    await setup.mockInput.typeText("") // settle
    setup.mockInput.pressKey("q")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Quit viewer?")
    setup.mockInput.pressKey("n")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).not.toContain("Quit viewer?")
    setup.mockInput.pressKey("q")
    await setup.renderOnce()
    setup.mockInput.pressKey("y")
    expect(exits).toBe(1)
    setup.mockInput.pressCtrlC()
    expect(exits).toBe(2)
    await setup.dispose()
  })
})
