import { open, stat } from "node:fs/promises"
import path from "node:path"
import { parseDocument } from "opentui-markdown-render"
import { extractOutline } from "../viewer/model"

export const MAX_INDEX_BYTES = 1024 * 1024
const CHUNK_FILES = 4

export type IndexedHeading = {
  readonly level: number
  readonly text: string
  readonly line: number
  readonly offset: number
}

export type IndexedLine = {
  readonly line: number
  readonly text: string
  readonly offset: number
}

export type IndexedFile = {
  readonly path: string
  readonly headings: readonly IndexedHeading[]
  readonly lines: readonly IndexedLine[]
  readonly indexed: boolean
  readonly oversized: boolean
}

export function sourceLines(text: string): IndexedLine[] {
  const lines: IndexedLine[] = []
  let start = 0
  let lineNumber = 1
  for (let index = 0; index <= text.length; index++) {
    if (index === text.length || text[index] === "\n") {
      let end = index
      if (end > start && text[end - 1] === "\r") end--
      lines.push({ line: lineNumber, text: text.slice(start, end), offset: start })
      start = index + 1
      lineNumber++
    }
  }
  return lines
}

function lineNumberAt(text: string, offset: number): number {
  let line = 1
  const limit = Math.min(offset, text.length)
  for (let index = 0; index < limit; index++) {
    if (text[index] === "\n") line++
  }
  return line
}

export function indexDocumentText(text: string): { headings: IndexedHeading[]; lines: IndexedLine[] } {
  const lines = sourceLines(text)
  const document = parseDocument(text)
  const headings = extractOutline(document).map((heading) => ({
    level: heading.level,
    text: heading.text,
    offset: heading.sourceStart ?? 0,
    line: lineNumberAt(text, heading.sourceStart ?? 0),
  }))
  return { headings, lines }
}

async function readUpTo(file: string, limit: number): Promise<Buffer> {
  const handle = await open(file, "r")
  try {
    const buffer = Buffer.alloc(limit)
    let total = 0
    while (total < limit) {
      const { bytesRead } = await handle.read(buffer, total, limit - total, total)
      if (bytesRead === 0) break
      total += bytesRead
    }
    return buffer.subarray(0, total)
  } finally {
    await handle.close()
  }
}

// A lazy, background index of headings and source lines for the current
// folder. Files above the indexing cap remain listed and openable but only
// contribute note-path results to the switcher.
export class FolderIndex {
  private entries = new Map<string, IndexedFile>()
  private files: string[] = []
  private queue: string[] = []
  private timer: ReturnType<typeof setTimeout> | undefined
  private generation = 0
  private disposed = false
  private pumping = false
  private idleWaiters: Array<() => void> = []

  constructor(
    public readonly root: string,
    files: readonly string[] = [],
    private readonly onUpdate: () => void = () => {},
    private readonly maxBytes: number = MAX_INDEX_BYTES,
  ) {
    this.setFiles(files)
  }

  setFiles(files: readonly string[], changed?: ReadonlySet<string>): void {
    this.generation++
    const next = new Set(files)
    for (const file of [...this.entries.keys()]) {
      if (!next.has(file) || changed?.has(file)) this.entries.delete(file)
    }
    this.files = [...files]
    this.queue = this.files.filter((file) => !this.entries.has(file))
    if (this.queue.length === 0) {
      this.notifyIdle()
      return
    }
    this.schedule()
  }

  refresh(files: readonly string[], changed?: ReadonlySet<string>): void {
    this.setFiles(files, changed)
  }

  get(file: string): IndexedFile | undefined {
    return this.entries.get(file)
  }

  has(file: string): boolean {
    return this.entries.has(file)
  }

  isPending(file: string): boolean {
    return this.queue.includes(file)
  }

  snapshot(): ReadonlyMap<string, IndexedFile> {
    return this.entries
  }

  private schedule(): void {
    if (this.disposed || this.timer !== undefined || this.pumping) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.pump()
    }, 0)
  }

  private async pump(): Promise<void> {
    if (this.disposed || this.pumping) return
    this.pumping = true
    const gen = this.generation
    try {
      while (!this.disposed && gen === this.generation && this.queue.length > 0) {
        const batch = this.queue.splice(0, CHUNK_FILES)
        for (const file of batch) {
          if (this.disposed || gen !== this.generation) break
          const entry = await this.indexFile(file)
          if (this.disposed || gen !== this.generation) break
          this.entries.set(file, entry)
          this.onUpdate()
        }
        this.notifyIdle()
      }
    } finally {
      this.pumping = false
      if (!this.disposed && this.queue.length > 0) this.schedule()
      this.notifyIdle()
    }
  }

  private async indexFile(file: string): Promise<IndexedFile> {
    const absolute = path.join(this.root, file)
    try {
      const info = await stat(absolute)
      if (info.size > this.maxBytes) {
        return { path: file, headings: [], lines: [], indexed: true, oversized: true }
      }
      const bytes = await readUpTo(absolute, this.maxBytes)
      const text = new TextDecoder("utf-8").decode(bytes)
      const indexed = indexDocumentText(text)
      return {
        path: file,
        headings: indexed.headings,
        lines: indexed.lines,
        indexed: true,
        oversized: false,
      }
    } catch {
      return { path: file, headings: [], lines: [], indexed: true, oversized: false }
    }
  }

  private notifyIdle(): void {
    if (this.queue.length > 0) return
    const waiters = this.idleWaiters
    this.idleWaiters = []
    for (const resolve of waiters) resolve()
  }

  waitForIdle(): Promise<void> {
    if ((this.queue.length === 0 && !this.pumping) || this.disposed) return Promise.resolve()
    return new Promise((resolve) => this.idleWaiters.push(resolve))
  }

  dispose(): void {
    this.disposed = true
    this.generation++
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
    this.queue = []
    this.notifyIdle()
  }
}
