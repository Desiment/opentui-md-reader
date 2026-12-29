import { existsSync, readdirSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  defaultTheme,
  loadTheme,
  resolveTheme,
  themeFileNames,
  type Theme,
  type ThemeEnvironment,
  type ThemeOverride,
  type ThemePreset,
} from "opentui-markdown-render"

export const builtInThemeNames = ["light", "dark", "solarized-light", "solarized-dark"] as const
export type BuiltInThemeName = (typeof builtInThemeNames)[number]

export const AUTO_THEME = "auto"

export function userThemeDirectory(environment: ThemeEnvironment): string {
  const configured = environment.XDG_CONFIG_HOME
  const configHome = configured && path.isAbsolute(configured)
    ? configured
    : path.join(environment.HOME || os.homedir(), ".config")
  return path.join(configHome, "otmd", "themes")
}

type UserThemeFile = {
  readonly name: string
  readonly file: string
}

function userThemeFiles(environment: ThemeEnvironment): UserThemeFile[] {
  const directory = userThemeDirectory(environment)
  if (!existsSync(directory)) return []
  const found: UserThemeFile[] = []
  let entries: string[]
  try {
    entries = readdirSync(directory)
  } catch {
    return []
  }
  for (const file of entries) {
    const suffix = themeFileNames.find((extension) => file.endsWith(extension))
    if (!suffix) continue
    const name = file.slice(0, -suffix.length)
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) continue
    try {
      if (statSync(path.join(directory, file)).isFile()) found.push({ name, file })
    } catch {
      // Ignore files that disappear or cannot be inspected.
    }
  }
  return found
}

function loadUserTheme(name: string, environment: ThemeEnvironment): ThemeOverride | undefined {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) return undefined
  try {
    // loadTheme checks the XDG theme directory first, then renderer bundled
    // assets. We only call it after confirming a user file exists.
    return loadTheme(name, environment)
  } catch {
    return undefined
  }
}

function resolveBuiltIn(name: BuiltInThemeName, environment: ThemeEnvironment): Theme {
  const hasUserFile = userThemeFiles(environment).some((entry) => entry.name === name)
  const override = hasUserFile ? loadUserTheme(name, environment) : undefined
  if (!override) return defaultTheme(name)
  return resolveTheme({ mode: override.mode ?? name, override })
}

function resolveExtra(name: string, environment: ThemeEnvironment): Theme | undefined {
  const override = loadUserTheme(name, environment)
  if (!override) return undefined
  return resolveTheme({ mode: override.mode ?? "light", override })
}

// Manual themes: the four built-in presets (optionally overridden by valid
// user theme files of the same name) followed by sorted extra user themes.
export function listViewerThemes(
  environment: ThemeEnvironment = { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, HOME: process.env.HOME },
): string[] {
  const extra = new Set<string>()
  for (const { name } of userThemeFiles(environment)) {
    if ((builtInThemeNames as readonly string[]).includes(name)) continue
    if (resolveExtra(name, environment)) extra.add(name)
  }
  return [...builtInThemeNames, ...[...extra].sort()]
}

export function listThemePreferences(
  environment: ThemeEnvironment = { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, HOME: process.env.HOME },
): string[] {
  return [AUTO_THEME, ...listViewerThemes(environment)]
}

export function resolveViewerTheme(
  name: string,
  environment: ThemeEnvironment = { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, HOME: process.env.HOME },
): Theme {
  if ((builtInThemeNames as readonly string[]).includes(name)) {
    return resolveBuiltIn(name as BuiltInThemeName, environment)
  }
  const extra = resolveExtra(name, environment)
  return extra ?? defaultTheme("light")
}

export function effectiveThemeName(preference: string, rendererThemeMode: string | null | undefined): string {
  if (preference === AUTO_THEME) return rendererThemeMode === "dark" ? "dark" : "light"
  if ((builtInThemeNames as readonly string[]).includes(preference)) return preference
  // Extra user themes are honored when present; the resolver falls back to
  // light for unknown names.
  return preference
}

export function resolvePreferenceTheme(
  preference: string,
  rendererThemeMode: string | null | undefined,
  environment: ThemeEnvironment = { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, HOME: process.env.HOME },
): { readonly effectiveName: string; readonly theme: Theme } {
  const effectiveName = effectiveThemeName(preference, rendererThemeMode)
  const theme = resolveViewerTheme(effectiveName, environment)
  return { effectiveName, theme }
}

export function normalizeThemePreference(name: string | undefined, preferences: readonly string[]): string {
  if (name && preferences.includes(name)) return name
  if (name && (builtInThemeNames as readonly string[]).includes(name)) return name
  return "light"
}

export function statusThemeMode(preference: string, rendererThemeMode: string | null | undefined): string {
  const effective = effectiveThemeName(preference, rendererThemeMode)
  return preference === AUTO_THEME ? `theme:${effective} (auto)` : `theme:${effective}`
}

export function defaultThemeEnvironment(): ThemeEnvironment {
  return { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, HOME: process.env.HOME }
}

export type { Theme, ThemePreset }
