import { lstatSync } from "node:fs"
import path from "node:path"
import type { Document } from "opentui-markdown-render"
import { extractOutline, type OutlineHeading } from "./model"

export type LinkContext = {
  readonly mode: "stdin" | "file" | "folder"
  readonly root?: string
  readonly notePath?: string
}

export type ResolvedLink =
  | { readonly kind: "external"; readonly href: string }
  | { readonly kind: "note"; readonly path: string; readonly fragment: string | undefined }
  | { readonly kind: "error"; readonly message: string; readonly keepView: boolean }

export function githubSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
}

export function sluggedHeadingKeys(headings: readonly Pick<OutlineHeading, "text">[]): string[] {
  const counts = new Map<string, number>()
  return headings.map((heading) => {
    const slug = githubSlug(heading.text)
    const count = counts.get(slug) ?? 0
    counts.set(slug, count + 1)
    return count === 0 ? slug : `${slug}-${count}`
  })
}

export function findHeadingForFragment(
  document: Document,
  fragment: string,
): { readonly index: number; readonly heading: OutlineHeading } | undefined {
  const headings = extractOutline(document)
  let decoded = fragment
  try {
    decoded = decodeURIComponent(fragment)
  } catch {
    decoded = fragment
  }
  const keys = sluggedHeadingKeys(headings)
  for (let index = 0; index < headings.length; index++) {
    if (keys[index] === fragment || keys[index] === decoded) {
      return { index, heading: headings[index]! }
    }
  }
  for (let index = 0; index < headings.length; index++) {
    if (headings[index]!.text === fragment || headings[index]!.text === decoded) {
      return { index, heading: headings[index]! }
    }
  }
  return undefined
}

const schemePattern = /^([A-Za-z][A-Za-z0-9+.-]*):/

export function resolveLink(href: string, context: LinkContext): ResolvedLink {
  const value = href.trim()
  if (!value) return { kind: "error", message: "Unsupported link", keepView: true }
  const scheme = schemePattern.exec(value)
  if (scheme) {
    const name = scheme[1]!.toLowerCase()
    if (name === "http" || name === "https" || name === "mailto") {
      return { kind: "external", href: value }
    }
    return { kind: "error", message: "Unsupported link", keepView: true }
  }
  if (value.startsWith("//") || path.isAbsolute(value.split("#", 1)[0]!)) {
    return { kind: "error", message: "Unsupported link", keepView: true }
  }
  if (context.mode === "stdin" || !context.root || !context.notePath) {
    return { kind: "error", message: "Unsupported link", keepView: true }
  }
  const hashIndex = value.indexOf("#")
  const rawPath = hashIndex === -1 ? value : value.slice(0, hashIndex)
  const rawFragment = hashIndex === -1 ? undefined : value.slice(hashIndex + 1)
  const fragment = rawFragment !== undefined && rawFragment !== "" ? rawFragment : undefined
  let decodedPath = rawPath
  try {
    decodedPath = decodeURIComponent(rawPath)
  } catch {
    decodedPath = rawPath
  }
  if (!/\.(md|markdown)$/i.test(decodedPath)) {
    return { kind: "error", message: "Unsupported link", keepView: true }
  }
  const root = path.resolve(context.root)
  const target = path.resolve(path.dirname(context.notePath), decodedPath)
  const relative = path.relative(root, target)
  if (relative === "" || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return { kind: "error", message: "Link outside folder", keepView: true }
  }

  // Walk every path segment from the folder root. Any symlink segment,
  // including the target itself, is refused.
  let current = root
  const segments = relative.split(path.sep)
  for (const segment of segments) {
    current = path.join(current, segment)
    let stats
    try {
      stats = lstatSync(current)
    } catch {
      return { kind: "error", message: "Link target not found", keepView: true }
    }
    if (stats.isSymbolicLink()) {
      return { kind: "error", message: "Unsupported link", keepView: true }
    }
    if (current !== target && !stats.isDirectory()) {
      return { kind: "error", message: "Unsupported link", keepView: true }
    }
  }
  let finalStats
  try {
    finalStats = lstatSync(target)
  } catch {
    return { kind: "error", message: "Link target not found", keepView: true }
  }
  if (!finalStats.isFile() || finalStats.isSymbolicLink()) {
    return { kind: "error", message: "Unsupported link", keepView: true }
  }
  return { kind: "note", path: target, fragment }
}

export type ExternalOpener = (href: string) => Promise<boolean>

type SpawnResult = {
  unref?: () => void
  exited?: Promise<number>
}

export type SpawnLike = (command: readonly string[], options?: Record<string, unknown>) => SpawnResult

function defaultSpawn(command: readonly string[], options?: Record<string, unknown>): SpawnResult {
  const bun = (globalThis as unknown as { Bun?: { spawn: (cmd: readonly string[], opts?: Record<string, unknown>) => SpawnResult } }).Bun
  if (!bun) throw new Error("Bun runtime unavailable")
  return bun.spawn([...command], options)
}

export function externalCommand(href: string, platform: string = process.platform): string[] {
  if (platform === "darwin") return ["open", href]
  if (platform === "win32") return ["cmd", "/c", "start", "", href]
  return ["xdg-open", href]
}

export function createExternalOpener(
  spawn: SpawnLike = defaultSpawn,
  platform: string = process.platform,
): ExternalOpener {
  return async (href: string) => {
    try {
      const child = spawn(externalCommand(href, platform), {
        detached: true,
        stdio: ["ignore", "ignore", "ignore"],
      })
      child.unref?.()
      return true
    } catch {
      return false
    }
  }
}
