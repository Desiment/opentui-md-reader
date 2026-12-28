import { For, Show } from "solid-js"
import type { Theme } from "opentui-markdown-render"

export type ThemePickerProps = {
  readonly theme: Theme
  readonly previewTheme: Theme
  readonly previewName: string
  readonly items: readonly string[]
  readonly selected: number
  readonly cols: number
  readonly rows: number
}

export function ThemePicker(props: ThemePickerProps) {
  const width = () => Math.min(Math.max(20, props.cols - 4), 60)
  const height = () => Math.min(Math.max(6, props.rows - 2), 18)
  const left = () => Math.max(0, Math.floor((props.cols - width()) / 2))
  const top = () => Math.max(0, Math.floor((Math.max(1, props.rows - 1) - height()) / 2))
  const visibleCount = () => Math.max(1, height() - 5)
  const windowStart = () => {
    const center = Math.max(0, props.selected - Math.floor(visibleCount() / 2))
    const maxStart = Math.max(0, props.items.length - visibleCount())
    return Math.min(center, maxStart)
  }
  const visibleItems = () => {
    const start = windowStart()
    return props.items.slice(start, start + visibleCount())
  }
  const listWidth = () => Math.max(10, Math.min(22, width() - 4))
  return (
    <box
      position="absolute"
      left={left()}
      top={top()}
      width={width()}
      height={height()}
      zIndex={65}
      border
      borderColor={props.theme.accent}
      backgroundColor={props.previewTheme.background.base}
      flexDirection="column"
      paddingLeft={1}
      paddingRight={1}
    >
      <text fg={props.theme.accent}>Themes — Enter: apply  Esc: cancel</text>
      <box flexDirection="row" flexGrow={1}>
        <box flexDirection="column" width={listWidth()}>
          <For each={visibleItems()}>
            {(name) => {
              const index = () => props.items.indexOf(name)
              const selected = () => index() === props.selected
              return (
                <text fg={selected() ? props.theme.accent : props.previewTheme.text.base}>
                  {`${selected() ? "❯ " : "  "}${name === "auto" ? "Auto" : name}`}
                </text>
              )
            }}
          </For>
        </box>
        <box flexDirection="column" flexGrow={1} border={["left"]} borderColor={props.previewTheme.border.base} paddingLeft={1}>
          <text fg={props.previewTheme.text.muted}>{`Preview: ${props.previewName}`}</text>
          <text fg={props.previewTheme.markdown.heading}>Heading</text>
          <text fg={props.previewTheme.markdown.text}>Body text</text>
          <text fg={props.previewTheme.markdown.link}>Link</text>
          <text fg={props.previewTheme.markdown.code}>Code</text>
          <Show when={height() > 8}>
            <text fg={props.previewTheme.markdown.blockQuote}>Quote</text>
            <text fg={props.previewTheme.markdown.listItem}>List item</text>
          </Show>
        </box>
      </box>
      <text fg={props.theme.text.muted}>{`${props.selected + 1}/${props.items.length}  Up/Down: preview`}</text>
    </box>
  )
}
