import { For, Show } from "solid-js"
import type { Theme } from "opentui-markdown-render"
import type { VisibleTreeRow } from "../../files/tree"
import type { OutlineHeading } from "../model"

export type SidePanelProps = {
  readonly theme: Theme
  readonly width: number | "100%"
  readonly tab: "files" | "outline"
  readonly rows: readonly VisibleTreeRow[]
  readonly treeSelected: string | undefined
  readonly openFile: string | undefined
  readonly outline: readonly OutlineHeading[]
  readonly outlineSelected: number
  readonly currentHeading: number | null
  readonly truncated: boolean
  readonly stdin: boolean
  readonly onTab: (tab: "files" | "outline") => void
  readonly onRowClick: (row: VisibleTreeRow) => void
  readonly onOutlineClick: (index: number) => void
}

export function SidePanel(props: SidePanelProps) {
  return (
    <box
      width={props.width}
      height="100%"
      flexDirection="column"
      flexShrink={0}
      border={["right"]}
      borderColor={props.theme.border.base}
      backgroundColor={props.theme.background.base}
    >
      <box flexDirection="column" flexShrink={0}>
        <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
          <text
            fg={props.tab === "files" ? props.theme.accent : props.theme.text.muted}
            onMouseDown={() => props.onTab("files")}
          >
            {props.tab === "files" ? "● Files" : "Files"}
          </text>
          <text fg={props.theme.text.muted}> │ </text>
          <text
            fg={props.tab === "outline" ? props.theme.accent : props.theme.text.muted}
            onMouseDown={() => props.onTab("outline")}
          >
            {props.tab === "outline" ? "● Outline" : "Outline"}
          </text>
        </box>
        <Show when={props.truncated}>
          <box height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
            <text fg={props.theme.text.feedback.warning}>truncated</text>
          </box>
        </Show>
      </box>
      <Show when={props.tab === "files"}>
        <Show
          when={!props.stdin}
          fallback={<box paddingLeft={1} paddingTop={1}><text fg={props.theme.text.muted}>No folder open (stdin)</text></box>}
        >
          <Show
            when={props.rows.length > 0}
            fallback={<box paddingLeft={1} paddingTop={1}><text fg={props.theme.text.muted}>No Markdown files</text></box>}
          >
            <box flexDirection="column" flexGrow={1} paddingTop={1}>
              <For each={props.rows}>
                {(row) => {
                  const selected = () => props.treeSelected === row.path
                  const open = () => props.openFile === row.path
                  return (
                    <text
                      fg={selected() || open() ? props.theme.accent : props.theme.text.base}
                      onMouseDown={() => props.onRowClick(row)}
                    >
                      {`${selected() ? "❯ " : "  "}${"  ".repeat(row.depth)}${row.kind === "dir" ? (row.expanded ? "▾ " : "▸ ") : "  "}${row.name}`}
                    </text>
                  )
                }}
              </For>
            </box>
          </Show>
        </Show>
      </Show>
      <Show when={props.tab === "outline"}>
        <Show
          when={props.outline.length > 0}
          fallback={<box paddingLeft={1} paddingTop={1}><text fg={props.theme.text.muted}>No headings</text></box>}
        >
          <box flexDirection="column" flexGrow={1} paddingTop={1}>
            <For each={props.outline}>
              {(heading, index) => {
                const selected = () => props.outlineSelected === index()
                const current = () => props.currentHeading === index()
                return (
                  <text
                    fg={selected() ? props.theme.accent : current() ? props.theme.markdown.heading : props.theme.text.base}
                    onMouseDown={() => props.onOutlineClick(index())}
                  >
                    {`${selected() ? "❯ " : "  "}${"  ".repeat(heading.level - 1)}${heading.text}`}
                  </text>
                )
              }}
            </For>
            <Show when={props.outlineSelected < 0 && props.currentHeading === null}>
              <box height={0} />
            </Show>
          </box>
        </Show>
      </Show>
    </box>
  )
}
