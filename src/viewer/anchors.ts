import type { Accessor } from "solid-js"
import type { Renderable } from "@opentui/core"
import type { Document, SourceRange, UnitInfo } from "opentui-markdown-render"
import { documentUnits } from "./model"

export type AnchorNode = Pick<Renderable, "screenY" | "height"> & Renderable

export type AnchorUnit = {
  readonly index: number
  readonly kind: "block" | "list-item"
  readonly source: SourceRange | null
  readonly info: Accessor<UnitInfo>
  readonly node: () => AnchorNode | undefined
}

export type AnchorRegistry = {
  setDocument(document: Document | undefined): void
  register(info: Accessor<UnitInfo>, node: () => AnchorNode | undefined): () => void
  units(): AnchorUnit[]
  byIndex(index: number): AnchorUnit | undefined
  nearestIndex(offset: number): number | null
  firstCrossing(topRow: number): AnchorUnit | undefined
  readingAnchor(topRow: number): { readonly unit: AnchorUnit; readonly offset: number } | undefined
}

type Registration = {
  readonly id: number
  readonly info: Accessor<UnitInfo>
  readonly node: () => AnchorNode | undefined
}

function sameRange(a: SourceRange | null, b: SourceRange | null): boolean {
  return a?.start === b?.start && a?.end === b?.end
}

export function createAnchorRegistry(): AnchorRegistry {
  let canonical: ReturnType<typeof documentUnits> = []
  let registrations: Registration[] = []
  let nextId = 1

  const resolveIndex = (registration: Registration): number | null => {
    const info = registration.info()
    const source = info.source
    const kind = info.kind
    if (canonical.length === 0) return null
    if (source) {
      const exact = canonical.find((unit) => unit.kind === kind && sameRange(unit.source, source))
      if (exact) return exact.index
      const byRange = canonical.find((unit) => sameRange(unit.source, source))
      if (byRange) return byRange.index
    }
    const fallback = canonical.find((unit) => unit.kind === kind)
    return fallback?.index ?? null
  }

  const resolveUnits = (): AnchorUnit[] => {
    const units: AnchorUnit[] = []
    const seen = new Set<number>()
    for (const registration of registrations) {
      const index = resolveIndex(registration)
      if (index === null || seen.has(index)) continue
      const descriptor = canonical[index]
      if (!descriptor) continue
      seen.add(index)
      units.push({
        index,
        kind: descriptor.kind,
        source: descriptor.source,
        info: registration.info,
        node: registration.node,
      })
    }
    return units.sort((a, b) => a.index - b.index)
  }

  return {
    setDocument(document) {
      canonical = document ? documentUnits(document) : []
    },
    register(info, node) {
      const registration: Registration = { id: nextId++, info, node }
      registrations.push(registration)
      return () => {
        registrations = registrations.filter((entry) => entry.id !== registration.id)
      }
    },
    units() {
      return resolveUnits()
    },
    byIndex(index) {
      return resolveUnits().find((unit) => unit.index === index)
    },
    nearestIndex(offset) {
      const units = resolveUnits().filter((unit) => unit.source !== null)
      if (units.length === 0) return canonical.length ? 0 : null
      let containing: AnchorUnit | undefined
      for (const unit of units) {
        const source = unit.source!
        if (offset >= source.start && offset <= source.end) {
          if (!containing || source.end - source.start < containing.source!.end - containing.source!.start) {
            containing = unit
          }
        }
      }
      if (containing) return containing.index
      let after: AnchorUnit | undefined
      let before: AnchorUnit | undefined
      for (const unit of units) {
        const source = unit.source!
        if (source.start >= offset && (!after || source.start < after.source!.start)) after = unit
        if (source.end <= offset && (!before || source.end > before.source!.end)) before = unit
      }
      if (after) return after.index
      if (before) return before.index
      return units[units.length - 1]!.index
    },
    firstCrossing(topRow) {
      const units = resolveUnits().filter((unit) => unit.node())
      if (units.length === 0) return undefined
      const measured = units.map((unit) => {
        const node = unit.node()!
        return { unit, top: node.screenY, height: Math.max(1, node.height) }
      }).sort((a, b) => a.top - b.top || a.unit.index - b.unit.index)
      const crossing = measured.find((entry) => entry.top <= topRow && entry.top + entry.height > topRow)
      if (crossing) return crossing.unit
      // Fallback: closest unit at or above the top row, else the first one.
      let above: (typeof measured)[number] | undefined
      for (const entry of measured) {
        if (entry.top <= topRow) above = entry
      }
      return (above ?? measured[0])!.unit
    },
    readingAnchor(topRow) {
      const units = resolveUnits()
      const crossing = this.firstCrossing(topRow)
      if (crossing?.source) return { unit: crossing, offset: crossing.source.start }
      // Fallback: nearest layout unit that carries a source range, preferring
      // the closest unit around the crossing position.
      const crossingNode = crossing?.node()
      const position = crossingNode?.screenY ?? topRow
      const candidates = units.filter((unit) => unit.source && unit.node())
      if (candidates.length === 0) return undefined
      let best: AnchorUnit | undefined
      let bestDistance = Infinity
      for (const unit of candidates) {
        const distance = Math.abs(unit.node()!.screenY - position)
        if (distance < bestDistance) {
          best = unit
          bestDistance = distance
        }
      }
      return best?.source ? { unit: best, offset: best.source.start } : undefined
    },
  }
}
