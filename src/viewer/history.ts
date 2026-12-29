export type HistoryEntry = {
  readonly notePath: string
  readonly sourceAnchor: number | undefined
}

export type History = {
  readonly back: HistoryEntry[]
  readonly forward: HistoryEntry[]
}

export function createHistory(): History {
  return { back: [], forward: [] }
}

export function pushHistory(history: History, entry: HistoryEntry): History {
  return { back: [...history.back, entry], forward: [] }
}

export function clearHistory(_history: History): History {
  return createHistory()
}

export type HistoryPop =
  | { readonly kind: "empty" }
  | {
      readonly kind: "target"
      readonly target: HistoryEntry
      readonly history: History
    }

export function popBack(history: History, current: HistoryEntry): HistoryPop {
  if (history.back.length === 0) return { kind: "empty" }
  const back = history.back.slice()
  const target = back.pop()!
  return {
    kind: "target",
    target,
    history: { back, forward: [...history.forward, current] },
  }
}

export function popForward(history: History, current: HistoryEntry): HistoryPop {
  if (history.forward.length === 0) return { kind: "empty" }
  const forward = history.forward.slice()
  const target = forward.pop()!
  return {
    kind: "target",
    target,
    history: { back: [...history.back, current], forward },
  }
}
