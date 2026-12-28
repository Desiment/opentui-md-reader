import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { listViewerThemes } from "../src/viewer/themes"

describe("viewer theme listing", () => {
  test("offers only the bundled light theme when no user themes are installed", () => {
    const home = mkdtempSync(path.join(tmpdir(), "otmd-reader-themes-"))
    expect(listViewerThemes({ XDG_CONFIG_HOME: home, HOME: home })).toEqual(["light"])
  })

  test("lists valid user themes sorted after light and ignores invalid files", () => {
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
      "light", "alpha", "middle", "zeta",
    ])
  })

  test("ignores a relative XDG_CONFIG_HOME and falls back to $HOME/.config", () => {
    const home = mkdtempSync(path.join(tmpdir(), "otmd-reader-themes-"))
    const directory = path.join(home, ".config", "otmd", "themes")
    mkdirSync(directory, { recursive: true })
    writeFileSync(path.join(directory, "home-theme.json"), `{ "mode": "dark", "accent": "#123456" }`)
    expect(listViewerThemes({ XDG_CONFIG_HOME: "relative/path", HOME: home })).toEqual(["light", "home-theme"])
  })
})
