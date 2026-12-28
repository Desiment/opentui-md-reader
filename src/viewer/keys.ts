export type KeyLike = {
  readonly name: string
  readonly ctrl: boolean
  readonly meta?: boolean
  readonly shift?: boolean
  readonly super?: boolean
  readonly sequence?: string
  readonly raw?: string
}

export type FocusArea = "doc" | "sidebar"

export type KeyState = {
  readonly quitConfirm: boolean
  readonly themePicker: boolean
  readonly pathPrompt: boolean
  readonly switcher: boolean
  readonly links: boolean
  readonly findBar: boolean
  readonly settings: boolean
  readonly focus: FocusArea
}

export type KeyRoute =
  | { readonly kind: "ignore" }
  | { readonly kind: "exit" }
  | { readonly kind: "quitConfirm" }
  | { readonly kind: "theme" }
  | { readonly kind: "path" }
  | { readonly kind: "switcher" }
  | { readonly kind: "links" }
  | { readonly kind: "find" }
  | { readonly kind: "settings" }
  | { readonly kind: "sidebar" }
  | { readonly kind: "doc" }

export function resolveKeyRoute(key: KeyLike, state: KeyState): KeyRoute {
  // Some terminals forward Ctrl+Shift+C; it belongs to the terminal and is
  // intentionally ignored here.
  if (key.ctrl && key.shift && key.name.toLowerCase() === "c") return { kind: "ignore" }
  if (key.ctrl && key.name.toLowerCase() === "c") return { kind: "exit" }
  if (state.quitConfirm) return { kind: "quitConfirm" }
  if (state.themePicker) return { kind: "theme" }
  if (state.pathPrompt) return { kind: "path" }
  if (state.switcher) return { kind: "switcher" }
  if (state.links) return { kind: "links" }
  if (state.findBar) return { kind: "find" }
  if (state.settings) return { kind: "settings" }
  if (state.focus === "sidebar") return { kind: "sidebar" }
  return { kind: "doc" }
}

export type TextInput =
  | { readonly kind: "insert"; readonly text: string }
  | { readonly kind: "backspace" }
  | null

function isPrintable(text: string): boolean {
  if (!text) return false
  for (const char of text) {
    const code = char.codePointAt(0)!
    if (code < 0x20 || code === 0x7f) return false
  }
  return true
}

const namedKeys = new Set([
  "escape", "esc", "return", "enter", "tab", "backspace", "delete", "up", "down", "left", "right",
  "home", "end", "pageup", "pagedown", "insert", "space",
])

// Printable Unicode input for text fields. Backspace removes one code point.
export function textInput(key: KeyLike): TextInput {
  if (key.ctrl || key.meta || key.super) return null
  const name = key.name
  if (name === "backspace") return { kind: "backspace" }
  if (name === "space") return { kind: "insert", text: " " }
  const sequence = key.sequence ?? key.raw
  if (sequence !== undefined) {
    if (sequence === "") return null
    if (isPrintable(sequence) && !sequence.startsWith("\x1b")) {
      // Named navigation keys sometimes carry no printable sequence; reject
      // any named key whose sequence is empty or escaped.
      return { kind: "insert", text: sequence }
    }
  }
  if (namedKeys.has(name)) return null
  if (name.length > 0 && isPrintable(name)) return { kind: "insert", text: name }
  return null
}

export function applyTextInput(value: string, input: TextInput): string {
  if (!input) return value
  if (input.kind === "insert") return value + input.text
  const chars = [...value]
  chars.pop()
  return chars.join("")
}

export function removeLastCodePoint(value: string): string {
  const chars = [...value]
  chars.pop()
  return chars.join("")
}

export function isCtrlP(key: KeyLike): boolean {
  return Boolean(key.ctrl) && !key.shift && key.name.toLowerCase() === "p"
}

export function isUpperKey(key: KeyLike, letter: string): boolean {
  const lower = letter.toLowerCase()
  if (key.name === letter.toUpperCase()) return true
  if (!key.shift) return false
  return key.name.toLowerCase() === lower
}

export function isPlainLetter(key: KeyLike, letter: string): boolean {
  return !key.ctrl && !key.meta && key.name.toLowerCase() === letter.toLowerCase()
}
