import { existsSync, readdirSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { bundledThemeNames, loadTheme, themeFileNames, type ThemeEnvironment } from "opentui-markdown-render"

function userThemeDirectory(environment: ThemeEnvironment): string {
  const configured = environment.XDG_CONFIG_HOME
  const configHome = configured && path.isAbsolute(configured)
    ? configured
    : path.join(environment.HOME || os.homedir(), ".config")
  return path.join(configHome, "otmd", "themes")
}

// Offer the renderer's bundled themes plus valid themes installed in the
// user's XDG theme directory. Broken or invalid files are not selectable.
export function listViewerThemes(
  environment: ThemeEnvironment = { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, HOME: process.env.HOME },
): string[] {
  const names = new Set<string>(bundledThemeNames)
  const directory = userThemeDirectory(environment)
  if (existsSync(directory)) {
    for (const file of readdirSync(directory)) {
      const suffix = themeFileNames.find((extension) => file.endsWith(extension))
      if (!suffix) continue
      const name = file.slice(0, -suffix.length)
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) continue
      try {
        if (statSync(path.join(directory, file)).isFile() && loadTheme(name, environment)) names.add(name)
      } catch {
        // A broken theme is not selectable.
      }
    }
  }
  return ["light", ...[...names].filter((name) => name !== "light").sort()]
}
