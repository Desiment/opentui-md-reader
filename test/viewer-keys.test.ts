import { describe, expect, test } from "bun:test"
import {
  applyTextInput,
  isCtrlP,
  isUpperKey,
  removeLastCodePoint,
  resolveKeyRoute,
  textInput,
  type KeyState,
} from "../src/viewer/keys"

const base: KeyState = {
  quitConfirm: false, themePicker: false, pathPrompt: false, switcher: false,
  links: false, findBar: false, settings: false, focus: "doc",
}

const key = (name: string, extra: Partial<Parameters<typeof resolveKeyRoute>[0]> = {}) => ({
  name, ctrl: false, shift: false, ...extra,
})

describe("viewer key routing precedence", () => {
  test("ignores Ctrl+Shift+C and exits on Ctrl+C everywhere", () => {
    expect(resolveKeyRoute(key("c", { ctrl: true, shift: true }), base)).toEqual({ kind: "ignore" })
    expect(resolveKeyRoute(key("c", { ctrl: true }), { ...base, quitConfirm: true, themePicker: true, findBar: true })).toEqual({ kind: "exit" })
  })

  test("captures overlays in fixed order and routes sidebar/document", () => {
    expect(resolveKeyRoute(key("x"), { ...base, quitConfirm: true, themePicker: true })).toEqual({ kind: "quitConfirm" })
    expect(resolveKeyRoute(key("x"), { ...base, themePicker: true, pathPrompt: true })).toEqual({ kind: "theme" })
    expect(resolveKeyRoute(key("x"), { ...base, pathPrompt: true, switcher: true })).toEqual({ kind: "path" })
    expect(resolveKeyRoute(key("x"), { ...base, switcher: true, links: true })).toEqual({ kind: "switcher" })
    expect(resolveKeyRoute(key("x"), { ...base, links: true, findBar: true })).toEqual({ kind: "links" })
    expect(resolveKeyRoute(key("x"), { ...base, findBar: true, settings: true })).toEqual({ kind: "find" })
    expect(resolveKeyRoute(key("x"), { ...base, settings: true, focus: "sidebar" })).toEqual({ kind: "settings" })
    expect(resolveKeyRoute(key("x"), { ...base, focus: "sidebar" })).toEqual({ kind: "sidebar" })
    expect(resolveKeyRoute(key("x"), base)).toEqual({ kind: "doc" })
  })

  test("recognizes Ctrl+P and shifted letter keys", () => {
    expect(isCtrlP(key("p", { ctrl: true }))).toBe(true)
    expect(isCtrlP(key("p", { ctrl: true, shift: true }))).toBe(false)
    expect(isUpperKey(key("H"), "h")).toBe(true)
    expect(isUpperKey(key("h", { shift: true }), "h")).toBe(true)
    expect(isUpperKey(key("h"), "h")).toBe(false)
  })
})

describe("viewer text input", () => {
  test("accepts printable Unicode and backspace, rejects controls and navigation", () => {
    expect(textInput({ name: "c", ctrl: false, sequence: "c" })).toEqual({ kind: "insert", text: "c" })
    expect(textInput({ name: "é", ctrl: false, sequence: "é" })).toEqual({ kind: "insert", text: "é" })
    expect(textInput({ name: "/", ctrl: false, sequence: "/" })).toEqual({ kind: "insert", text: "/" })
    expect(textInput({ name: "backspace", ctrl: false, sequence: "\x7f" })).toEqual({ kind: "backspace" })
    expect(textInput({ name: "c", ctrl: true, sequence: "\x03" })).toBeNull()
    expect(textInput({ name: "escape", ctrl: false, sequence: "\x1b" })).toBeNull()
    expect(textInput({ name: "up", ctrl: false, sequence: "\x1b[A" })).toBeNull()
    expect(textInput({ name: "return", ctrl: false, sequence: "\r" })).toBeNull()
  })

  test("edits strings and removes one Unicode code point", () => {
    expect(applyTextInput("ab", { kind: "insert", text: "c" })).toBe("abc")
    expect(applyTextInput("a😀", { kind: "backspace" })).toBe("a")
    expect(removeLastCodePoint("é")).toBe("")
  })
})
