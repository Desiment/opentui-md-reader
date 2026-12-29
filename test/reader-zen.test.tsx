import { describe, expect, test } from "bun:test"
import { testRender, useRenderer } from "@opentui/solid"
import { mkdtempSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { StandaloneViewer, type StandaloneViewerProps } from "../src/viewer/app"

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const tempDir = (prefix = "otmd-zen-") => mkdtempSync(path.join(tmpdir(), prefix))

async function renderViewer(
  props: Omit<StandaloneViewerProps, "renderer" | "cwd" | "onExit">,
  size: { width: number; height: number },
) {
  const cwd = props.root ?? process.cwd()
  return testRender(() => (
    <StandaloneViewer renderer={useRenderer()} cwd={cwd} onExit={() => {}} {...props} />
  ), size)
}

describe("zen mode", () => {
  test("zen hides the frame and status line without mutating the saved settings", async () => {
    const root = tempDir()
    const file = path.join(root, "zen.md")
    writeFileSync(file, "# Zen\n\nzen body\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined,
      config: { frame: { enabled: true, style: "box" } },
    }, { width: 80, height: 14 })
    await setup.renderOnce()
    await setup.renderOnce()
    // The saved frame border and the status line are rendered before zen.
    expect(setup.captureCharFrame()).toContain("┌")
    expect(setup.captureCharFrame()).toContain("theme:light")

    setup.mockInput.pressKey("z")
    await setup.renderOnce()
    await setup.renderOnce()
    const zen = setup.captureCharFrame()
    expect(zen).toContain("zen body")
    expect(zen).not.toContain("┌")
    expect(zen).not.toContain("theme:light")
    // Zen hides the sidebar entirely and Tab must not resurrect it.
    expect(zen).not.toContain("Files")
    setup.mockInput.pressKey("\t")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).not.toContain("Files")

    // Leaving zen restores the saved frame and status line.
    setup.mockInput.pressKey("z")
    await setup.renderOnce()
    await setup.renderOnce()
    const restored = setup.captureCharFrame()
    expect(restored).toContain("┌")
    expect(restored).toContain("theme:light")
    expect(restored).toContain("zen body")
    await setup.dispose()
  })

  test("overlays and toasts stay visible in zen", async () => {
    const root = tempDir()
    const file = path.join(root, "zen.md")
    writeFileSync(file, "# Zen\n\n[link](other.md)\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined, config: {},
    }, { width: 80, height: 14 })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("z")
    await setup.renderOnce()
    await setup.renderOnce()

    // The settings overlay opens over the zen document.
    setup.mockInput.pressKey("c")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Configuration")
    setup.mockInput.pressKey("c")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).not.toContain("Configuration")

    // The link picker and the quick switcher open too.
    setup.mockInput.pressKey("f")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Links")
    setup.mockInput.pressEscape()
    await wait(120)
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("p", { ctrl: true })
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Quick switcher")
    setup.mockInput.pressEscape()
    await wait(120)
    await setup.renderOnce()
    await setup.renderOnce()

    // A toast is shown over the zen document.
    setup.mockInput.pressKey("h", { shift: true })
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("No history")
    await setup.dispose()
  })

  test("the deleted banner stays visible in zen", async () => {
    const root = tempDir()
    const file = path.join(root, "zen.md")
    writeFileSync(file, "# Zen\n\nzen body\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined, config: {},
      watchDebounceMs: 20,
    }, { width: 80, height: 14 })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("z")
    await setup.renderOnce()
    await setup.renderOnce()
    unlinkSync(file)
    await wait(250)
    await setup.renderOnce()
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    expect(frame).toContain("Deleted on disk")
    expect(frame).toContain("zen body")
    await setup.dispose()
  })
})
