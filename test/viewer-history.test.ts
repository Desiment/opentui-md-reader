import { describe, expect, test } from "bun:test"
import { clearHistory, createHistory, popBack, popForward, pushHistory, type HistoryEntry } from "../src/viewer/history"

const a: HistoryEntry = { notePath: "/a.md", sourceAnchor: 10 }
const b: HistoryEntry = { notePath: "/b.md", sourceAnchor: 20 }
const c: HistoryEntry = { notePath: "/c.md", sourceAnchor: 30 }

describe("viewer history stacks", () => {
  test("pushing clears forward and popping moves entries between stacks", () => {
    let history = pushHistory(createHistory(), a)
    history = pushHistory(history, b)
    const back = popBack(history, c)
    expect(back.kind).toBe("target")
    if (back.kind !== "target") return
    expect(back.target).toEqual(b)
    expect(back.history.back).toEqual([a])
    expect(back.history.forward).toEqual([c])
    const forward = popForward(back.history, b)
    expect(forward.kind).toBe("target")
    if (forward.kind !== "target") return
    expect(forward.target).toEqual(c)
    expect(forward.history.back).toEqual([a, b])
    expect(forward.history.forward).toEqual([])
  })

  test("empty stacks report empty and new navigation clears forward without wrapping", () => {
    expect(popBack(createHistory(), a)).toEqual({ kind: "empty" })
    expect(popForward(createHistory(), a)).toEqual({ kind: "empty" })
    let history = pushHistory(pushHistory(createHistory(), a), b)
    const back = popBack(history, c)
    if (back.kind !== "target") throw new Error("expected target")
    history = pushHistory(back.history, a)
    expect(history.forward).toEqual([])
    expect(clearHistory(history)).toEqual({ back: [], forward: [] })
  })
})
