import { watch as fsWatch, type FSWatcher } from "node:fs"

export type WatchFactory = (
  target: string,
  options: { persistent: false },
  listener: (eventType: string, filename: string | Buffer | null) => void,
) => FSWatcher

export type WatchOptions = {
  readonly debounceMs?: number
  readonly pollIntervalMs?: number
  readonly watchFactory?: WatchFactory
  readonly onChange: (source: "watch" | "poll") => void
  readonly onFallback?: (reason: string) => void
}

const defaultWatchFactory: WatchFactory = (target, options, listener) =>
  fsWatch(target, options, listener as (eventType: string, filename: string | Buffer | null) => void)

// Watches the open note and every discovered directory with non-persistent
// fs.watch handles. A burst of filesystem events is debounced; if watchers
// cannot be installed (for example due to an inotify limit), the service falls
// back to a regular polling tick.
export class FolderWatcher {
  private readonly debounceMs: number
  private readonly pollIntervalMs: number
  private readonly watchFactory: WatchFactory
  private readonly onChange: (source: "watch" | "poll") => void
  private readonly onFallback?: (reason: string) => void
  private watchers = new Map<string, FSWatcher>()
  private targets: string[] = []
  private debounceTimer: ReturnType<typeof setTimeout> | undefined
  private pollTimer: ReturnType<typeof setInterval> | undefined
  private disposed = false
  private polling = false
  private generation = 0

  constructor(options: WatchOptions) {
    this.debounceMs = options.debounceMs ?? 150
    this.pollIntervalMs = options.pollIntervalMs ?? 1500
    this.watchFactory = options.watchFactory ?? defaultWatchFactory
    this.onChange = options.onChange
    this.onFallback = options.onFallback
  }

  setTargets(directories: readonly string[], notePath?: string): void {
    if (this.disposed) return
    const wanted = new Set(directories)
    if (notePath) wanted.add(notePath)
    const sorted = [...wanted].sort()
    if (this.polling) {
      this.targets = sorted
      return
    }
    if (sorted.length === this.targets.length && sorted.every((value, index) => value === this.targets[index])) return
    for (const [target, watcher] of this.watchers) {
      if (wanted.has(target)) continue
      try {
        watcher.close()
      } catch {
        // Ignore close errors from already-failed watchers.
      }
      this.watchers.delete(target)
    }
    this.targets = sorted
    for (const target of sorted) {
      if (this.watchers.has(target)) continue
      try {
        const watcher = this.watchFactory(target, { persistent: false }, () => this.schedule("watch"))
        watcher.on?.("error", (error: unknown) => {
          this.fail(error instanceof Error ? error.message : String(error))
        })
        this.watchers.set(target, watcher)
      } catch (error) {
        this.fail(error instanceof Error ? error.message : String(error))
        return
      }
    }
  }

  private fail(reason: string): void {
    if (this.disposed || this.polling) return
    this.polling = true
    this.onFallback?.(reason)
    for (const watcher of this.watchers.values()) {
      try {
        watcher.close()
      } catch {
        // Ignore.
      }
    }
    this.watchers.clear()
    this.startPolling()
  }

  private startPolling(): void {
    if (this.pollTimer !== undefined || this.disposed) return
    this.pollTimer = setInterval(() => {
      if (this.disposed) return
      this.onChange("poll")
    }, this.pollIntervalMs)
    if (typeof this.pollTimer === "object" && "unref" in this.pollTimer) {
      (this.pollTimer as unknown as { unref: () => void }).unref()
    }
  }

  private schedule(source: "watch" | "poll"): void {
    if (this.disposed) return
    const generation = this.generation
    if (source === "poll") {
      this.onChange("poll")
      return
    }
    if (this.debounceTimer !== undefined) clearTimeout(this.debounceTimer)
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined
      if (this.disposed || generation !== this.generation) return
      this.onChange("watch")
    }, this.debounceMs)
  }

  dispose(): void {
    this.disposed = true
    this.generation++
    if (this.debounceTimer !== undefined) clearTimeout(this.debounceTimer)
    if (this.pollTimer !== undefined) clearInterval(this.pollTimer)
    this.debounceTimer = undefined
    this.pollTimer = undefined
    for (const watcher of this.watchers.values()) {
      try {
        watcher.close()
      } catch {
        // Ignore.
      }
    }
    this.watchers.clear()
  }
}
