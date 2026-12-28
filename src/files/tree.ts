import { isMarkdownName, type DiscoveryNode } from "./discovery"

export type VisibleTreeRow = {
  readonly kind: "dir" | "file"
  readonly name: string
  readonly path: string
  readonly depth: number
  readonly expanded: boolean
}

function compareNames(a: string, b: string): number {
  const al = a.toLowerCase()
  const bl = b.toLowerCase()
  if (al < bl) return -1
  if (al > bl) return 1
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

function sortChildren(children: readonly DiscoveryNode[]): DiscoveryNode[] {
  return [...children].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1
    return compareNames(a.name, b.name)
  })
}

// Add an explicitly opened file to the discovery tree even when the filters
// would normally omit it (hidden name, non-Markdown extension, symlink).
export function ensureFileInTree(root: DiscoveryNode, relativePath: string): DiscoveryNode {
  if (!relativePath) return root
  const segments = relativePath.split("/").filter(Boolean)
  if (segments.length === 0) return root

  const add = (node: DiscoveryNode, index: number): DiscoveryNode => {
    const name = segments[index]!
    const targetPath = segments.slice(0, index + 1).join("/")
    const isLeaf = index === segments.length - 1
    if (!isLeaf) {
      const existing = node.children.find((child) => child.kind === "dir" && child.name === name)
      const next = existing ?? { name, path: targetPath, kind: "dir" as const, children: [] }
      const updatedChild = add(next, index + 1)
      const others = node.children.filter((child) => !(child.kind === "dir" && child.name === name))
      return { ...node, children: sortChildren([...others, updatedChild]) }
    }
    if (node.children.some((child) => child.kind === "file" && child.path === targetPath)) return node
    const fileNode: DiscoveryNode = { name, path: targetPath, kind: "file", children: [] }
    return { ...node, children: sortChildren([...node.children, fileNode]) }
  }
  return add(root, 0)
}

export function removeTreePath(root: DiscoveryNode, relativePath: string): DiscoveryNode {
  if (!relativePath) return root
  const remove = (node: DiscoveryNode): DiscoveryNode => {
    const children: DiscoveryNode[] = []
    for (const child of node.children) {
      if (child.path === relativePath) continue
      if (relativePath.startsWith(`${child.path}/`)) {
        const updated = remove(child)
        if (updated.children.length > 0 || updated.kind === "file") children.push(updated)
      } else {
        children.push(child)
      }
    }
    return { ...node, children }
  }
  return remove(root)
}

export function expandAncestors(relativeFilePath: string): Set<string> {
  const segments = relativeFilePath.split("/").filter(Boolean)
  const expanded = new Set<string>()
  for (let index = 0; index < segments.length - 1; index++) {
    expanded.add(segments.slice(0, index + 1).join("/"))
  }
  return expanded
}

export function flattenVisibleTree(
  root: DiscoveryNode,
  expanded: ReadonlySet<string>,
): VisibleTreeRow[] {
  const rows: VisibleTreeRow[] = []
  const visit = (node: DiscoveryNode, depth: number) => {
    for (const child of node.children) {
      if (child.kind === "dir") {
        const isExpanded = expanded.has(child.path)
        rows.push({ kind: "dir", name: child.name, path: child.path, depth, expanded: isExpanded })
        if (isExpanded) visit(child, depth + 1)
      } else {
        rows.push({ kind: "file", name: child.name, path: child.path, depth, expanded: false })
      }
    }
  }
  visit(root, 0)
  return rows
}

export function treeFilePaths(root: DiscoveryNode): string[] {
  const files: string[] = []
  const visit = (node: DiscoveryNode) => {
    for (const child of node.children) {
      if (child.kind === "file") files.push(child.path)
      else visit(child)
    }
  }
  visit(root)
  return files
}

export function treeDirectoryPaths(root: DiscoveryNode): string[] {
  const directories: string[] = []
  const visit = (node: DiscoveryNode) => {
    for (const child of node.children) {
      if (child.kind === "dir") {
        directories.push(child.path)
        visit(child)
      }
    }
  }
  visit(root)
  return directories
}

export function isTreeFile(node: DiscoveryNode, relativePath: string): boolean {
  let current: DiscoveryNode | undefined = node
  for (const segment of relativePath.split("/")) {
    current = current?.children.find((child) => child.name === segment)
    if (!current) return false
  }
  return current.kind === "file"
}

export { isMarkdownName }
