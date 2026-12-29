import { For, Show } from "solid-js"
import type { Theme } from "opentui-markdown-render"
import type { InlineLink } from "../model"

export type LinkPickerProps = {
  readonly theme: Theme
  readonly cols: number
  readonly rows: number
  readonly links: readonly InlineLink[]
  readonly selected: number
  readonly onSelect: (index: number) => void
  readonly onOpen: (index: number) => void
}

export function LinkPicker(props: LinkPickerProps) {
  const width = () => Math.min(Math.max(24, props.cols - 4), 76)
  const height = () => Math.min(Math.max(6, props.rows - 3), 20)
  const left = () => Math.max(0, Math.floor((props.cols - width()) / 2))
  const top = () => Math.max(0, Math.floor((Math.max(1, props.rows - 1) - height()) / 2))
  return (
    <box
      position="absolute"
      left={left()}
      top={top()}
      width={width()}
      height={height()}
      zIndex={62}
      border
      borderColor={props.theme.accent}
      backgroundColor={props.theme.background.base}
      flexDirection="column"
      paddingLeft={1}
      paddingRight={1}
    >
      <text fg={props.theme.accent}>Links — Enter: open  Esc: close</text>
      <Show when={props.links.length > 0} fallback={<text fg={props.theme.text.muted}>No links in this note</text>}>
        <For each={props.links}>
          {(link, index) => {
            const selected = () => index() === props.selected
            const quick = () => index() < 9 ? `${index() + 1} ` : "  "
            return (
              <text
                fg={selected() ? props.theme.accent : props.theme.text.base}
                onMouseDown={() => {
                  props.onSelect(index())
                  props.onOpen(index())
                }}
              >
                {`${selected() ? "❯ " : "  "}${quick()}${link.label || link.href} → ${link.href}`}
              </text>
            )
          }}
        </For>
      </Show>
    </box>
  )
}
