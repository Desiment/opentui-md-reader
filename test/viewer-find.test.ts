import { describe, expect, test } from "bun:test"
import type { FindMatch } from "opentui-markdown-render"
import {
  findBarLabel,
  initialFindMatch,
  nearestFindMatch,
  stepFindMatch,
} from "../src/viewer/find"

const matches: FindMatch[] = [
  { unit: 1, start: 2, end: 8, unitSource: { start: 20, end: 40 } },
  { unit: 3, start: 0, end: 6, unitSource: { start: 120, end: 160 } },
]

describe("find matching helpers", () => {
  test("nearest match falls back to the first match when no source offset exists", () => {
    expect(nearestFindMatch(matches, undefined)).toEqual({ unit: 1, start: 2 })
    expect(nearestFindMatch(matches, 130)).toEqual({ unit: 3, start: 0 })
    expect(nearestFindMatch([], undefined)).toEqual({ unit: 0, start: 0 })
  })

  test("initial, next and previous selection wrap and label current position", () => {
    const first = initialFindMatch(matches, 2)
    expect(first?.unit).toBe(3)
    expect(initialFindMatch(matches, 9)?.unit).toBe(1)
    const next = stepFindMatch(matches, { unit: 3, start: 0 }, 1)
    expect(next?.unit).toBe(1)
    const prev = stepFindMatch(matches, { unit: 1, start: 2 }, -1)
    expect(prev?.unit).toBe(3)
    expect(findBarLabel(matches, { unit: 3, start: 0 })).toBe("2/2")
    expect(findBarLabel(matches, { unit: 9, start: 0 })).toBe("0/0")
    expect(findBarLabel([], undefined)).toBe("0/0")
  })
})
