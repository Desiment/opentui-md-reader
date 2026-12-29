import type { Block, Document, Inline, ListItem, SourceRange } from "opentui-markdown-render"

export type OutlineHeading = {
  readonly level: 1 | 2 | 3 | 4 | 5 | 6
  readonly text: string
  readonly sourceStart: number | null
  readonly source: SourceRange | null
}

export type DocumentUnit = {
  readonly index: number
  readonly kind: "block" | "list-item"
  readonly source: SourceRange | null
}

export type InlineLink = {
  readonly label: string
  readonly href: string
  readonly sourceStart: number | null
}

function inlineText(inlines: readonly Inline[]): string {
  let text = ""
  for (const node of inlines) {
    switch (node.type) {
      case "text":
      case "code":
        text += node.text
        break
      case "strong":
      case "em":
      case "del":
      case "link":
        text += inlineText(node.children)
        break
      case "inline-image":
        text += node.alt
        break
      case "math":
        text += node.content
        break
      case "break":
        text += " "
        break
    }
  }
  return text
}

export function plainText(inlines: readonly Inline[]): string {
  return inlineText(inlines).replace(/\s+/g, " ").trim()
}

export function extractOutline(document: Document): OutlineHeading[] {
  const headings: OutlineHeading[] = []
  for (const block of document.blocks) {
    if (block.type !== "heading") continue
    headings.push({
      level: block.level,
      text: plainText(block.children),
      sourceStart: block.source?.start ?? null,
      source: block.source ?? null,
    })
  }
  return headings
}

// The renderer numbers rendered units in document order: every top-level
// non-list block is one unit and every top-level list item is one unit. This
// reproduces that numbering so host anchors and find matches agree.
export function documentUnits(document: Document): DocumentUnit[] {
  const units: DocumentUnit[] = []
  for (const block of document.blocks) {
    if (block.type === "list") {
      for (const item of block.items) {
        units.push({ index: units.length, kind: "list-item", source: item.source ?? null })
      }
    } else {
      units.push({ index: units.length, kind: "block", source: block.source ?? null })
    }
  }
  return units
}

function collectInlineLinks(inlines: readonly Inline[], links: InlineLink[], baseStart: number | null): void {
  let cursor: number | null = baseStart
  const advance = (text: string) => {
    if (cursor !== null) cursor += text.length
  }
  for (const node of inlines) {
    switch (node.type) {
      case "link": {
        const label = plainText(node.children)
        links.push({ label, href: node.href, sourceStart: cursor })
        // Links are leaves for picking purposes; walk nested content only to
        // advance positions if a parser ever produces an unusual nested link.
        advance(label)
        break
      }
      case "text":
      case "code":
        advance(node.text)
        break
      case "strong":
      case "em":
      case "del":
        collectInlineLinks(node.children, links, cursor)
        advance(inlineText(node.children))
        break
      case "inline-image":
        advance(node.alt)
        break
      case "math":
        advance(node.content)
        break
      case "break":
        advance(" ")
        break
    }
  }
}

function collectBlockLinks(block: Block, links: InlineLink[]): void {
  switch (block.type) {
    case "paragraph":
    case "heading":
      collectInlineLinks(block.children, links, block.source?.start ?? null)
      break
    case "quote":
      for (const child of block.blocks) collectBlockLinks(child, links)
      break
    case "list":
      for (const item of block.items) {
        for (const child of item.blocks) collectBlockLinks(child, links)
      }
      break
    case "table":
      for (const cell of block.header) collectInlineLinks(cell.children, links, block.source?.start ?? null)
      for (const row of block.rows) {
        for (const cell of row) collectInlineLinks(cell.children, links, block.source?.start ?? null)
      }
      break
    default:
      break
  }
}

export function extractLinks(document: Document): InlineLink[] {
  const links: InlineLink[] = []
  for (const block of document.blocks) collectBlockLinks(block, links)
  return links
}

function rangeContains(source: SourceRange, offset: number): boolean {
  return offset >= source.start && offset <= source.end
}

function rangeLength(source: SourceRange): number {
  return Math.max(0, source.end - source.start)
}

// Find the smallest rendered unit whose source range contains the offset.
// When the offset falls between units, choose the nearest following unit with
// a source range (or the last one before it).
export function unitIndexForOffset(document: Document, offset: number): number | null {
  const units = documentUnits(document)
  let containing: { index: number; length: number } | undefined
  let following: number | undefined
  let previous: number | undefined
  for (const unit of units) {
    if (!unit.source) continue
    if (rangeContains(unit.source, offset)) {
      const length = rangeLength(unit.source)
      if (!containing || length < containing.length) containing = { index: unit.index, length }
    }
    if (unit.source.start >= offset && following === undefined) following = unit.index
    if (unit.source.start <= offset) previous = unit.index
  }
  if (containing) return containing.index
  if (following !== undefined) return following
  if (previous !== undefined) return previous
  return units.length ? units[0]!.index : null
}

export function findHeadingIndexForOffset(headings: readonly OutlineHeading[], offset: number): number | null {
  let found: number | null = null
  for (let index = 0; index < headings.length; index++) {
    const start = headings[index]!.sourceStart
    if (start === null) continue
    if (start <= offset) found = index
    else break
  }
  return found
}

export function listItemText(item: ListItem): string {
  return item.blocks.map((block) => block.type === "paragraph" || block.type === "heading"
    ? plainText(block.children)
    : block.type === "code" || block.type === "display-math"
      ? block.content
      : "").join(" ").trim()
}
