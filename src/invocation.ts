import { readFileSync, realpathSync, statSync } from "node:fs"
import path from "node:path"
import { isReadableDirectory } from "./files/discovery"

export type ResolvedInvocation =
  | { readonly mode: "folder"; readonly root: string }
  | { readonly mode: "file"; readonly root: string; readonly notePath: string; readonly content: string }
  | { readonly mode: "stdin"; readonly content: string; readonly cwd: string }

export type InvocationOptions = {
  // The path argument, or undefined for a bare invocation. "-" means stdin.
  readonly argument: string | undefined
  // Working directory used for relative arguments and bare invocations.
  readonly cwd: string
  // True when stdin is an interactive terminal.
  readonly isTTY: boolean
  // Reads piped stdin; only called for stdin invocations.
  readonly readStdin: () => Promise<string>
}

// Resolves what an `otmd` invocation opens: the folder browser, a single note,
// or the stdin buffer. Folder roots are canonicalized with `realpath`.
export async function resolveInvocation(options: InvocationOptions): Promise<ResolvedInvocation> {
  const { argument, cwd, isTTY, readStdin } = options
  if (argument === "-" || (argument === undefined && !isTTY)) {
    return { mode: "stdin", content: await readStdin(), cwd }
  }
  if (argument === undefined) {
    return { mode: "folder", root: canonicalRoot(cwd) }
  }
  const filePath = path.resolve(cwd, argument)
  let stats
  try {
    stats = statSync(filePath)
  } catch {
    throw new Error(`file not found: ${filePath}`)
  }
  if (stats.isDirectory()) {
    return { mode: "folder", root: canonicalRoot(filePath) }
  }
  if (!stats.isFile()) throw new Error(`not a readable file or directory: ${filePath}`)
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
    throw new Error(`unable to open directory: ${directory}`)
  }
  if (!isReadableDirectory(root)) throw new Error(`unable to open directory: ${directory}`)
  return root
}

function readExplicitFile(filePath: string): string {
  let bytes: Buffer
  try {
    bytes = readFileSync(filePath)
  } catch (error) {
    throw new Error(`unable to read ${filePath}: ${error instanceof Error ? error.message : String(error)}`)
  }
  return new TextDecoder("utf-8").decode(bytes)
}
