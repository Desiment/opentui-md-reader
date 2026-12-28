import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { defaultTheme } from "opentui-markdown-render"
import {
  builtInThemeNames,
  effectiveThemeName,
  listThemePreferences,
  listViewerThemes,
  normalizeThemePreference,
  resolvePreferenceTheme,
  resolveViewerTheme,
  statusThemeMode,
} from "../src/viewer/themes"

describe("viewer theme registry", () => {
  test("offers built-in light/dark/solarized presets when no user themes exist", () => {
    const home = mkdtempSync(path.join(tmpdir(), "otmd-reader-themes-"))
    expect(listViewerThemes({ XDG_CONFIG_HOME: home, HOME: home })).toEqual([
      "light", "dark", "solarized-light", "solarized-dark",
    ])
    expect(listThemePreferences({ XDG_CONFIG_HOME: home, HOME: home })).toEqual([
      "auto", "light", "dark", "solarized-light", "solarized-dark",
    ])
    expect(builtInThemeNames).toEqual(["light", "dark", "solarized-light", "solarized-dark"])
  })

  test("lists valid extra user themes sorted after built-ins and ignores invalid files", () => {
    const home = mkdtempSync(path.join(tmpdir(), "otmd-reader-themes-"))
    const directory = path.join(home, "otmd", "themes")
    mkdirSync(directory, { recursive: true })
    writeFileSync(path.join(directory, "zeta.jsonc"), `{ "mode": "dark", "accent": "#123456" }`)
    writeFileSync(path.join(directory, "alpha.json"), `{ "mode": "light", "accent": "#654321" }`)
    writeFileSync(path.join(directory, "middle.jsonc"), `{ "mode": "dark", "accent": "#abcdef" }`)
    writeFileSync(path.join(directory, "broken.json"), "{")
    writeFileSync(path.join(directory, "invalid.jsonc"), "not json")
    writeFileSync(path.join(directory, "notes.txt"), "not a theme")
    writeFileSync(path.join(directory, "-bad.json"), `{ "mode": "dark" }`)
    expect(listViewerThemes({ XDG_CONFIG_HOME: home, HOME: home })).toEqual([
      "light", "dark", "solarized-light", "solarized-dark", "alpha", "middle", "zeta",
    ])
  })

  test("user file named like a built-in merges over that preset and invalid override is ignored", () => {
    const home = mkdtempSync(path.join(tmpdir(), "otmd-reader-themes-"))
    const directory = path.join(home, "otmd", "themes")
    mkdirSync(directory, { recursive: true })
    writeFileSync(path.join(directory, "solarized-dark.json"), `{ "accent": "#ff0000" }`)
    writeFileSync(path.join(directory, "dark.json"), "{ invalid")
    const env = { XDG_CONFIG_HOME: home, HOME: home }
    const merged = resolveViewerTheme("solarized-dark", env)
    expect(merged.accent.toInts()).toEqual([255, 0, 0, 255])
    // The base preset survives the merge.
    expect(merged.background.base.toInts()).toEqual(defaultTheme("solarized-dark").background.base.toInts())
    expect(merged.markdown.heading.toInts()).toEqual(defaultTheme("solarized-dark").markdown.heading.toInts())
    // Invalid same-name file leaves the built-in intact.
    expect(resolveViewerTheme("dark", env).background.base.toInts()).toEqual(defaultTheme("dark").background.base.toInts())
    expect(listViewerThemes(env)).toContain("dark")
  })

  test("ignores a relative XDG_CONFIG_HOME and falls back to $HOME/.config", () => {
    const home = mkdtempSync(path.join(tmpdir(), "otmd-reader-themes-"))
    const directory = path.join(home, ".config", "otmd", "themes")
    mkdirSync(directory, { recursive: true })
    writeFileSync(path.join(directory, "home-theme.json"), `{ "mode": "dark", "accent": "#123456" }`)
    expect(listViewerThemes({ XDG_CONFIG_HOME: "relative/path", HOME: home })).toEqual([
      "light", "dark", "solarized-light", "solarized-dark", "home-theme",
    ])
    expect(resolveViewerTheme("home-theme", { XDG_CONFIG_HOME: "relative/path", HOME: home }).accent.toInts())
      .toEqual([0x12, 0x34, 0x56, 255])
  })

  test("auto resolves from renderer theme mode with light fallback, and status text shows it", () => {
    const env = { XDG_CONFIG_HOME: mkdtempSync(path.join(tmpdir(), "otmd-theme-env-")) }
    expect(effectiveThemeName("auto", "light")).toBe("light")
    expect(effectiveThemeName("auto", "dark")).toBe("dark")
    expect(effectiveThemeName("auto", null)).toBe("light")
    expect(effectiveThemeName("auto", "unknown")).toBe("light")
    expect(resolvePreferenceTheme("auto", "dark", env).theme.background.base.toInts())
      .toEqual(defaultTheme("dark").background.base.toInts())
    expect(resolvePreferenceTheme("auto", null, env).theme.background.base.toInts())
      .toEqual(defaultTheme("light").background.base.toInts())
    expect(statusThemeMode("auto", "dark")).toBe("theme:dark (auto)")
    expect(statusThemeMode("solarized-light", "dark")).toBe("theme:solarized-light")
  })

  test("normalizes configured preferences with unknown names falling back to light", () => {
    const preferences = ["auto", "light", "dark", "custom"]
    expect(normalizeThemePreference("auto", preferences)).toBe("auto")
    expect(normalizeThemePreference("custom", preferences)).toBe("custom")
    expect(normalizeThemePreference("unknown", preferences)).toBe("light")
    expect(normalizeThemePreference(undefined, preferences)).toBe("light")
  })
})
