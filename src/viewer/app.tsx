import {
  CliRenderEvents,
  type CliRenderer,
  type KeyEvent,
  type ScrollBoxRenderable,
} from "@opentui/core"
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import type { Accessor, JSX } from "solid-js"
import { readFileSync, realpathSync, statSync } from "node:fs"
import { readFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import {
  MarkdownRenderer,
  parseDocument,
  StatusLine,
  useCanvasGraphics,
  type Document,
  type FindMatchRef,
  type FrameConfig,
  type MarkdownConfig,
  type StatusLineState,
  type Theme,
  type ThemeEnvironment,
  type UnitInfo,
  type RenderUnit,
} from "opentui-markdown-render"
import { enableSelectionCopy } from "./clipboard"
import { changeSetting, settingKeys, settingRows, type ViewerSettings } from "./settings"
import {
  AUTO_THEME,
  defaultThemeEnvironment,
  effectiveThemeName,
  listThemePreferences,
  normalizeThemePreference,
  resolvePreferenceTheme,
  statusThemeMode,
} from "./themes"
import { createAnchorRegistry } from "./anchors"
import type { AnchorNode } from "./anchors"
import {
  computeFindMatches,
  findBarLabel,
  findMatchRef,
  initialFindMatch,
  matchSourceOffset,
  nearestFindMatch,
  stepFindMatch,
} from "./find"
import {
  clearHistory,
  createHistory,
  pushHistory,
  type History,
  type HistoryEntry,
} from "./history"
import {
  isCtrlP,
  isUpperKey,
  resolveKeyRoute,
  textInput,
  applyTextInput,
  type FocusArea,
} from "./keys"
import {
  extractLinks,
  extractOutline,
  unitIndexForOffset,
  type InlineLink,
  type OutlineHeading,
} from "./model"
import { NARROW_SIDEBAR_COLUMNS, sidebarWidthFor } from "./sidebar"
import {
  createExternalOpener,
  findHeadingForFragment,
  resolveLink,
  type ExternalOpener,
  type ResolvedLink,
} from "./links"
import {
  discoverFolder,
  isReadableDirectory,
  unreadableNotice,
  TRUNCATED_NOTICE,
  type DiscoveryNode,
  type DiscoveryResult,
} from "../files/discovery"
import {
  ensureFileInTree,
  expandAncestors,
  flattenVisibleTree,
  treeFilePaths,
  type VisibleTreeRow,
} from "../files/tree"
import { FolderIndex } from "../files/index"
import { FolderWatcher, type WatchFactory } from "../files/watch"
import {
  formatSwitcherPreview,
  notePreview,
  searchSwitcher,
  snippetPreview,
  stdinIndex,
  type SwitcherResult,
} from "./switcher"
import { SidePanel } from "./components/SidePanel"
import { QuickSwitcher } from "./components/QuickSwitcher"
import { ThemePicker } from "./components/ThemePicker"
import { FindBar } from "./components/FindBar"
import { LinkPicker } from "./components/LinkPicker"
import { PathPrompt } from "./components/PathPrompt"

export type StandaloneViewerProps = {
  readonly renderer: CliRenderer
  readonly mode?: "folder" | "file" | "stdin"
  readonly root?: string
  readonly notePath?: string
  readonly content?: string
  readonly title?: string
  readonly assetBase?: string
  readonly cwd: string
  readonly config: MarkdownConfig
  readonly frame?: FrameConfig
  readonly onExit: () => void
  // Dependency seams used by tests and embedders.
  readonly themeEnvironment?: ThemeEnvironment
  readonly watchFactory?: WatchFactory
  readonly watchDebounceMs?: number
  readonly watchPollIntervalMs?: number
  readonly openExternal?: ExternalOpener
}

function toPosix(value: string): string {
  return value.replaceAll(path.sep, "/")
}

function relativeInside(root: string, target: string): string | undefined {
  const relative = path.relative(root, target)
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return undefined
  return toPosix(relative)
}

function safeDiscover(root: string): DiscoveryResult {
  try {
    return discoverFolder(root)
  } catch {
    return {
      root,
      tree: { name: "", path: "", kind: "dir", children: [] },
      files: [],
      directories: [],
      truncated: false,
      unreadable: 0,
    }
  }
}

function UnitAnchor(props: {
  readonly registry: ReturnType<typeof createAnchorRegistry>
  readonly info: Accessor<UnitInfo>
  readonly children: JSX.Element
}) {
  let node: AnchorNode | undefined
  const unregister = props.registry.register(props.info, () => node)
  onCleanup(unregister)
  return (
    <box
      ref={(element) => {
        node = element as unknown as AnchorNode
      }}
      width="100%"
      flexDirection="column"
      flexShrink={0}
    >
      {props.children}
    </box>
  )
}

export function StandaloneViewer(props: StandaloneViewerProps) {
  const renderer = props.renderer
  const themeEnv = props.themeEnvironment ?? defaultThemeEnvironment()
  const themePreferences = listThemePreferences(themeEnv)
  const manualThemes = themePreferences.filter((name) => name !== AUTO_THEME)
  const initialConfigTheme = props.config.theme?.name
  const initialPreference = normalizeThemePreference(initialConfigTheme, themePreferences)

  const [cols, setCols] = createSignal(Math.max(1, renderer.terminalWidth || 80))
  const [rows, setRows] = createSignal(Math.max(1, renderer.terminalHeight || 24))

  const initialMode = props.mode ?? (props.root ? "folder" : "stdin")
  const initialRoot = initialMode === "stdin"
    ? undefined
    : path.resolve(props.root ?? props.cwd)
  const initialNotePath = initialMode === "file" && props.notePath
    ? (path.isAbsolute(props.notePath) ? props.notePath : path.resolve(initialRoot ?? props.cwd, props.notePath))
    : undefined

  let initialContent = props.content ?? ""
  let initialRawBytes: Buffer | undefined
  if (initialMode === "stdin") {
    initialRawBytes = Buffer.from(initialContent, "utf8")
  } else if (initialMode === "file" && initialNotePath) {
    try {
      // Always capture the exact bytes of the open file, even when the CLI
      // already supplied decoded display text, so unchanged rewrites compare
      // equal despite BOMs or invalid UTF-8.
      const bytes = readFileSync(initialNotePath)
      initialRawBytes = bytes
      if (props.content === undefined) initialContent = new TextDecoder("utf-8").decode(bytes)
    } catch {
      if (props.content !== undefined) initialRawBytes = Buffer.from(initialContent, "utf8")
      else initialContent = ""
    }
  }

  const initialDiscovery = initialRoot ? safeDiscover(initialRoot) : undefined
  const initialExplicit = initialMode === "file" && initialRoot && initialNotePath
    ? relativeInside(initialRoot, initialNotePath)
    : undefined
  const initialExpanded = initialExplicit ? expandAncestors(initialExplicit) : new Set<string>()

  const [sourceMode, setSourceMode] = createSignal<"folder" | "file" | "stdin">(initialMode)
  const [root, setRoot] = createSignal<string | undefined>(initialRoot)
  const [notePath, setNotePath] = createSignal<string | undefined>(initialNotePath)
  const [content, setContent] = createSignal(initialContent)
  const [deleted, setDeleted] = createSignal(false)
  const [explicitRelative, setExplicitRelative] = createSignal<string | undefined>(initialExplicit)
  const [baseDiscovery, setBaseDiscovery] = createSignal<DiscoveryResult>(initialDiscovery ?? {
    root: initialRoot ?? "",
    tree: { name: "", path: "", kind: "dir", children: [] },
    files: [],
    directories: [],
    truncated: false,
    unreadable: 0,
  })
  const [expandedDirs, setExpandedDirs] = createSignal<Set<string>>(initialExpanded)
  const [treeSelected, setTreeSelected] = createSignal<string | undefined>(initialExplicit)
  // `sidebarVisible` is the persisted docked-sidebar state; `drawerOpen` is the
  // transient full-width overlay used below NARROW_SIDEBAR_COLUMNS.
  const [sidebarVisible, setSidebarVisible] = createSignal(cols() >= NARROW_SIDEBAR_COLUMNS)
  const [drawerOpen, setDrawerOpen] = createSignal(false)
  const [sidebarFocus, setSidebarFocus] = createSignal<FocusArea>(
    initialMode === "folder" && cols() >= NARROW_SIDEBAR_COLUMNS ? "sidebar" : "doc",
  )
  const [sidebarTab, setSidebarTab] = createSignal<"files" | "outline">("files")
  const [outlineSelected, setOutlineSelected] = createSignal(-1)
  const [panelOpen, setPanelOpen] = createSignal(false)
  const [confirmExit, setConfirmExit] = createSignal(false)
  const [selectedSetting, setSelectedSetting] = createSignal(0)
  const [settings, setSettings] = createSignal<ViewerSettings>({
    themeName: initialPreference,
    classLayout: props.config.mermaid?.classLayout ?? "builtin",
    frame: props.frame ?? props.config.frame ?? {},
    tables: props.config.tables ?? {},
  })
  const [previewPreference, setPreviewPreference] = createSignal<string | undefined>(undefined)
  const [themePickerOpen, setThemePickerOpen] = createSignal(false)
  const [themePickerSelected, setThemePickerSelected] = createSignal(0)
  const [rendererThemeMode, setRendererThemeMode] = createSignal<string | null>(
    renderer.themeMode ?? null,
  )
  const [pathPromptOpen, setPathPromptOpen] = createSignal(false)
  const [pathInput, setPathInput] = createSignal("")
  const [pathError, setPathError] = createSignal<string | undefined>(undefined)
  const [switcherOpen, setSwitcherOpen] = createSignal(false)
  const [switcherQuery, setSwitcherQuery] = createSignal("")
  const [switcherSelected, setSwitcherSelected] = createSignal(0)
  const [switcherPreview, setSwitcherPreview] = createSignal<string | undefined>(undefined)
  const [linksOpen, setLinksOpen] = createSignal(false)
  const [linksSelected, setLinksSelected] = createSignal(0)
  const [zen, setZen] = createSignal(false)
  const [findOpen, setFindOpen] = createSignal(false)
  const [findQuery, setFindQuery] = createSignal("")
  const [findLastQuery, setFindLastQuery] = createSignal("")
  const [findActive, setFindActive] = createSignal<FindMatchRef | undefined>(undefined)
  const [history, setHistory] = createSignal<History>(createHistory())
  const [recents, setRecents] = createSignal<string[]>([])
  const [toastMessage, setToastMessage] = createSignal<string | undefined>(undefined)
  const [copyStatus, setCopyStatus] = createSignal<string | undefined>(undefined)
  const [position, setPosition] = createSignal("1/1")
  const [indexVersion, setIndexVersion] = createSignal(0)
  const [folderIndex, setFolderIndex] = createSignal<FolderIndex | undefined>(undefined)
  const [layoutTick, setLayoutTick] = createSignal(0)

  const openExternal = props.openExternal ?? createExternalOpener()

  let rawBytes: Buffer | undefined = initialRawBytes
  let scroll: ScrollBoxRenderable | undefined
  let toastTimer: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  let restoreGeneration = 0
  let switcherPreviewSeq = 0
  let watcher: FolderWatcher | undefined
  let watcherRoot: string | undefined
  let watcherGeneration = 0
  let truncatedToastShown = false
  let unreadableToastShown = false
  const fileStats = new Map<string, { size: number; mtimeMs: number; ctimeMs: number }>()
  let zenSaved: {
    readonly visible: boolean
    readonly drawer: boolean
    readonly tab: "files" | "outline"
    readonly focus: FocusArea
  } | undefined

  function seedFileStats(currentRoot: string, files: readonly string[]): void {
    for (const file of files) {
      try {
        const stats = statSync(path.join(currentRoot, file))
        fileStats.set(file, { size: stats.size, mtimeMs: stats.mtimeMs, ctimeMs: stats.ctimeMs })
      } catch {
        fileStats.delete(file)
      }
    }
  }

  if (initialRoot && initialDiscovery) seedFileStats(initialRoot, initialDiscovery.files)

  function toast(message: string, duration = 2500): void {
    if (toastTimer !== undefined) clearTimeout(toastTimer)
    setToastMessage(message)
    toastTimer = setTimeout(() => {
      toastTimer = undefined
      setToastMessage(undefined)
    }, duration)
  }

  const stopCopying = enableSelectionCopy(renderer, setCopyStatus)
  onCleanup(stopCopying)

  const graphics = useCanvasGraphics(renderer)

  const anchors = createAnchorRegistry()
  const document = createMemo(() => parseDocument(content()))
  const outline = createMemo(() => extractOutline(document()))
  const links = createMemo(() => extractLinks(document()))
  createEffect(() => {
    anchors.setDocument(document())
  })

  const effectivePreference = () => previewPreference() ?? settings().themeName
  const resolvedTheme = createMemo(() =>
    resolvePreferenceTheme(effectivePreference(), rendererThemeMode(), themeEnv),
  )
  const theme = () => resolvedTheme().theme
  const effectiveName = () => resolvedTheme().effectiveName

  const findMatches = createMemo(() => computeFindMatches(document(), findQuery()))
  const findLabel = createMemo(() => findBarLabel(findMatches(), findActive()))
  const findHighlight = createMemo(() => {
    const query = findQuery()
    if (!query) return undefined
    return { query, active: findActive() }
  })

  const showDocument = () => sourceMode() === "stdin" || notePath() !== undefined
  const sidebarWidth = () => sidebarWidthFor(cols())
  const zenColumnWidth = () => Math.min(80, Math.max(1, cols() - 4))
  const zenLeftGutter = () => Math.floor((cols() - zenColumnWidth()) / 2)
  const statusEnabled = () => !zen() && props.config.statusline?.enabled !== false
  const statusRows = () => {
    if (!statusEnabled()) return 0
    const border = props.config.statusline?.border ?? "top"
    return border === "none" ? 1 : 2
  }
  const contentRows = () => Math.max(1, rows() - statusRows())

  const title = createMemo(() => {
    if (sourceMode() === "stdin") return props.title ?? "stdin"
    if (notePath()) return path.basename(notePath()!)
    if (root()) return path.basename(root()!) || root()!
    return props.title ?? "stdin"
  })
  const assetBase = () => notePath() ? path.dirname(notePath()!) : root() ?? props.assetBase ?? props.cwd

  const displayTree = createMemo<DiscoveryNode>(() => {
    const base = baseDiscovery().tree
    const explicit = explicitRelative()
    const currentRoot = root()
    if (!explicit || deleted() || !currentRoot) return base
    // The explicit file is kept in the tree while it exists, even when the
    // scan filters would omit it; a deleted/renamed path must not linger.
    try {
      if (!statSync(path.join(currentRoot, explicit)).isFile()) return base
    } catch {
      return base
    }
    return ensureFileInTree(base, explicit)
  })
  const treeRows = createMemo(() => flattenVisibleTree(displayTree(), expandedDirs()))
  const currentRelative = createMemo(() => {
    const currentRoot = root()
    const currentNote = notePath()
    if (!currentRoot || !currentNote) return null
    return relativeInside(currentRoot, currentNote) ?? null
  })
  const openRelative = () => currentRelative() ?? undefined

  // ----- Theme mode tracking -------------------------------------------------
  const onThemeMode = (mode: "light" | "dark") => {
    if (!disposed) setRendererThemeMode(mode)
  }
  renderer.on(CliRenderEvents.THEME_MODE, onThemeMode)
  if (typeof renderer.waitForThemeMode === "function") {
    void renderer.waitForThemeMode(1000)
      .then((mode) => {
        if (!disposed && mode && rendererThemeMode() === null) setRendererThemeMode(mode)
      })
      .catch(() => {})
  }

  // ----- Resize tracking -----------------------------------------------------
  const onResize = (width?: number, height?: number) => {
    const w = width && width > 0 ? width : renderer.terminalWidth
    const h = height && height > 0 ? height : renderer.terminalHeight
    if (w > 0) {
      const narrow = w < NARROW_SIDEBAR_COLUMNS
      const wasNarrow = cols() < NARROW_SIDEBAR_COLUMNS
      setCols(w)
      if (narrow && !wasNarrow) {
        // Shrinking below the docked-sidebar width must never leave the
        // full-width drawer covering the document.
        setDrawerOpen(false)
        setSidebarFocus("doc")
      } else if (!narrow && wasNarrow) {
        // Growing back restores the docked sidebar the user had open.
        if (drawerOpen()) setSidebarVisible(true)
        setDrawerOpen(false)
      }
    }
    if (h > 0) setRows(h)
  }
  renderer.on("resize", onResize)

  const positionTimer = setInterval(() => {
    if (!scroll) return
    const total = Math.max(0, scroll.scrollHeight - scroll.viewport.height)
    const top = Math.min(total, Math.max(0, scroll.scrollTop))
    setPosition(`${top + 1}/${total + 1}`)
    setLayoutTick((value) => value + 1)
  }, 200)

  // ----- Anchors and scrolling ----------------------------------------------
  const topContentRow = () => (scroll?.screenY ?? 0) + 1

  const readingAnchor = (): number | undefined => {
    if (!scroll || !showDocument()) return undefined
    return anchors.readingAnchor(topContentRow())?.offset
  }

  const topVisibleUnitIndex = (): number | null => {
    if (!scroll) return null
    return anchors.firstCrossing(topContentRow())?.index ?? null
  }

  function scheduleAfterLayout(callback: (element: ScrollBoxRenderable) => void): void {
    const current = scroll
    if (!current) return
    const generation = ++restoreGeneration
    current.afterLayout(() => {
      if (generation !== restoreGeneration || disposed) return
      const active = scroll
      if (!active) return
      callback(active)
    })
  }

  function scrollToUnitIndex(index: number): void {
    scheduleAfterLayout((element) => {
      const unit = anchors.byIndex(index)
      const node = unit?.node()
      if (node) element.scrollChildIntoView(node, { align: "start", inset: 1 })
      else element.scrollTop = 0
      updatePosition()
      setLayoutTick((value) => value + 1)
    })
  }

  function restoreOffset(offset: number | undefined): void {
    if (offset === undefined) return
    scheduleAfterLayout((element) => {
      const index = anchors.nearestIndex(offset)
      if (index === null) {
        element.scrollTop = 0
      } else {
        const unit = anchors.byIndex(index)
        const node = unit?.node()
        if (node) element.scrollChildIntoView(node, { align: "start", inset: 1 })
        else element.scrollTop = 0
      }
      updatePosition()
      setLayoutTick((value) => value + 1)
    })
  }

  function scrollTop(): void {
    if (!scroll) return
    restoreGeneration++
    scroll.scrollTop = 0
    updatePosition()
  }

  function scrollBottom(): void {
    if (!scroll) return
    restoreGeneration++
    const max = Math.max(0, scroll.scrollHeight - scroll.viewport.height)
    scroll.scrollTop = max
    updatePosition()
  }

  function scrollLines(delta: number): void {
    if (!scroll) return
    restoreGeneration++
    const max = Math.max(0, scroll.scrollHeight - scroll.viewport.height)
    scroll.scrollTop = Math.min(max, Math.max(0, scroll.scrollTop + delta))
    updatePosition()
  }

  function scrollPage(direction: 1 | -1): void {
    if (!scroll) return
    const step = Math.max(1, scroll.viewport.height - 1)
    scrollLines(direction * step)
  }

  function updatePosition(): void {
    if (!scroll) return
    const total = Math.max(0, scroll.scrollHeight - scroll.viewport.height)
    const top = Math.min(total, Math.max(0, scroll.scrollTop))
    setPosition(`${top + 1}/${total + 1}`)
    setLayoutTick((value) => value + 1)
  }

  // ----- Focus and sidebar ---------------------------------------------------
  function focusDoc(): void {
    if (zen()) return
    setSidebarFocus("doc")
    if (cols() < NARROW_SIDEBAR_COLUMNS) setDrawerOpen(false)
  }

  function focusSidebar(): void {
    if (zen()) return
    if (cols() < NARROW_SIDEBAR_COLUMNS) setDrawerOpen(true)
    else setSidebarVisible(true)
    setSidebarFocus("sidebar")
  }

  function enteringOutline(): void {
    const current = currentHeadingIndex()
    if (current !== null) setOutlineSelected(current)
    else setOutlineSelected(outline().length > 0 ? 0 : -1)
  }

  function switchSidebarTab(tab: "files" | "outline"): void {
    if (tab === sidebarTab()) {
      focusSidebar()
      return
    }
    setSidebarTab(tab)
    if (tab === "outline") enteringOutline()
    focusSidebar()
  }

  function moveTree(delta: number): void {
    const rows = treeRows()
    if (rows.length === 0) return
    const currentIndex = rows.findIndex((row) => row.path === treeSelected())
    let next: number
    if (currentIndex === -1) next = delta > 0 ? 0 : rows.length - 1
    else next = Math.min(rows.length - 1, Math.max(0, currentIndex + delta))
    const row = rows[next]
    if (row) setTreeSelected(row.path)
  }

  function toggleExpanded(relativePath: string): void {
    setExpandedDirs((current) => {
      const next = new Set(current)
      if (next.has(relativePath)) next.delete(relativePath)
      else next.add(relativePath)
      return next
    })
  }

  function activateTreeRow(row: VisibleTreeRow): void {
    if (row.kind === "dir") {
      toggleExpanded(row.path)
      return
    }
    const currentRoot = root()
    if (!currentRoot) return
    const absolute = path.join(currentRoot, row.path)
    const opened = openNotePath(absolute, { offset: 0, recordHistory: true, clearFind: true })
    if (opened) {
      setTreeSelected(row.path)
      focusDoc()
    }
  }

  function rowClick(row: VisibleTreeRow): void {
    if (zen()) return
    if (cols() < NARROW_SIDEBAR_COLUMNS) setDrawerOpen(true)
    setSidebarFocus("sidebar")
    setTreeSelected(row.path)
    activateTreeRow(row)
  }

  // Right/Left act on the selected row; with no selection they fall back to the
  // first visible row, the same way Enter does.
  function resolveTreeRow(): VisibleTreeRow | undefined {
    const rows = treeRows()
    const selected = rows.find((entry) => entry.path === treeSelected())
    if (selected) return selected
    const first = rows[0]
    if (!first) return undefined
    setTreeSelected(first.path)
    return first
  }

  function treeKeyRight(): void {
    const row = resolveTreeRow()
    if (!row) return
    if (row.kind === "dir") {
      setExpandedDirs((current) => {
        if (current.has(row.path)) return current
        const next = new Set(current)
        next.add(row.path)
        return next
      })
    }
  }

  function treeKeyLeft(): void {
    const row = resolveTreeRow()
    if (!row) return
    if (row.kind === "dir" && expandedDirs().has(row.path)) {
      toggleExpanded(row.path)
      return
    }
    const parent = row.path.includes("/") ? row.path.slice(0, row.path.lastIndexOf("/")) : undefined
    if (parent) setTreeSelected(parent)
  }

  function activateSelectedTreeRow(): void {
    const row = resolveTreeRow()
    if (row) activateTreeRow(row)
  }

  function moveOutline(delta: number): void {
    const count = outline().length
    if (count === 0) return
    const current = outlineSelected()
    const base = current < 0 ? 0 : current
    setOutlineSelected(Math.min(count - 1, Math.max(0, base + delta)))
  }

  function jumpToHeading(index: number): void {
    const heading = outline()[index]
    if (!heading || heading.sourceStart === null) return
    setOutlineSelected(index)
    jumpToOffsetCurrent(heading.sourceStart, true)
    focusDoc()
  }

  function activateOutline(index: number): void {
    jumpToHeading(index)
  }

  // ----- History -------------------------------------------------------------
  function currentEntry(): HistoryEntry | undefined {
    const current = notePath()
    if (!current) return undefined
    return { notePath: current, sourceAnchor: readingAnchor() }
  }

  function pushCurrentBeforeNavigation(targetNote: string, targetOffset?: number): void {
    const entry = currentEntry()
    if (!entry) return
    if (entry.notePath === targetNote) {
      if (targetOffset !== undefined && entry.sourceAnchor === targetOffset) return
    }
    setHistory(pushHistory(history(), entry))
  }

  function pushRecent(absolute: string): void {
    if (!root()) return
    setRecents((previous) => [absolute, ...previous.filter((entry) => entry !== absolute)].slice(0, 50))
  }

  function clearFindState(): void {
    setFindOpen(false)
    setFindQuery("")
    setFindActive(undefined)
  }

  function applyNoteBytes(
    targetPath: string,
    bytes: Buffer,
    options: { offset?: number; recordHistory?: boolean; clearFind?: boolean },
  ): void {
    const text = new TextDecoder("utf-8").decode(bytes)
    if (options.recordHistory) {
      const entry = currentEntry()
      if (entry) setHistory(pushHistory(history(), entry))
    }
    rawBytes = bytes
    setNotePath(targetPath)
    setContent(text)
    setDeleted(false)
    if (options.clearFind) clearFindState()
    const currentRoot = root()
    const relative = currentRoot ? relativeInside(currentRoot, targetPath) : undefined
    setExplicitRelative(relative)
    if (relative) {
      setExpandedDirs((current) => {
        const next = new Set(current)
        for (const ancestor of expandAncestors(relative)) next.add(ancestor)
        return next
      })
      setTreeSelected(relative)
    }
    pushRecent(targetPath)
    restoreOffset(options.offset ?? 0)
  }

  function jumpToUnit(unitIndex: number, recordHistory: boolean): void {
    const descriptor = documentUnitsAtIndex(unitIndex)
    const targetAnchor = descriptor?.source?.start
    if (recordHistory) {
      const entry = currentEntry()
      if (entry && targetAnchor !== undefined && entry.sourceAnchor !== targetAnchor) {
        setHistory(pushHistory(history(), entry))
      } else if (entry && targetAnchor === undefined) {
        setHistory(pushHistory(history(), entry))
      }
    }
    scrollToUnitIndex(unitIndex)
  }

  function documentUnitsAtIndex(unitIndex: number) {
    const doc = document()
    let index = 0
    for (const block of doc.blocks) {
      if (block.type === "list") {
        for (const item of block.items) {
          if (index === unitIndex) return { kind: "list-item" as const, source: item.source ?? null }
          index++
        }
      } else {
        if (index === unitIndex) return { kind: "block" as const, source: block.source ?? null }
        index++
      }
    }
    return undefined
  }

  function jumpToOffsetCurrent(offset: number, recordHistory: boolean): void {
    const index = unitIndexForOffset(document(), offset)
    if (index === null) return
    const descriptor = documentUnitsAtIndex(index)
    const targetAnchor = descriptor?.source?.start ?? offset
    if (recordHistory) {
      const entry = currentEntry()
      if (entry && entry.sourceAnchor !== targetAnchor) {
        setHistory(pushHistory(history(), entry))
      }
    }
    scrollToUnitIndex(index)
  }

  function openNotePath(
    targetPath: string,
    options: { offset?: number; recordHistory: boolean; clearFind: boolean },
  ): boolean {
    const absolute = path.resolve(targetPath)
    if (notePath() === absolute && !deleted()) {
      const offset = options.offset ?? 0
      jumpToOffsetCurrent(offset, options.recordHistory)
      return true
    }
    let bytes: Buffer
    try {
      const stats = statSync(absolute)
      if (!stats.isFile()) throw new Error("not a file")
      bytes = readFileSync(absolute)
    } catch (error) {
      const code = (error as { code?: string } | undefined)?.code
      toast(code === "ENOENT" ? `File not found: ${path.basename(absolute)}` : `Unable to open ${path.basename(absolute)}`)
      return false
    }
    applyNoteBytes(absolute, bytes, {
      offset: options.offset ?? 0,
      recordHistory: options.recordHistory,
      clearFind: options.clearFind,
    })
    return true
  }

  function restoreHistory(direction: "back" | "forward"): void {
    const entry = currentEntry()
    if (!entry) {
      toast("No history")
      return
    }
    const h = history()
    const sourceStack = direction === "back" ? [...h.back] : [...h.forward]
    if (sourceStack.length === 0) {
      toast("No history")
      return
    }
    let target: HistoryEntry | undefined
    let targetBytes: Buffer | undefined
    let skipped = false
    while (sourceStack.length > 0) {
      const candidate = sourceStack.pop()!
      try {
        const stats = statSync(candidate.notePath)
        if (!stats.isFile()) throw new Error("not a file")
        targetBytes = readFileSync(candidate.notePath)
        target = candidate
        break
      } catch {
        skipped = true
        toast("History target unavailable")
      }
    }
    const nextHistory: History = direction === "back"
      ? { back: sourceStack, forward: [...h.forward, entry] }
      : { forward: sourceStack, back: [...h.back, entry] }
    if (!target || !targetBytes) {
      setHistory(direction === "back"
        ? { back: sourceStack, forward: h.forward }
        : { forward: sourceStack, back: h.back })
      if (!skipped) toast("No history")
      return
    }
    setHistory(nextHistory)
    const sameNote = notePath() === target.notePath && !deleted() && sourceMode() !== "stdin"
    if (sameNote) {
      restoreOffset(target.sourceAnchor ?? 0)
    } else {
      const text = new TextDecoder("utf-8").decode(targetBytes)
      rawBytes = targetBytes
      setNotePath(target.notePath)
      setContent(text)
      setDeleted(false)
      clearFindState()
      const currentRoot = root()
      const relative = currentRoot ? relativeInside(currentRoot, target.notePath) : undefined
      setExplicitRelative(relative)
      if (relative) {
        setExpandedDirs((current) => {
          const next = new Set(current)
          for (const ancestor of expandAncestors(relative)) next.add(ancestor)
          return next
        })
        setTreeSelected(relative)
      }
      pushRecent(target.notePath)
      restoreOffset(target.sourceAnchor ?? 0)
    }
    focusDoc()
  }

  // ----- Find ----------------------------------------------------------------
  function currentFindSourceOffset(): number | undefined {
    const query = findQuery()
    if (!query) return undefined
    const matches = computeFindMatches(document(), query)
    const active = findActive()
    const match = matches.find((entry) => entry.unit === active?.unit && entry.start === active?.start)
    return matchSourceOffset(match)
  }

  function jumpToFindMatch(match: { unit: number; start: number; unitSource?: { start: number } | null }): void {
    const targetAnchor = match.unitSource?.start
    const entry = currentEntry()
    if (entry && targetAnchor !== undefined && entry.sourceAnchor !== targetAnchor) {
      setHistory(pushHistory(history(), entry))
    }
    scrollToUnitIndex(match.unit)
  }

  function setFindQueryAndMatch(query: string): void {
    setFindQuery(query)
    if (query) setFindLastQuery(query)
    if (!query) {
      setFindActive(undefined)
      return
    }
    const matches = computeFindMatches(document(), query)
    const initial = initialFindMatch(matches, topVisibleUnitIndex())
    if (!initial) {
      setFindActive(undefined)
      return
    }
    setFindActive(findMatchRef(initial))
    jumpToFindMatch(initial)
  }

  function openFind(): void {
    setFindOpen(true)
    if (findQuery() !== "") {
      setFindQueryAndMatch(findQuery())
    } else if (findLastQuery() !== "") {
      setFindQueryAndMatch(findLastQuery())
    }
  }

  function acceptFind(): void {
    setFindOpen(false)
  }

  function clearFind(): void {
    setFindOpen(false)
    setFindQuery("")
    setFindActive(undefined)
  }

  function stepFind(direction: 1 | -1): void {
    const query = findQuery()
    if (!query) return
    const matches = computeFindMatches(document(), query)
    const next = stepFindMatch(matches, findActive(), direction)
    if (!next) return
    setFindActive(findMatchRef(next))
    jumpToFindMatch(next)
  }

  // ----- Headings ------------------------------------------------------------
  function headingScreenRows(): Array<{ index: number; top: number | undefined }> {
    const doc = document()
    const headings = outline()
    return headings.map((heading, index) => {
      if (heading.sourceStart === null) return { index, top: undefined }
      const unitIndex = unitIndexForOffset(doc, heading.sourceStart)
      if (unitIndex === null) return { index, top: undefined }
      const unit = anchors.byIndex(unitIndex)
      const node = unit?.node()
      return { index, top: node ? node.screenY : undefined }
    })
  }

  function currentHeadingIndex(): number | null {
    layoutTick()
    if (!showDocument() || outline().length === 0) return null
    const topRow = topContentRow()
    let current: number | null = null
    for (const row of headingScreenRows()) {
      if (row.top !== undefined && row.top <= topRow) current = row.index
    }
    return current
  }

  function jumpHeadingPrev(): void {
    const current = currentHeadingIndex()
    if (current === null || current <= 0) return
    jumpToHeading(current - 1)
  }

  function jumpHeadingNext(): void {
    const topRow = topContentRow()
    const target = headingScreenRows().find((row) => row.top !== undefined && row.top > topRow)
    if (!target) return
    jumpToHeading(target.index)
  }

  // ----- Switcher ------------------------------------------------------------
  const switcherFiles = createMemo(() => treeFilePaths(displayTree()))
  const stdinSwitcherIndex = createMemo(() =>
    sourceMode() === "stdin" ? stdinIndex(content()) : undefined,
  )
  const switcherResults = createMemo(() => {
    indexVersion()
    const currentRoot = root()
    const stdinData = stdinSwitcherIndex()
    return searchSwitcher({
      query: switcherQuery(),
      files: switcherFiles(),
      currentPath: currentRelative(),
      recents: recents()
        .map((absolute) => currentRoot ? relativeInside(currentRoot, absolute) : undefined)
        .filter((relative): relative is string => relative !== undefined),
      index: (relative) => folderIndex()?.get(relative),
      stdin: stdinData ? { headings: stdinData.headings, lines: stdinData.lines } : undefined,
      cap: 100,
    })
  })

  function openSwitcher(): void {
    setSwitcherOpen(true)
    setSwitcherQuery("")
    setSwitcherSelected(0)
    setSwitcherPreview(undefined)
  }

  async function loadSwitcherPreview(result: SwitcherResult, sequence: number): Promise<void> {
    let text: string
    try {
      if (result.path === null || sourceMode() === "stdin") {
        text = content()
      } else {
        const currentRoot = root()
        if (!currentRoot) throw new Error("no root")
        text = await readFile(path.join(currentRoot, result.path), "utf8")
      }
    } catch {
      if (sequence === switcherPreviewSeq) setSwitcherPreview(undefined)
      return
    }
    if (sequence !== switcherPreviewSeq || !switcherOpen()) return
    if (result.kind === "note") setSwitcherPreview(notePreview(text))
    else if (result.line) setSwitcherPreview(formatSwitcherPreview(snippetPreview(text, result.line)))
  }

  createEffect(() => {
    if (!switcherOpen()) return
    const results = switcherResults().results
    const index = Math.min(Math.max(0, switcherSelected()), Math.max(0, results.length - 1))
    const selected = results[index]
    const sequence = ++switcherPreviewSeq
    setSwitcherPreview(undefined)
    if (!selected) return
    void loadSwitcherPreview(selected, sequence)
  })

  function openSwitcherResult(index: number): void {
    const result = switcherResults().results[index]
    if (!result) return
    setSwitcherOpen(false)
    if (result.path === null) {
      jumpToOffsetCurrent(result.offset, false)
      focusDoc()
      return
    }
    const currentRoot = root()
    if (!currentRoot) return
    const absolute = path.join(currentRoot, result.path)
    const offset = result.kind === "note" ? 0 : result.offset
    const opened = openNotePath(absolute, { offset, recordHistory: true, clearFind: true })
    if (opened) focusDoc()
  }

  // ----- Links ---------------------------------------------------------------
  function openLinkPicker(): void {
    setLinksOpen(true)
    setLinksSelected(0)
  }

  function followLink(link: InlineLink): void {
    setLinksOpen(false)
    const context = {
      mode: sourceMode(),
      root: root(),
      notePath: notePath(),
    }
    const resolved: ResolvedLink = resolveLink(link.href, context)
    if (resolved.kind === "error") {
      toast(resolved.message)
      return
    }
    if (resolved.kind === "external") {
      void Promise.resolve()
        .then(() => openExternal(resolved.href))
        .then((ok) => {
          if (!ok) toast("Unable to open link")
        })
        .catch(() => toast("Unable to open link"))
      return
    }
    let bytes: Buffer
    try {
      const stats = statSync(resolved.path)
      if (!stats.isFile()) throw new Error("not a file")
      bytes = readFileSync(resolved.path)
    } catch {
      toast("Link target not found")
      return
    }
    const sameNote = notePath() === resolved.path && !deleted()
    let targetOffset: number | undefined = 0
    if (resolved.fragment) {
      const text = sameNote ? content() : new TextDecoder("utf-8").decode(bytes)
      let foundOffset: number | undefined
      try {
        const targetDocument = parseDocument(text)
        const found = findHeadingForFragment(targetDocument, resolved.fragment)
        if (found && found.heading.sourceStart !== null) foundOffset = found.heading.sourceStart
      } catch {
        foundOffset = undefined
      }
      if (foundOffset === undefined) {
        if (sameNote) {
          toast("Heading not found")
          return
        }
        applyNoteBytes(resolved.path, bytes, { offset: 0, recordHistory: true, clearFind: true })
        toast("Heading not found")
        focusDoc()
        return
      }
      targetOffset = foundOffset
    }
    if (sameNote) {
      jumpToOffsetCurrent(targetOffset ?? 0, true)
      focusDoc()
      return
    }
    applyNoteBytes(resolved.path, bytes, {
      offset: targetOffset ?? 0,
      recordHistory: true,
      clearFind: true,
    })
    focusDoc()
  }

  function followSelectedLink(index: number): void {
    const link = links()[index]
    if (link) followLink(link)
  }

  // ----- Folders and reload --------------------------------------------------
  function indexFilesForTree(tree: DiscoveryNode): string[] {
    return treeFilePaths(tree)
  }

  function attachIndex(currentRoot: string | undefined, files: readonly string[], changed?: Set<string>): void {
    const existing = folderIndex()
    if (!currentRoot) {
      existing?.dispose()
      setFolderIndex(undefined)
      return
    }
    if (existing && existing.root === currentRoot) {
      existing.refresh(files, changed)
      setIndexVersion((value) => value + 1)
      return
    }
    existing?.dispose()
    const created = new FolderIndex(currentRoot, files, () => setIndexVersion((value) => value + 1))
    setFolderIndex(created)
    setIndexVersion((value) => value + 1)
  }

  function notifyDiscovery(result: DiscoveryResult): void {
    if (result.truncated && !truncatedToastShown) {
      truncatedToastShown = true
      toast(TRUNCATED_NOTICE)
    }
    if (result.unreadable > 0 && !unreadableToastShown) {
      unreadableToastShown = true
      toast(unreadableNotice(result.unreadable))
    }
  }

  function rescanFolder(changed?: Set<string>): void {
    const currentRoot = root()
    if (!currentRoot || sourceMode() === "stdin") return
    let result: DiscoveryResult
    try {
      result = discoverFolder(currentRoot)
    } catch {
      return
    }
    const changedPaths = new Set(changed ?? [])
    const currentIndex = folderIndex()
    for (const file of result.files) {
      const absolute = path.join(currentRoot, file)
      try {
        const stats = statSync(absolute)
        const previous = fileStats.get(file)
        if (
          (previous && (previous.size !== stats.size || previous.mtimeMs !== stats.mtimeMs || previous.ctimeMs !== stats.ctimeMs)) ||
          (!previous && currentIndex?.root === currentRoot && currentIndex.has(file))
        ) {
          changedPaths.add(file)
        }
        fileStats.set(file, { size: stats.size, mtimeMs: stats.mtimeMs, ctimeMs: stats.ctimeMs })
      } catch {
        fileStats.delete(file)
      }
    }
    for (const file of [...fileStats.keys()]) {
      if (!result.files.includes(file)) fileStats.delete(file)
    }
    setBaseDiscovery(result)
    const files = indexFilesForTree(displayTree())
    attachIndex(currentRoot, files, changedPaths)
    notifyDiscovery(result)
  }

  function switchFolder(nextRoot: string): void {
    truncatedToastShown = false
    unreadableToastShown = false
    fileStats.clear()
    watcherGeneration++
    watcher?.dispose()
    watcher = undefined
    watcherRoot = undefined
    rawBytes = undefined
    const result = safeDiscover(nextRoot)
    seedFileStats(nextRoot, result.files)
    setSourceMode("folder")
    setRoot(nextRoot)
    setNotePath(undefined)
    setContent("")
    setDeleted(false)
    setExplicitRelative(undefined)
    setBaseDiscovery(result)
    setExpandedDirs(new Set<string>())
    setTreeSelected(undefined)
    setSidebarTab("files")
    setOutlineSelected(-1)
    setFindOpen(false)
    setFindQuery("")
    setFindLastQuery("")
    setFindActive(undefined)
    setHistory(clearHistory(history()))
    setRecents([])
    setPanelOpen(false)
    setConfirmExit(false)
    setThemePickerOpen(false)
    setPreviewPreference(undefined)
    setSwitcherOpen(false)
    setSwitcherQuery("")
    setSwitcherSelected(0)
    setSwitcherPreview(undefined)
    setLinksOpen(false)
    setLinksSelected(0)
    setPathPromptOpen(false)
    setPathInput("")
    setPathError(undefined)
    setSidebarVisible(cols() >= NARROW_SIDEBAR_COLUMNS)
    setDrawerOpen(false)
    setSidebarFocus("doc")
    attachIndex(nextRoot, indexFilesForTree(result.tree))
    notifyDiscovery(result)
    scrollTop()
  }

  function openPathPrompt(): void {
    setPathInput(root() ?? props.cwd)
    setPathError(undefined)
    setPathPromptOpen(true)
  }

  function commitPathPrompt(): void {
    const raw = pathInput()
    if (!raw.trim()) {
      setPathError("Path is required")
      return
    }
    const home = process.env.HOME || os.homedir()
    let expanded = raw
    if (expanded === "~") expanded = home
    else if (expanded.startsWith("~/")) expanded = path.join(home, expanded.slice(2))
    const base = root() ?? props.cwd
    const resolved = path.isAbsolute(expanded) ? path.resolve(expanded) : path.resolve(base, expanded)
    let canonical: string
    try {
      canonical = realpathSync(resolved)
    } catch {
      setPathError(`Not a readable directory: ${raw}`)
      return
    }
    if (!isReadableDirectory(canonical)) {
      setPathError(`Not a readable directory: ${raw}`)
      return
    }
    if (sourceMode() !== "stdin" && root() === canonical) {
      setPathPromptOpen(false)
      setPathError(undefined)
      return
    }
    setPathPromptOpen(false)
    setPathError(undefined)
    switchFolder(canonical)
  }

  function recalcFindAfterReload(text: string, oldOffset: number | undefined): void {
    const query = findQuery()
    if (!query) return
    const newDocument = parseDocument(text)
    const matches = computeFindMatches(newDocument, query)
    if (matches.length === 0) {
      setFindActive({ unit: 0, start: 0 })
      return
    }
    setFindActive(nearestFindMatch(matches, oldOffset))
  }

  function handleFileSystemEvent(generation: number): void {
    if (generation !== watcherGeneration || disposed) return
    const currentRoot = root()
    if (!currentRoot || sourceMode() === "stdin") return
    const currentNote = notePath()
    let changed = new Set<string>()
    if (currentNote) {
      const relative = relativeInside(currentRoot, currentNote)
      try {
        const bytes = readFileSync(currentNote)
        const wasDeleted = deleted()
        if (wasDeleted) {
          const oldAnchor = readingAnchor()
          const oldFindOffset = currentFindSourceOffset()
          const text = new TextDecoder("utf-8").decode(bytes)
          rawBytes = bytes
          setDeleted(false)
          if (text !== content()) setContent(text)
          recalcFindAfterReload(text, oldFindOffset)
          restoreOffset(oldAnchor)
          toast("Reloaded")
          if (relative) changed.add(relative)
        } else if (!rawBytes || !bytes.equals(rawBytes)) {
          const oldAnchor = readingAnchor()
          const oldFindOffset = currentFindSourceOffset()
          const text = new TextDecoder("utf-8").decode(bytes)
          rawBytes = bytes
          setContent(text)
          recalcFindAfterReload(text, oldFindOffset)
          restoreOffset(oldAnchor)
          toast("Reloaded")
          if (relative) changed.add(relative)
        }
      } catch (error) {
        const code = (error as { code?: string } | undefined)?.code
        if (code === "ENOENT") {
          if (!deleted()) {
            setDeleted(true)
            setExplicitRelative((value) => value)
          }
          if (relative) changed.add(relative)
        } else {
          toast(`Unable to read ${path.basename(currentNote)}`)
        }
      }
    }
    rescanFolder(changed)
    updateWatcherTargets()
  }

  function updateWatcherTargets(): void {
    if (!watcher) return
    const currentRoot = root()
    if (!currentRoot || sourceMode() === "stdin") {
      watcher.setTargets([])
      return
    }
    const discovery = baseDiscovery()
    const dirs = [
      currentRoot,
      ...discovery.directories
        .filter((relative) => relative !== "")
        .map((relative) => path.join(currentRoot, relative)),
    ]
    watcher.setTargets(dirs, notePath())
  }

  // ----- Watcher lifecycle ---------------------------------------------------
  createEffect(() => {
    const mode = sourceMode()
    const currentRoot = root()
    const discovery = baseDiscovery()
    const currentNote = notePath()
    deleted()
    if (mode === "stdin" || !currentRoot) {
      watcherGeneration++
      watcher?.dispose()
      watcher = undefined
      watcherRoot = undefined
      return
    }
    if (!watcher || watcherRoot !== currentRoot) {
      watcher?.dispose()
      const generation = ++watcherGeneration
      watcher = new FolderWatcher({
        debounceMs: props.watchDebounceMs,
        pollIntervalMs: props.watchPollIntervalMs,
        watchFactory: props.watchFactory,
        onChange: () => {
          if (generation === watcherGeneration) handleFileSystemEvent(generation)
        },
      })
      watcherRoot = currentRoot
    }
    const dirs = [
      currentRoot,
      ...discovery.directories
        .filter((relative) => relative !== "")
        .map((relative) => path.join(currentRoot, relative)),
    ]
    watcher.setTargets(dirs, currentNote)
  })

  // Initial folder index and notifications.
  if (initialRoot) {
    attachIndex(initialRoot, indexFilesForTree(displayTree()))
    notifyDiscovery(baseDiscovery())
  }

  // ----- Zen -----------------------------------------------------------------
  function enterZen(): void {
    zenSaved = {
      visible: sidebarVisible(),
      drawer: drawerOpen(),
      tab: sidebarTab(),
      focus: sidebarFocus(),
    }
    const anchor = readingAnchor()
    setZen(true)
    setSidebarFocus("doc")
    restoreOffset(anchor)
    setLayoutTick((value) => value + 1)
  }

  function exitZen(): void {
    const anchor = readingAnchor()
    setZen(false)
    if (zenSaved) {
      setSidebarVisible(zenSaved.visible)
      setDrawerOpen(zenSaved.drawer)
      setSidebarTab(zenSaved.tab)
      setSidebarFocus(zenSaved.visible || zenSaved.drawer ? zenSaved.focus : "doc")
    } else {
      setSidebarFocus("doc")
    }
    zenSaved = undefined
    restoreOffset(anchor)
    setLayoutTick((value) => value + 1)
  }

  function toggleZen(): void {
    if (zen()) exitZen()
    else enterZen()
  }

  // ----- Theme picker and settings ------------------------------------------
  function openThemePicker(): void {
    const index = Math.max(0, themePreferences.indexOf(settings().themeName))
    setThemePickerSelected(index)
    setPreviewPreference(settings().themeName)
    setThemePickerOpen(true)
  }

  function moveThemePicker(delta: number): void {
    const count = themePreferences.length
    if (count === 0) return
    const next = Math.min(count - 1, Math.max(0, themePickerSelected() + delta))
    setThemePickerSelected(next)
    setPreviewPreference(themePreferences[next] ?? settings().themeName)
  }

  function commitThemePicker(): void {
    const choice = themePreferences[themePickerSelected()] ?? settings().themeName
    setPreviewPreference(undefined)
    setSettings((current) => ({ ...current, themeName: choice }))
    setThemePickerOpen(false)
  }

  function cancelThemePicker(): void {
    setPreviewPreference(undefined)
    setThemePickerOpen(false)
  }

  function openSettings(): void {
    setPanelOpen(true)
  }

  function closeSettings(): void {
    setPanelOpen(false)
  }

  function changeCurrentSetting(direction: number): void {
    const key = settingKeys[selectedSetting()]
    if (!key) return
    setSettings((current) => changeSetting(current, key, direction, themePreferences))
  }

  // ----- Key routing ---------------------------------------------------------
  function handleSidebarKey(key: KeyEvent): boolean {
    if (zen()) return false
    const tab = sidebarTab()
    const plain = !key.ctrl && !key.meta && !key.shift
    if (tab === "files") {
      if (key.name === "up" || (plain && key.name === "k")) { moveTree(-1); return true }
      if (key.name === "down" || (plain && key.name === "j")) { moveTree(1); return true }
      if (key.name === "return" || key.name === "enter") { activateSelectedTreeRow(); return true }
      if (key.name === "right") { treeKeyRight(); return true }
      if (key.name === "left") { treeKeyLeft(); return true }
      if (key.name === "1") { setSidebarTab("files"); return true }
      if (key.name === "2") { switchSidebarTab("outline"); return true }
      if (key.name === "tab" || key.name === "escape" || key.name === "esc") { focusDoc(); return true }
      return false
    }
    if (key.name === "up" || (plain && key.name === "k")) { moveOutline(-1); return true }
    if (key.name === "down" || (plain && key.name === "j")) { moveOutline(1); return true }
    if (key.name === "return" || key.name === "enter") { activateOutline(outlineSelected()); return true }
    if (key.name === "1") { setSidebarTab("files"); return true }
    if (key.name === "2") { switchSidebarTab("outline"); return true }
    if (key.name === "tab" || key.name === "escape" || key.name === "esc") { focusDoc(); return true }
    if (key.name === "right" || key.name === "left") return true
    return false
  }

  function handleDocKey(key: KeyEvent): boolean {
    if (isCtrlP(key)) {
      openSwitcher()
      return true
    }
    if (key.ctrl || key.meta) return false
    if (!showDocument() && sourceMode() === "folder") {
      // The empty folder document pane also accepts tree navigation so a
      // folder browser can be driven immediately or after Tab focuses it.
      if (key.name === "up" || (key.name === "k" && !key.shift)) { moveTree(-1); return true }
      if (key.name === "down" || (key.name === "j" && !key.shift)) { moveTree(1); return true }
      if (key.name === "return" || key.name === "enter") { activateSelectedTreeRow(); return true }
      if (key.name === "right") { treeKeyRight(); return true }
      if (key.name === "left") { treeKeyLeft(); return true }
      if (key.name === "1") { switchSidebarTab("files"); return true }
      if (key.name === "2") { switchSidebarTab("outline"); return true }
    }
    if (key.name === "c") { openSettings(); return true }
    if (key.name === "q") { setConfirmExit(true); return true }
    if (key.name === "o") { openPathPrompt(); return true }
    if (key.name === "t") { openThemePicker(); return true }
    if (key.name === "z") { toggleZen(); return true }
    if (key.name === "/") { openFind(); return true }
    if (findQuery() !== "" && (key.name === "n" || isUpperKey(key, "n"))) {
      stepFind(isUpperKey(key, "n") ? -1 : 1)
      return true
    }
    if (key.name === "[") { jumpHeadingPrev(); return true }
    if (key.name === "]") { jumpHeadingNext(); return true }
    if (isUpperKey(key, "h")) { restoreHistory("back"); return true }
    if (isUpperKey(key, "l")) { restoreHistory("forward"); return true }
    if (key.name === "f") { openLinkPicker(); return true }
    if (key.name === "tab") {
      if (zen()) return true
      focusSidebar()
      return true
    }
    if (isUpperKey(key, "g")) { scrollBottom(); return true }
    if (plainScroll(key)) {
      if (key.name === "j") { scrollLines(1); return true }
      if (key.name === "k") { scrollLines(-1); return true }
      if (key.name === "g") { scrollTop(); return true }
      if (key.name === "down") { scrollLines(1); return true }
      if (key.name === "up") { scrollLines(-1); return true }
    }
    if (key.name === "pageup" || key.name === "page_up") { scrollPage(-1); return true }
    if (key.name === "pagedown" || key.name === "page_down") { scrollPage(1); return true }
    return false
  }

  function plainScroll(key: KeyEvent): boolean {
    if (key.ctrl || key.meta) return false
    if (key.name === "down" || key.name === "up") return true
    if (key.shift) return false
    return key.name === "j" || key.name === "k" || key.name === "g"
  }

  function handleThemeKey(key: KeyEvent): void {
    if (key.name === "up" || key.name === "k" || key.name === "left" || key.name === "h") { moveThemePicker(-1); return }
    if (key.name === "down" || key.name === "j" || key.name === "right" || key.name === "l") { moveThemePicker(1); return }
    if (key.name === "pageup") { moveThemePicker(-5); return }
    if (key.name === "pagedown") { moveThemePicker(5); return }
    if (key.name === "return" || key.name === "enter") { commitThemePicker(); return }
    if (key.name === "escape" || key.name === "esc") { cancelThemePicker(); return }
  }

  function handlePathKey(key: KeyEvent): void {
    if (key.name === "escape" || key.name === "esc") {
      setPathPromptOpen(false)
      setPathError(undefined)
      return
    }
    if (key.name === "return" || key.name === "enter") {
      commitPathPrompt()
      return
    }
    const input = textInput(key)
    if (input) {
      setPathInput((value) => applyTextInput(value, input))
      setPathError(undefined)
    }
  }

  function handleSwitcherKey(key: KeyEvent): void {
    const input = textInput(key)
    if (input) {
      setSwitcherQuery((value) => applyTextInput(value, input))
      setSwitcherSelected(0)
      return
    }
    const results = switcherResults().results
    const count = results.length
    if (key.name === "up") {
      setSwitcherSelected((value) => Math.max(0, Math.min(count - 1, value - 1)))
      return
    }
    if (key.name === "down") {
      setSwitcherSelected((value) => Math.min(Math.max(0, count - 1), value + 1))
      return
    }
    if (key.name === "pageup") {
      setSwitcherSelected((value) => Math.max(0, value - 10))
      return
    }
    if (key.name === "pagedown") {
      setSwitcherSelected((value) => Math.min(Math.max(0, count - 1), value + 10))
      return
    }
    if (key.name === "return" || key.name === "enter") {
      openSwitcherResult(switcherSelected())
      return
    }
    if (key.name === "escape" || key.name === "esc") {
      setSwitcherOpen(false)
      return
    }
  }

  function handleLinksKey(key: KeyEvent): void {
    const count = links().length
    if (key.name === "up" || key.name === "k") {
      setLinksSelected((value) => Math.max(0, Math.min(count - 1, value - 1)))
      return
    }
    if (key.name === "down" || key.name === "j") {
      setLinksSelected((value) => Math.min(Math.max(0, count - 1), value + 1))
      return
    }
    if (key.name === "return" || key.name === "enter") {
      followSelectedLink(linksSelected())
      return
    }
    if (key.name === "escape" || key.name === "esc") {
      setLinksOpen(false)
      return
    }
    if (/^[1-9]$/.test(key.name)) {
      const index = Number(key.name) - 1
      if (index < Math.min(9, count)) followSelectedLink(index)
    }
  }

  function handleFindKey(key: KeyEvent): void {
    if (key.name === "return" || key.name === "enter") {
      acceptFind()
      return
    }
    if (key.name === "escape" || key.name === "esc") {
      clearFind()
      return
    }
    const input = textInput(key)
    if (input) {
      const next = applyTextInput(findQuery(), input)
      setFindQueryAndMatch(next)
    }
  }

  function handleSettingsKey(key: KeyEvent): void {
    if (key.name === "q" && !key.ctrl && !key.meta) {
      setConfirmExit(true)
      return
    }
    if (key.name === "c" || key.name === "escape" || key.name === "esc") {
      closeSettings()
      return
    }
    if (key.name === "up" || key.name === "k") {
      setSelectedSetting((index) => (index + settingKeys.length - 1) % settingKeys.length)
      return
    }
    if (key.name === "down" || key.name === "j") {
      setSelectedSetting((index) => (index + 1) % settingKeys.length)
      return
    }
    if (key.name === "left" || key.name === "h") {
      changeCurrentSetting(-1)
      return
    }
    if (key.name === "right" || key.name === "l" || key.name === "return" || key.name === "enter") {
      changeCurrentSetting(1)
    }
  }

  function handleQuitConfirmKey(key: KeyEvent): void {
    if (!key.ctrl && (key.name === "y" || key.name === "return" || key.name === "enter")) {
      props.onExit()
      return
    }
    if (key.name === "n" || key.name === "escape" || key.name === "esc") {
      setConfirmExit(false)
    }
  }

  const onKeypress: Parameters<typeof renderer.keyInput.on<"keypress">>[1] = (key) => {
    const route = resolveKeyRoute(key, {
      quitConfirm: confirmExit(),
      themePicker: themePickerOpen(),
      pathPrompt: pathPromptOpen(),
      switcher: switcherOpen(),
      links: linksOpen(),
      findBar: findOpen(),
      settings: panelOpen(),
      focus: sidebarFocus(),
    })
    switch (route.kind) {
      case "ignore":
        key.preventDefault()
        return
      case "exit":
        key.preventDefault()
        props.onExit()
        return
      case "quitConfirm":
        handleQuitConfirmKey(key)
        key.preventDefault()
        return
      case "theme":
        handleThemeKey(key)
        key.preventDefault()
        return
      case "path":
        handlePathKey(key)
        key.preventDefault()
        return
      case "switcher":
        handleSwitcherKey(key)
        key.preventDefault()
        return
      case "links":
        handleLinksKey(key)
        key.preventDefault()
        return
      case "find":
        handleFindKey(key)
        key.preventDefault()
        return
      case "settings":
        handleSettingsKey(key)
        key.preventDefault()
        return
      case "sidebar":
        if (handleSidebarKey(key)) {
          key.preventDefault()
          return
        }
        if (handleDocKey(key)) key.preventDefault()
        return
      case "doc":
        if (handleDocKey(key)) key.preventDefault()
        return
    }
  }
  renderer.keyInput.on("keypress", onKeypress)
  onCleanup(() => renderer.keyInput.off("keypress", onKeypress))

  onCleanup(() => {
    disposed = true
    clearInterval(positionTimer)
    if (toastTimer !== undefined) clearTimeout(toastTimer)
    renderer.off(CliRenderEvents.THEME_MODE, onThemeMode)
    renderer.off("resize", onResize)
    watcherGeneration++
    watcher?.dispose()
    folderIndex()?.dispose()
  })

  const state = (): StatusLineState => ({
    title: title(),
    mode: statusThemeMode(effectivePreference(), rendererThemeMode()),
    protocol: graphics.protocol(),
    cell: graphics.cell() ? `${graphics.cell()!.width}x${graphics.cell()!.height}` : undefined,
    position: position(),
    hint: copyStatus() ?? "c:config q:quit",
  })

  const renderUnit: RenderUnit = (info, body) => (
    <UnitAnchor registry={anchors} info={info}>{body}</UnitAnchor>
  )

  function DocumentMarkdown() {
    return (
      <MarkdownRenderer
        document={() => document()}
        renderer={renderer}
        theme={theme()}
        assetBase={() => assetBase()}
        config={() => ({
          ...props.config,
          mermaid: { ...props.config.mermaid, classLayout: settings().classLayout },
        })}
        frame={() => zen() ? { ...settings().frame, enabled: false } : settings().frame}
        tables={() => settings().tables}
        cwd={props.cwd}
        discoverConfig={false}
        renderUnit={renderUnit}
        find={() => findHighlight()}
      />
    )
  }

  const settingsOverlay = () => (
    <box
      position="absolute"
      left={0}
      top={0}
      width="100%"
      height="100%"
      zIndex={80}
      backgroundColor={theme().background.base}
      flexDirection="column"
    >
      <scrollbox width="100%" flexGrow={1} contentOptions={{ paddingLeft: 2, paddingTop: 1, paddingBottom: 1 }}>
        <text fg={theme().text.base}>Configuration</text>
        <text fg={theme().text.muted}>Up/Down: select  Left/Right: change  c/Esc: close  q: confirm quit</text>
        <box height={1} />
        <For each={settingRows(settings())}>
          {(row, index) => (
            <text fg={selectedSetting() === index() ? theme().accent : theme().text.base}>
              {selectedSetting() === index() ? "❯ " : "  "}{row.label}: {row.value}
            </text>
          )}
        </For>
      </scrollbox>
    </box>
  )

  return (
    <box width="100%" height="100%" flexDirection="column" backgroundColor={theme().background.base}>
      <box position="relative" flexGrow={1} flexDirection="column">
        <box flexGrow={1} flexDirection="row">
          <Show when={!zen() && cols() >= NARROW_SIDEBAR_COLUMNS && sidebarVisible()}>
            <SidePanel
              theme={theme()}
              width={sidebarWidth()}
              tab={sidebarTab()}
              rows={treeRows()}
              treeSelected={treeSelected()}
              openFile={openRelative()}
              outline={outline()}
              outlineSelected={outlineSelected()}
              currentHeading={currentHeadingIndex()}
              truncated={baseDiscovery().truncated}
              stdin={sourceMode() === "stdin"}
              onTab={(tab) => switchSidebarTab(tab)}
              onRowClick={(row) => rowClick(row)}
              onOutlineClick={(index) => {
                setSidebarFocus("sidebar")
                activateOutline(index)
              }}
            />
          </Show>
          <box flexGrow={1} flexDirection="column">
            <box flexGrow={1} flexDirection="column">
              <scrollbox
                ref={(element) => {
                  scroll = element
                }}
                width="100%"
                flexGrow={1}
                contentOptions={zen()
                  ? { paddingLeft: 0, paddingRight: 0, paddingTop: 1, paddingBottom: 1 }
                  : { paddingLeft: 1, paddingRight: 1, paddingTop: 1, paddingBottom: 1 }}
              >
                <Show
                  when={showDocument()}
                  fallback={
                    <box flexDirection="column" paddingLeft={1}>
                      <text fg={theme().text.base}>{`Folder: ${root() ?? ""}`}</text>
                      <text fg={theme().text.muted}>Enter: open note  Tab: sidebar  Ctrl+P: switcher  o: folder  q: quit</text>
                    </box>
                  }
                >
                  <Show
                    when={zen()}
                    fallback={<DocumentMarkdown />}
                  >
                    <box
                      width={zenColumnWidth()}
                      marginLeft={zenLeftGutter()}
                      paddingLeft={1}
                      paddingRight={1}
                      flexDirection="column"
                    >
                      <DocumentMarkdown />
                    </box>
                  </Show>
                </Show>
              </scrollbox>
              <Show when={findOpen()}>
                <FindBar theme={theme()} query={findQuery()} label={findLabel()} />
              </Show>
            </box>
          </box>
        </box>
        <Show when={!zen() && cols() < NARROW_SIDEBAR_COLUMNS && drawerOpen()}>
          <box position="absolute" left={0} top={0} width="100%" height="100%" zIndex={30}>
            <SidePanel
              theme={theme()}
              width="100%"
              tab={sidebarTab()}
              rows={treeRows()}
              treeSelected={treeSelected()}
              openFile={openRelative()}
              outline={outline()}
              outlineSelected={outlineSelected()}
              currentHeading={currentHeadingIndex()}
              truncated={baseDiscovery().truncated}
              stdin={sourceMode() === "stdin"}
              onTab={(tab) => switchSidebarTab(tab)}
              onRowClick={(row) => rowClick(row)}
              onOutlineClick={(index) => {
                setSidebarFocus("sidebar")
                activateOutline(index)
              }}
            />
          </box>
        </Show>
        <Show when={deleted()}>
          <box
            position="absolute"
            left={0}
            top={0}
            width="100%"
            zIndex={40}
            backgroundColor={theme().background.base}
            paddingLeft={1}
          >
            <text fg={theme().text.feedback.error}>Deleted on disk</text>
          </box>
        </Show>
        <Show when={toastMessage()}>
          <box
            position="absolute"
            left={1}
            bottom={0}
            zIndex={50}
            backgroundColor={theme().background.base}
            paddingLeft={1}
            paddingRight={1}
          >
            <text fg={theme().accent}>{toastMessage()}</text>
          </box>
        </Show>
        <Show when={switcherOpen()}>
          <QuickSwitcher
            theme={theme()}
            cols={cols()}
            rows={contentRows()}
            query={switcherQuery()}
            results={switcherResults().results}
            selected={switcherSelected()}
            preview={switcherPreview()}
            notice={switcherResults().notice}
            onSelect={(index) => setSwitcherSelected(index)}
            onOpen={(index) => openSwitcherResult(index)}
          />
        </Show>
        <Show when={themePickerOpen()}>
          <ThemePicker
            theme={theme()}
            previewTheme={resolvePreferenceTheme(
              themePreferences[themePickerSelected()] ?? settings().themeName,
              rendererThemeMode(),
              themeEnv,
            ).theme}
            previewName={effectiveThemeName(
              themePreferences[themePickerSelected()] ?? settings().themeName,
              rendererThemeMode(),
            )}
            items={themePreferences}
            selected={themePickerSelected()}
            cols={cols()}
            rows={contentRows()}
          />
        </Show>
        <Show when={pathPromptOpen()}>
          <PathPrompt
            theme={theme()}
            cols={cols()}
            rows={contentRows()}
            value={pathInput()}
            error={pathError()}
          />
        </Show>
        <Show when={linksOpen()}>
          <LinkPicker
            theme={theme()}
            cols={cols()}
            rows={contentRows()}
            links={links()}
            selected={linksSelected()}
            onSelect={(index) => setLinksSelected(index)}
            onOpen={(index) => followSelectedLink(index)}
          />
        </Show>
        <Show when={panelOpen()}>
          {settingsOverlay()}
        </Show>
        <Show when={confirmExit()}>
          <box
            position="absolute"
            left={0}
            top={0}
            width="100%"
            height="100%"
            zIndex={90}
            backgroundColor={theme().background.base}
            flexDirection="column"
            alignItems="center"
            justifyContent="center"
          >
            <text fg={theme().accent}>Quit viewer?</text>
            <text fg={theme().text.muted}>Configuration changes are not saved.</text>
            <text fg={theme().text.base}>Enter/y: exit  n/Esc: stay</text>
          </box>
        </Show>
      </box>
      <Show when={statusEnabled()}>
        <StatusLine
          theme={theme()}
          state={state}
          fields={props.config.statusline?.fields}
          separator={props.config.statusline?.separator}
          border={props.config.statusline?.border ?? "top"}
          style={props.config.statusline?.style}
          highlight={props.config.statusline?.highlight}
        />
      </Show>
    </box>
  )
}
