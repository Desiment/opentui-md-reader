import { describe, expect, test } from "bun:test"
import { expandAncestors, ensureFileInTree, flattenVisibleTree, treeFilePaths, treeDirectoryPaths } from "../src/files/tree"
import type { DiscoveryNode } from "../src/files/discovery"

const tree: DiscoveryNode = {
  name: "", path: "", kind: "dir", children: [
    {
      name: "beta", path: "beta", kind: "dir", children: [
        { name: "b.md", path: "beta/b.md", kind: "file", children: [] },
      ],
    },
    { name: "a.md", path: "a.md", kind: "file", children: [] },
  ],
}

describe("file tree helpers", () => {
  test("flattens root children and only expanded descendants", () => {
    expect(flattenVisibleTree(tree, new Set()).map((row) => row.path)).toEqual(["beta", "a.md"])
    expect(flattenVisibleTree(tree, new Set(["beta"])).map((row) => row.path)).toEqual(["beta", "beta/b.md", "a.md"])
  })

  test("expands ancestors and adds explicit hidden or non-Markdown files", () => {
    expect([...expandAncestors("a/b/c/note.md")].sort()).toEqual(["a", "a/b", "a/b/c"])
    expect([...expandAncestors("note.md")]).toEqual([])
    const withExplicit = ensureFileInTree(tree, ".hidden/secret.txt")
    expect(treeFilePaths(withExplicit)).toContain(".hidden/secret.txt")
    expect(withExplicit.children[0]?.name).toBe(".hidden")
    expect(treeFilePaths(ensureFileInTree(withExplicit, "a.md")).filter((file) => file === "a.md")).toHaveLength(1)
    expect(treeDirectoryPaths(withExplicit)).toEqual([".hidden", "beta"])
  })
})
