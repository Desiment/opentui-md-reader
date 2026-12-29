import type { IndexedFile, IndexedHeading, IndexedLine } from "../files/index"
import { indexDocumentText } from "../files/index"

export const SWITCHER_RESULT_CAP = 100
export const SWITCHER_RECENTS_CAP = 10

export type SwitcherResult =
  | {
      readonly kind: "note"
      readonly path: string | null
      readonly relativePath: string
      readonly label: string
      readonly line?: number
      readonly offset: number
    }
  | {
      readonly kind: "heading"
      readonly path: string | null
      readonly relativePath: string
      readonly label: string
      readonly line: number
      readonly offset: number
      readonly level: number
    }
  | {
      readonly kind: "line"
      readonly path: string | null
      readonly relativePath: string
      readonly label: string
      readonly line: number
      readonly offset: number
    }

export type SwitcherSearchOptions = {
  readonly query: string
  readonly files: readonly string[]
  readonly currentPath: string | null
  readonly recents: readonly string[]
  readonly index: (relativePath: string) => IndexedFile | undefined
  readonly stdin?: {
    readonly headings: readonly IndexedHeading[]
    readonly lines: readonly IndexedLine[]
  }
  readonly cap?: number
}

export type SwitcherSearchResult = {
  readonly results: readonly SwitcherResult[]
  readonly truncated: boolean
  readonly notice?: string
}

export function stripMarkdownExtension(relativePath: string): string {
  return relativePath.replace(/\.(md|markdown)$/i, "")
}

function pathKey(relativePath: string): string {
  return relativePath.replaceAll("\\", "/")
}

function compareText(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

export function searchSwitcher(options: SwitcherSearchOptions): SwitcherSearchResult {
  const cap = options.cap ?? SWITCHER_RESULT_CAP
  const query = options.query
  if (query === "") {
    if (options.stdin) {
      return { results: [], truncated: false, notice: "No recent notes" }
    }
    const seen = new Set<string>()
    const discovered = new Set(options.files.map(pathKey))
    const results: SwitcherResult[] = []
    for (const recent of options.recents) {
      const key = pathKey(recent)
      if (key === options.currentPath || seen.has(key)) continue
      seen.add(key)
      if (!discovered.has(key)) continue
      results.push({
        kind: "note",
        path: key,
        relativePath: key,
        label: stripMarkdownExtension(key),
        offset: 0,
      })
      if (results.length >= SWITCHER_RECENTS_CAP) break
    }
    return { results, truncated: false, ...(results.length === 0 ? { notice: "No recent notes" } : {}) }
  }

  const needle = query.toLowerCase()
  const matches = (text: string) => text.toLowerCase().includes(needle)
  const all: SwitcherResult[] = []

  // Note hits appear immediately from tree paths, without waiting for the
  // background heading/line index.
  if (!options.stdin) {
    const notePaths = [...options.files].map(pathKey).sort(compareText)
    for (const relativePath of notePaths) {
      const withoutExtension = stripMarkdownExtension(relativePath)
      // A note matches on the path with or without its Markdown extension.
      if (!matches(relativePath) && !matches(withoutExtension)) continue
      all.push({
        kind: "note",
        path: relativePath,
        relativePath,
        label: withoutExtension,
        offset: 0,
      })
    }
  }

  const pushHeading = (path: string | null, relativePath: string, heading: IndexedHeading) => {
    if (!matches(heading.text)) return
    all.push({
      kind: "heading",
      path,
      relativePath,
      label: heading.text,
      line: heading.line,
      offset: heading.offset,
      level: heading.level,
    })
  }

  const pushLine = (path: string | null, relativePath: string, line: IndexedLine) => {
    if (!line.text) return
    if (!matches(line.text)) return
    all.push({
      kind: "line",
      path,
      relativePath,
      label: line.text.trim(),
      line: line.line,
      offset: line.offset,
    })
  }

  if (options.stdin) {
    for (const heading of [...options.stdin.headings].sort((a, b) => a.offset - b.offset)) {
      pushHeading(null, "stdin", heading)
    }
    for (const line of [...options.stdin.lines].sort((a, b) => a.offset - b.offset)) {
      pushLine(null, "stdin", line)
    }
  } else {
    const prepared = [...options.files].map(pathKey).sort(compareText).map((relativePath) => ({
      relativePath,
      entry: options.index(relativePath),
    }))
    for (const { relativePath, entry } of prepared) {
      if (!entry) continue
      for (const heading of entry.headings) pushHeading(relativePath, relativePath, heading)
    }
    for (const { relativePath, entry } of prepared) {
      if (!entry) continue
      for (const line of entry.lines) pushLine(relativePath, relativePath, line)
    }
  }

  if (all.length > cap) {
    return {
      results: all.slice(0, cap),
      truncated: true,
      notice: "Showing first 100 results — refine query",
    }
  }
  return { results: all, truncated: false }
}

export function notePreview(content: string): string {
  const lines = content.split(/\r?\n/)
  const head = lines.slice(0, 20).join("\n")
  return head.slice(0, 2000)
}

export type SnippetLine = {
  readonly number: number
  readonly text: string
  readonly match: boolean
}

export function snippetPreview(content: string, targetLine: number, radius = 3): SnippetLine[] {
  const lines = content.split(/\r?\n/)
  const index = Math.max(0, Math.min(lines.length - 1, targetLine - 1))
  const start = Math.max(0, index - radius)
  const end = Math.min(lines.length, index + radius + 1)
  const snippet: SnippetLine[] = []
  for (let cursor = start; cursor < end; cursor++) {
    snippet.push({ number: cursor + 1, text: lines[cursor] ?? "", match: cursor === index })
  }
  return snippet
}

export function formatSwitcherPreview(preview: string | readonly SnippetLine[]): string {
  if (typeof preview === "string") return preview
  return preview.map((line) => `${line.match ? ">" : " "} ${String(line.number).padStart(4)} ${line.text}`).join("\n")
}

export function stdinIndex(content: string): {
  headings: readonly IndexedHeading[]
  lines: readonly IndexedLine[]
} {
  return indexDocumentText(content)
}
