import path from "node:path"

export type PathInputOptions = {
  // Base for relative paths: the current folder root, or the cwd without one.
  readonly base: string
  // Home directory used for `~` and `~/` expansion.
  readonly home: string
}

// Expands `~` and resolves the prompt input against the base directory.
export function resolvePathInput(raw: string, options: PathInputOptions): string {
  const { base, home } = options
  let expanded = raw
  if (expanded === "~") expanded = home
  else if (expanded.startsWith("~/")) expanded = path.join(home, expanded.slice(2))
  return path.isAbsolute(expanded) ? path.resolve(expanded) : path.resolve(base, expanded)
}
