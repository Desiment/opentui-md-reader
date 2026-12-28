import { createCliRenderer } from "@opentui/core"
import { render } from "@opentui/solid"
import { readFileSync, realpathSync, statSync } from "node:fs"
import path from "node:path"
import { loadRendererConfig } from "opentui-markdown-render"
import { cliUsage, parseCliArgs } from "../src/cli"
import { isReadableDirectory } from "../src/files/discovery"
import { StandaloneViewer } from "../src/viewer/app"

const manifest = await Bun.file(new URL("../package.json", import.meta.url)).json() as { version: string }

function fail(message: string): never {
  console.error(`otmd: ${message}`)
  console.error("Try 'otmd --help' for usage.")
  process.exit(2)
}

let command
try {
  command = parseCliArgs(process.argv.slice(2))
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}

if (command.kind === "help") {
  process.stdout.write(cliUsage)
  process.exit(0)
}
if (command.kind === "version") {
  process.stdout.write(`${manifest.version}\n`)
  process.exit(0)
}

type ResolvedInvocation =
  | { readonly mode: "folder"; readonly root: string }
  | { readonly mode: "file"; readonly root: string; readonly notePath: string; readonly content: string }
  | { readonly mode: "stdin"; readonly content: string; readonly cwd: string }

function resolveInvocation(argument: string | undefined): ResolvedInvocation {
  if (argument === "-") {
    return { mode: "stdin", content: "", cwd: process.cwd() }
  }
  if (argument === undefined) {
    if (!process.stdin.isTTY) {
      return { mode: "stdin", content: "", cwd: process.cwd() }
    }
    const root = canonicalRoot(process.cwd())
    return { mode: "folder", root }
  }
  const filePath = path.resolve(argument)
  let stats
  try {
    stats = statSync(filePath)
  } catch {
    fail(`file not found: ${filePath}`)
  }
  if (stats.isDirectory()) {
    const root = canonicalRoot(filePath)
    return { mode: "folder", root }
  }
  if (!stats.isFile()) fail(`not a readable file or directory: ${filePath}`)
  const content = readExplicitFile(filePath)
  const root = realpathSync(path.dirname(filePath))
  const notePath = path.join(root, path.basename(filePath))
  return { mode: "file", root, notePath, content }
}

function canonicalRoot(directory: string): string {
  let root: string
  try {
    root = realpathSync(directory)
  } catch {
    fail(`unable to open directory: ${directory}`)
  }
  if (!isReadableDirectory(root)) fail(`unable to open directory: ${directory}`)
  return root
}

function readExplicitFile(filePath: string): string {
  let bytes: Buffer
  try {
    bytes = readFileSync(filePath)
  } catch (error) {
    fail(`unable to read ${filePath}: ${error instanceof Error ? error.message : String(error)}`)
  }
  return new TextDecoder("utf-8").decode(bytes)
}

const invocation = resolveInvocation(command.file)
let resolved: ResolvedInvocation
if (invocation.mode === "stdin") {
  const content = command.file === undefined && !process.stdin.isTTY
    ? await new Response(Bun.stdin).text()
    : command.file === "-"
      ? await new Response(Bun.stdin).text()
      : invocation.content
  resolved = { mode: "stdin", content, cwd: invocation.cwd }
} else {
  resolved = invocation
}

const config = loadRendererConfig(command.configPath, process.cwd(), { discover: command.discoverConfig })
const renderer = await createCliRenderer({})
const onExit = () => {
  renderer.destroy()
  process.exit(0)
}

const props = resolved.mode === "stdin"
  ? {
      renderer,
      mode: "stdin" as const,
      content: resolved.content,
      title: "stdin",
      assetBase: resolved.cwd,
      cwd: resolved.cwd,
      config,
      onExit,
    }
  : resolved.mode === "folder"
    ? {
        renderer,
        mode: "folder" as const,
        root: resolved.root,
        cwd: process.cwd(),
        config,
        onExit,
      }
    : {
        renderer,
        mode: "file" as const,
        root: resolved.root,
        notePath: resolved.notePath,
        content: resolved.content,
        title: path.basename(resolved.notePath),
        assetBase: resolved.root,
        cwd: process.cwd(),
        config,
        onExit,
      }

await render(() => <StandaloneViewer {...props} />, renderer)
