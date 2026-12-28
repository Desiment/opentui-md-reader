import { findDocumentText, type Document, type FindMatch, type FindMatchRef } from "opentui-markdown-render"

export type FindState = {
  readonly open: boolean
  readonly query: string
  readonly lastQuery: string
  readonly active: FindMatchRef | undefined
  readonly matches: readonly FindMatch[]
}

export function createFindState(): FindState {
  return { open: false, query: "", lastQuery: "", active: undefined, matches: [] }
}

export function computeFindMatches(document: Document | undefined, query: string): FindMatch[] {
  if (!document || !query) return []
  return findDocumentText(document, query)
}

// The initial match is the first match whose unit is at/after the top visible
// unit, wrapping around to the first match in the document.
export function initialFindMatch(matches: readonly FindMatch[], topVisibleUnit: number | null): FindMatch | undefined {
  if (matches.length === 0) return undefined
  if (topVisibleUnit === null) return matches[0]
  return matches.find((match) => match.unit >= topVisibleUnit) ?? matches[0]
}

export function findMatchRef(match: FindMatch | undefined): FindMatchRef | undefined {
  return match ? { unit: match.unit, start: match.start } : undefined
}

export function findMatchEquals(a: FindMatchRef | undefined, b: FindMatchRef | undefined): boolean {
  return a?.unit === b?.unit && a?.start === b?.start
}

export function findIndex(matches: readonly FindMatch[], ref: FindMatchRef | undefined): number {
  if (!ref) return -1
  return matches.findIndex((match) => match.unit === ref.unit && match.start === ref.start)
}

export function stepFindMatch(
  matches: readonly FindMatch[],
  active: FindMatchRef | undefined,
  direction: 1 | -1,
): FindMatch | undefined {
  if (matches.length === 0) return undefined
  const index = findIndex(matches, active)
  if (index === -1) return direction > 0 ? matches[0] : matches[matches.length - 1]
  const next = (index + direction + matches.length) % matches.length
  return matches[next]
}

export function matchSourceOffset(match: FindMatch | undefined): number | undefined {
  if (!match) return undefined
  return (match.unitSource?.start ?? 0) + match.start
}

export function nearestFindMatch(matches: readonly FindMatch[], sourceOffset: number | undefined): FindMatchRef {
  if (matches.length === 0) return { unit: 0, start: 0 }
  if (sourceOffset === undefined) return { unit: matches[0]!.unit, start: matches[0]!.start }
  let best = matches[0]!
  let bestDistance = Infinity
  for (const match of matches) {
    const offset = (match.unitSource?.start ?? 0) + match.start
    const distance = Math.abs(offset - sourceOffset)
    if (distance < bestDistance) {
      best = match
      bestDistance = distance
    }
  }
  return { unit: best.unit, start: best.start }
}

export function findBarLabel(matches: readonly FindMatch[], active: FindMatchRef | undefined): string {
  const index = findIndex(matches, active)
  if (matches.length === 0 || index === -1) return "0/0"
  return `${index + 1}/${matches.length}`
}
