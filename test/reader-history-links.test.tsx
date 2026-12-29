import { describe, expect, test } from "bun:test"
import { testRender, useRenderer } from "@opentui/solid"
import { mkdtempSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { StandaloneViewer, type StandaloneViewerProps } from "../src/viewer/app"

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const tempDir = (prefix = "otmd-history-") => mkdtempSync(path.join(tmpdir(), prefix))

async function renderViewer(
  props: Omit<StandaloneViewerProps, "renderer" | "cwd" | "onExit">,
  size: { width: number; height: number },
) {
  const cwd = props.root ?? process.cwd()
  return testRender(() => (
    <StandaloneViewer renderer={useRenderer()} cwd={cwd} onExit={() => {}} {...props} />
  ), size)
}

async function openThroughSwitcher(
  setup: Awaited<ReturnType<typeof renderViewer>>,
  query: string,
): Promise<void> {
  setup.mockInput.pressKey("p", { ctrl: true })
  await setup.renderOnce()
  await setup.mockInput.typeText(query)
  await setup.renderOnce()
  setup.mockInput.pressEnter()
  await setup.renderOnce()
  await setup.renderOnce()
}

describe("history navigation", () => {
  test("going back skips an unavailable target and reports it", async () => {
    const root = tempDir()
    const first = path.join(root, "a.md")
    const second = path.join(root, "b.md")
    writeFileSync(first, "# A\n\na body\n")
    writeFileSync(second, "# B\n\nb body\n")
    const setup = await renderViewer({ mode: "folder", root, config: {} }, { width: 90, height: 14 })
    await setup.renderOnce()
    await setup.renderOnce()
    await openThroughSwitcher(setup, "a")
    expect(setup.captureCharFrame()).toContain("a body")
    await openThroughSwitcher(setup, "b")
    expect(setup.captureCharFrame()).toContain("b body")

    // The history target disappears before it can be restored.
    unlinkSync(first)
    setup.mockInput.pressKey("h", { shift: true })
    await wait(80)
    await setup.renderOnce()
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    expect(frame).toContain("History target unavailable")
    // The unavailable target is skipped and the current note stays open.
    expect(frame).toContain("b body")
    expect(frame).not.toContain("a body")
    await setup.dispose()
  })
})

describe("link picker", () => {
  test("a link with an unmatched fragment still opens the target note and reports it", async () => {
    const root = tempDir()
    const source = path.join(root, "a.md")
    const target = path.join(root, "b.md")
    writeFileSync(source, "# A\n\n[b](b.md#no-such-heading)\n")
    writeFileSync(target, "# B\n\nb body\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: source, content: undefined, config: {},
    }, { width: 80, height: 14 })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("f")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("1 b → b.md#no-such-heading")
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    await setup.renderOnce()
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    expect(frame).toContain("b body")
    expect(frame).toContain("Heading not found")
    await setup.dispose()
  })

  test("links inside blockquotes, lists and tables are listed", async () => {
    const root = tempDir()
    const source = path.join(root, "a.md")
    writeFileSync(source, [
      "# A", "",
      "> [quoted](q.md)", "",
      "- [listed](l.md)", "",
      "| head |", "| --- |", "| [cell](t.md) |", "",
    ].join("\n"))
    const setup = await renderViewer({
      mode: "file", root, notePath: source, content: undefined, config: {},
    }, { width: 80, height: 16 })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("f")
    await setup.renderOnce()
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    expect(frame).toContain("1 quoted → q.md")
    expect(frame).toContain("2 listed → l.md")
    expect(frame).toContain("3 cell → t.md")
    await setup.dispose()
  })
})
