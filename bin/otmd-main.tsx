import { createCliRenderer } from "@opentui/core"
import { render } from "@opentui/solid"
import path from "node:path"
import { loadRendererConfig } from "opentui-markdown-render"
import { cliUsage, parseCliArgs } from "../src/cli"
import { resolveInvocation, type ResolvedInvocation } from "../src/invocation"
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

let resolved: ResolvedInvocation
try {
  resolved = await resolveInvocation({
    argument: command.file,
    cwd: process.cwd(),
    isTTY: Boolean(process.stdin.isTTY),
    readStdin: () => new Response(Bun.stdin).text(),
  })
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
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
