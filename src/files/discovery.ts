import { accessSync, constants, lstatSync, readdirSync, type Stats } from "node:fs"
import path from "node:path"

export const MAX_DISCOVERY_DEPTH = 16
export const MAX_ENTRIES_PER_DIRECTORY = 2000
export const MAX_DISCOVERY_FILES = 5000

// User-facing notices for a discovery result. The truncated notice is shown
// once per folder; unreadable items are aggregated into a single notice.
export const TRUNCATED_NOTICE = "Folder listing truncated"

export function unreadableNotice(count: number): string {
  return `Skipped ${count} unreadable items`
}

export type DiscoveryNode = {
  readonly name: string
  readonly path: string
  readonly kind: "dir" | "file"
  readonly children: readonly DiscoveryNode[]
}

export type DiscoveryOptions = {
  readonly maxDepth?: number
  readonly maxEntriesPerDirectory?: number
  readonly maxFiles?: number
}

export type DiscoveryResult = {
  readonly root: string
  readonly tree: DiscoveryNode
  // Relative POSIX paths in deterministic DFS order.
  readonly files: readonly string[]
  // Directories visited (relative POSIX paths, including "" for the root).
  readonly directories: readonly string[]
  readonly truncated: boolean
  readonly unreadable: number
}

export function isMarkdownName(name: string): boolean {
  return /\.(md|markdown)$/i.test(name)
}

function compareNames(a: string, b: string): number {
  const al = a.toLowerCase()
  const bl = b.toLowerCase()
  if (al < bl) return -1
  if (al > bl) return 1
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

type Candidate = {
  readonly name: string
  readonly kind: "dir" | "file"
  readonly stats: Stats
}

function directoryEntries(directory: string, unreadable: { count: number }): Candidate[] {
  let names: string[]
  try {
    names = readdirSync(directory)
  } catch {
    unreadable.count++
    return []
  }
  const candidates: Candidate[] = []
  for (const name of names) {
    if (name.startsWith(".")) continue
    if (name === "node_modules") continue
    let stats: Stats
    try {
      stats = lstatSync(path.join(directory, name))
    } catch {
      unreadable.count++
      continue
    }
    if (stats.isSymbolicLink()) continue
    if (stats.isDirectory()) {
      candidates.push({ name, kind: "dir", stats })
    } else if (stats.isFile() && isMarkdownName(name)) {
      candidates.push({ name, kind: "file", stats })
    } else if (!stats.isDirectory() && !stats.isFile()) {
      // Sockets, fifos, devices are not files we can read as notes.
      continue
    }
  }
  candidates.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1
    return compareNames(a.name, b.name)
  })
  return candidates
}

function fileReadable(file: string): boolean {
  try {
    accessSync(file, constants.R_OK)
    return true
  } catch {
    return false
  }
}

export function discoverFolder(root: string, options: DiscoveryOptions = {}): DiscoveryResult {
  const maxDepth = options.maxDepth ?? MAX_DISCOVERY_DEPTH
  const maxEntriesPerDirectory = options.maxEntriesPerDirectory ?? MAX_ENTRIES_PER_DIRECTORY
  const maxFiles = options.maxFiles ?? MAX_DISCOVERY_FILES
  const files: string[] = []
  const directories: string[] = []
  const unreadable = { count: 0 }
  let truncated = false
  let aborted = false

  const scan = (directory: string, relative: string, depth: number): DiscoveryNode[] => {
    if (aborted) return []
    directories.push(relative)
    const all = directoryEntries(directory, unreadable)
    let candidates = all
    // The per-directory cap is applied to eligible entries after exclusions
    // and sorting, so truncation is deterministic.
    if (candidates.length > maxEntriesPerDirectory) {
      truncated = true
      candidates = candidates.slice(0, maxEntriesPerDirectory)
    }
    const nodes: DiscoveryNode[] = []
    for (const candidate of candidates) {
      if (aborted) break
      const childRelative = relative ? `${relative}/${candidate.name}` : candidate.name
      if (candidate.kind === "dir") {
        const childDepth = depth + 1
        if (childDepth >= maxDepth) {
          truncated = true
          continue
        }
        const children = scan(path.join(directory, candidate.name), childRelative, childDepth)
        // A directory with no eligible Markdown files is omitted.
        if (children.length === 0) continue
        nodes.push({ name: candidate.name, path: childRelative, kind: "dir", children })
      } else {
        if (depth + 1 > maxDepth) {
          truncated = true
          continue
        }
        const absolute = path.join(directory, candidate.name)
        if (!fileReadable(absolute)) {
          unreadable.count++
          continue
        }
        if (files.length >= maxFiles) {
          truncated = true
          aborted = true
          break
        }
        files.push(childRelative)
        nodes.push({ name: candidate.name, path: childRelative, kind: "file", children: [] })
      }
    }
    return nodes
  }

  const children = scan(root, "", 0)
  // The root is always present even when it is empty.
  const tree: DiscoveryNode = { name: "", path: "", kind: "dir", children }
  return {
    root,
    tree,
    files,
    directories,
    truncated,
    unreadable: unreadable.count,
  }
}

export function isReadableDirectory(directory: string): boolean {
  try {
    const stats = lstatSync(directory)
    if (!stats.isDirectory()) return false
    // Readdir is the real check: access bits alone are not enough under a
    // restrictive sandbox or mount.
    readdirSync(directory)
    return true
  } catch {
    return false
  }
}
