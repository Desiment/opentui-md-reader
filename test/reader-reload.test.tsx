import { describe, expect, test } from "bun:test"
import { testRender, useRenderer } from "@opentui/solid"
import { mkdirSync, mkdtempSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { StandaloneViewer, type StandaloneViewerProps } from "../src/viewer/app"

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const tempDir = (prefix = "otmd-reload-") => mkdtempSync(path.join(tmpdir(), prefix))

async function renderViewer(
  props: Omit<StandaloneViewerProps, "renderer" | "cwd" | "onExit">,
  size: { width: number; height: number } = { width: 80, height: 14 },
) {
  const cwd = props.root ?? process.cwd()
  return testRender(() => (
    <StandaloneViewer renderer={useRenderer()} cwd={cwd} onExit={() => {}} {...props} />
  ), size)
}

async function settle(setup: Awaited<ReturnType<typeof testRender>>, ms: number, renders = 3) {
  await wait(ms)
  for (let i = 0; i < renders; i++) await setup.renderOnce()
}

describe("live reload and filesystem sync", () => {
  test("changed bytes reload with a toast while preserving the reading anchor and find state", async () => {
    const root = tempDir()
    const file = path.join(root, "long.md")
    const build = (prefix: string[], suffix: string) => [
      "# Top", "",
      ...prefix.flatMap((line) => [line, ""]),
      "needle early", "",
      ...Array.from({ length: 25 }, (_, i) => [`filler ${i}`, ""]).flat(),
      "## Middle", "", "needle middle", "",
      ...Array.from({ length: 10 }, (_, i) => [`after ${i}`, ""]).flat(),
      suffix,
    ].join("\n") + "\n"
    writeFileSync(file, build([], "tail"))
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined, config: {},
      watchDebounceMs: 20,
    })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("]")
    await setup.renderOnce()
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Middle")
    // Activate find on the middle match unit by scrolling there first.
    setup.mockInput.pressKey("/")
    await setup.renderOnce()
    await setup.mockInput.typeText("needle")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Find: needle")
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    writeFileSync(file, build(["new intro", "more intro"], "changed tail"))
    await settle(setup, 250)
    const frame = setup.captureCharFrame()
    expect(frame).toContain("Reloaded")
    expect(frame).toContain("Middle")
    expect(frame).not.toContain("needle early")
    setup.mockInput.pressKey("G")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("changed tail")
    await setup.dispose()
  })


  test("first external edit to a non-open file refreshes its switcher index", async () => {
    const root = tempDir()
    writeFileSync(path.join(root, "alpha.md"), "# Alpha\n\nalpha body\n")
    const other = path.join(root, "other.md")
    writeFileSync(other, "# Obsolete Unique Heading\n\nold other body\n")
    const setup = await renderViewer({
      mode: "folder", root, config: {}, watchDebounceMs: 20,
    }, { width: 90, height: 16 })
    await setup.renderOnce()
    await setup.renderOnce()
    await wait(150)
    await setup.renderOnce()
    setup.mockInput.pressKey("p", { ctrl: true })
    await setup.renderOnce()
    await setup.mockInput.typeText("obsolete")
    await wait(50)
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("heading: Obsolete Unique Heading")
    setup.mockInput.pressEscape()
    await wait(100)
    await setup.renderOnce()
    // First edit to a file that is not open: the index must be invalidated.
    writeFileSync(other, "# Fresh Unique Heading\n\nnew other body with more text\n")
    await settle(setup, 250)
    setup.mockInput.pressKey("p", { ctrl: true })
    await setup.renderOnce()
    await setup.mockInput.typeText("obsolete")
    await wait(50)
    await setup.renderOnce()
    expect(setup.captureCharFrame()).not.toContain("Obsolete Unique Heading")
    setup.mockInput.pressEscape()
    await wait(100)
    await setup.renderOnce()
    setup.mockInput.pressKey("p", { ctrl: true })
    await setup.renderOnce()
    await setup.mockInput.typeText("fresh unique")
    await wait(50)
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("heading: Fresh Unique Heading")
    await setup.dispose()
  })

  test("a BOM file with unchanged bytes does not report a reload", async () => {
    const root = tempDir()
    const file = path.join(root, "bom.md")
    const bytes = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from("# Bom\n\nbom body\n", "utf8"),
    ])
    writeFileSync(file, bytes)
    const decoded = new TextDecoder("utf-8").decode(bytes)
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: decoded, config: {},
      watchDebounceMs: 20,
    })
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("bom body")
    writeFileSync(file, bytes)
    await settle(setup, 250)
    const frame = setup.captureCharFrame()
    expect(frame).not.toContain("Reloaded")
    expect(frame).toContain("bom body")
    await setup.dispose()
  })

  test("find reload recovers from zero matches to the first new match", async () => {
    const root = tempDir()
    const file = path.join(root, "find-reload.md")
    writeFileSync(file, "# Start\n\nnothing here\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined, config: {},
      watchDebounceMs: 20,
    })
    await setup.renderOnce()
    await setup.renderOnce()
    setup.mockInput.pressKey("/")
    await setup.renderOnce()
    await setup.mockInput.typeText("target")
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Find: target")
    expect(setup.captureCharFrame()).toContain("0/0")
    writeFileSync(file, "# Start\n\ntarget one\n\ntarget two\n")
    await settle(setup, 250)
    const frame = setup.captureCharFrame()
    expect(frame).toContain("Find: target")
    expect(frame).toContain("1/2")
    await setup.dispose()
  })

  test("unchanged raw bytes produce no reload toast or content swap", async () => {
    const root = tempDir()
    const file = path.join(root, "same.md")
    const content = "# Same\n\noriginal body\n"
    writeFileSync(file, content)
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined, config: {},
      watchDebounceMs: 20,
    })
    await setup.renderOnce()
    await setup.renderOnce()
    writeFileSync(file, content)
    await settle(setup, 200)
    const frame = setup.captureCharFrame()
    expect(frame).not.toContain("Reloaded")
    expect(frame).toContain("original body")
    await setup.dispose()
  })

  test("delete shows a persistent deleted banner and removes the note from tree/switcher; recreate reloads", async () => {
    const root = tempDir()
    const file = path.join(root, "note.md")
    writeFileSync(file, "# Live\n\nold body\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined, config: {},
      watchDebounceMs: 20,
    }, { width: 80, height: 14 })
    await setup.renderOnce()
    await setup.renderOnce()
    unlinkSync(file)
    await settle(setup, 250)
    const deletedFrame = setup.captureCharFrame()
    expect(deletedFrame).toContain("Deleted on disk")
    expect(deletedFrame).toContain("old body")
    expect(deletedFrame).toContain("No Markdown files")
    setup.mockInput.pressKey("p", { ctrl: true })
    await setup.renderOnce()
    await setup.mockInput.typeText("note")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).not.toContain("note: note")
    setup.mockInput.pressEscape()
    await wait(100)
    await setup.renderOnce()
    writeFileSync(file, "# Live\n\nrecreated body\n")
    await settle(setup, 250)
    const recreatedFrame = setup.captureCharFrame()
    expect(recreatedFrame).not.toContain("Deleted on disk")
    expect(recreatedFrame).toContain("recreated body")
    expect(recreatedFrame).toContain("note.md")
    await setup.dispose()
  })


  test("renaming the open note keeps old content with deleted banner and adds the new file", async () => {
    const root = tempDir()
    const oldFile = path.join(root, "old.md")
    const newFile = path.join(root, "new.md")
    writeFileSync(oldFile, "# Old\n\nold content\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: oldFile, content: undefined, config: {},
      watchDebounceMs: 20,
    })
    await setup.renderOnce()
    await setup.renderOnce()
    renameSync(oldFile, newFile)
    await settle(setup, 250)
    const renamed = setup.captureCharFrame()
    expect(renamed).toContain("Deleted on disk")
    expect(renamed).toContain("old content")
    expect(renamed).toContain("new.md")
    // The old tree row is gone (the status title still names the old note).
    expect(renamed).not.toMatch(/❯\s+old\.md/)
    // Opening the renamed note clears the deleted banner.
    setup.mockInput.pressKey("p", { ctrl: true })
    await setup.renderOnce()
    await setup.mockInput.typeText("new")
    await setup.renderOnce()
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    await setup.renderOnce()
    const opened = setup.captureCharFrame()
    expect(opened).not.toContain("Deleted on disk")
    expect(opened).toContain("old content")
    expect(opened).toContain("new.md · theme")
    await setup.dispose()
  })

  test("folder watching adds, renames and removes entries within the debounce window", async () => {
    const root = tempDir()
    const setup = await renderViewer({
      mode: "folder", root, config: {}, watchDebounceMs: 20,
    }, { width: 80, height: 14 })
    await setup.renderOnce()
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("No Markdown files")
    writeFileSync(path.join(root, "first.md"), "# First\n")
    await settle(setup, 200)
    expect(setup.captureCharFrame()).toContain("first.md")
    renameSync(path.join(root, "first.md"), path.join(root, "renamed.md"))
    await settle(setup, 200)
    let frame = setup.captureCharFrame()
    expect(frame).toContain("renamed.md")
    expect(frame).not.toContain("first.md")
    unlinkSync(path.join(root, "renamed.md"))
    await settle(setup, 200)
    frame = setup.captureCharFrame()
    expect(frame).not.toContain("renamed.md")
    expect(frame).toContain("No Markdown files")
    await setup.dispose()
  })

  test("falls back to polling when fs.watch cannot be installed", async () => {
    const root = tempDir()
    const file = path.join(root, "poll.md")
    writeFileSync(file, "# Poll\n\nbefore\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined, config: {},
      watchDebounceMs: 20,
      watchPollIntervalMs: 40,
      watchFactory: () => { throw new Error("too many watches") },
    })
    await setup.renderOnce()
    await setup.renderOnce()
    writeFileSync(file, "# Poll\n\nafter polling\n")
    await settle(setup, 200)
    expect(setup.captureCharFrame()).toContain("after polling")
    await setup.dispose()
  })

  test("failed reads keep content and show an error; a later event retries", async () => {
    const root = tempDir()
    const file = path.join(root, "note.md")
    writeFileSync(file, "# Fail\n\nkept body\n")
    const setup = await renderViewer({
      mode: "file", root, notePath: file, content: undefined, config: {},
      watchDebounceMs: 20,
    })
    await setup.renderOnce()
    await setup.renderOnce()
    unlinkSync(file)
    mkdirSync(file)
    await settle(setup, 250)
    const failed = setup.captureCharFrame()
    expect(failed).toContain("Unable to read note.md")
    expect(failed).toContain("kept body")
    rmdirSync(file)
    writeFileSync(file, "# Fail\n\nrecovered body\n")
    await settle(setup, 250)
    const recovered = setup.captureCharFrame()
    expect(recovered).toContain("recovered body")
    expect(recovered).not.toContain("Deleted on disk")
    await setup.dispose()
  })

  test("stdin mode installs no filesystem watcher", async () => {
    let calls = 0
    const setup = await renderViewer({
      mode: "stdin",
      content: "# Stdin\n\nbody\n",
      title: "stdin",
      assetBase: process.cwd(),
      config: {},
      watchFactory: () => { calls++; throw new Error("should not watch") },
    })
    await setup.renderOnce()
    await setup.renderOnce()
    expect(calls).toBe(0)
    await setup.dispose()
  })
})
