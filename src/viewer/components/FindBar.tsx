import type { Theme } from "opentui-markdown-render"

export type FindBarProps = {
  readonly theme: Theme
  readonly query: string
  readonly label: string
}

export function FindBar(props: FindBarProps) {
  return (
    <box height={1} flexShrink={0} flexDirection="row" paddingLeft={1} paddingRight={1} backgroundColor={props.theme.background.base}>
      <text fg={props.theme.accent}>Find: </text>
      <text fg={props.theme.text.base}>{props.query || " "}</text>
      <text fg={props.theme.text.muted}>{`  ${props.label}  (Enter: accept  Esc: clear)`}</text>
    </box>
  )
}
