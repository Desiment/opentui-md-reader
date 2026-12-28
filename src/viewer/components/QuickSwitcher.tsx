import { For, Show } from "solid-js"
import type { Theme } from "opentui-markdown-render"
import type { SwitcherResult } from "../switcher"

export type QuickSwitcherProps = {
  readonly theme: Theme
  readonly cols: number
  readonly rows: number
  readonly query: string
  readonly results: readonly SwitcherResult[]
  readonly selected: number
  readonly preview: string | undefined
  readonly notice: string | undefined
  readonly onSelect: (index: number) => void
  readonly onOpen: (index: number) => void
}

export function QuickSwitcher(props: QuickSwitcherProps) {
  const width = () => Math.max(20, props.cols)
  const height = () => Math.max(5, props.rows)
  const listHeight = () => Math.max(1, height() - 5)
  return (
    <box
      position="absolute"
      left={0}
      top={0}
      width={width()}
      height={height()}
      zIndex={60}
      border
      borderColor={props.theme.accent}
      backgroundColor={props.theme.background.base}
      flexDirection="column"
      paddingLeft={1}
      paddingRight={1}
    >
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={props.theme.accent}>Quick switcher </text>
        <text fg={props.theme.text.base}>{`> ${props.query}`}</text>
      </box>
      <Show when={props.notice}>
        <text fg={props.theme.text.feedback.warning}>{props.notice}</text>
      </Show>
      <box flexDirection="row" flexGrow={1} height={listHeight()}>
        <box flexDirection="column" width={props.cols >= 80 ? Math.floor((width() - 4) * 0.55) : "100%"}>
          <Show
            when={props.results.length > 0}
            fallback={<text fg={props.theme.text.muted}>No matches</text>}
          >
            <For each={props.results}>
              {(result, index) => {
                const isSelected = () => index() === props.selected
                return (
                  <text
                    fg={isSelected() ? props.theme.accent : props.theme.text.base}
                    onMouseDown={() => {
                      props.onSelect(index())
                      props.onOpen(index())
                    }}
                  >
                    {`${isSelected() ? "❯ " : "  "}${result.kind}: ${result.label}  ${result.relativePath}${result.line ? `:${result.line}` : ""}`}
                  </text>
                )
              }}
            </For>
          </Show>
        </box>
        <Show when={props.cols >= 80}>
          <box
            flexDirection="column"
            flexGrow={1}
            border={["left"]}
            borderColor={props.theme.border.base}
            paddingLeft={1}
            overflow="hidden"
          >
            <text fg={props.theme.text.muted}>Preview</text>
            <For each={(props.preview ?? "Loading preview…").split("\n").slice(0, Math.max(1, listHeight() - 1))}>
              {(line) => <text fg={line.startsWith(">") ? props.theme.accent : props.theme.text.base}>{line}</text>}
            </For>
          </box>
        </Show>
      </box>
      <text fg={props.theme.text.muted}>Enter: open  Up/Down: select  Esc: close</text>
    </box>
  )
}
