import { Show } from "solid-js"
import type { Theme } from "opentui-markdown-render"

export type PathPromptProps = {
  readonly theme: Theme
  readonly cols: number
  readonly rows: number
  readonly value: string
  readonly error: string | undefined
}

export function PathPrompt(props: PathPromptProps) {
  const width = () => Math.min(Math.max(24, props.cols - 4), 70)
  const left = () => Math.max(0, Math.floor((props.cols - width()) / 2))
  return (
    <box
      position="absolute"
      left={left()}
      top={1}
      width={width()}
      height={props.error ? 5 : 4}
      zIndex={70}
      border
      borderColor={props.theme.accent}
      backgroundColor={props.theme.background.base}
      flexDirection="column"
      paddingLeft={1}
      paddingRight={1}
    >
      <text fg={props.theme.accent}>Open folder (Enter: switch  Esc: cancel)</text>
      <text fg={props.theme.text.base}>{`${props.value}▌`}</text>
      <Show when={props.error}>
        <text fg={props.theme.text.feedback.error}>{props.error}</text>
      </Show>
    </box>
  )
}
