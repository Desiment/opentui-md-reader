# OpenTUI Markdown Reader

`opentui-markdown-reader` is the standalone terminal Markdown viewer and `otmd`
CLI built on [`opentui-markdown-render`](https://github.com/Desiment/opentui-markdown-render). The renderer
package owns Markdown parsing, layout, themes, and terminal rendering; this
package owns the viewer shell, runtime settings panel, clipboard selection
copying, and command-line entrypoint.

## Install

Bun is required at runtime because both `otmd` and the binary bootstrap execute
TypeScript and use Bun's native addon loader. Install globally with npm or Bun:

```sh
npm install -g opentui-markdown-reader
# or: bun add -g opentui-markdown-reader
```

## Usage

```sh
otmd README.md
cat README.md | otmd -
otmd --config ./otmd.jsonc README.md
otmd --no-config README.md
otmd --help
```

`otmd` renders a Markdown file in an interactive terminal view. Use `-` to read
Markdown from stdin. `--config PATH` / `-c PATH` loads a specific JSON or JSONC
configuration file, and `--no-config` disables automatic discovery.

### Viewer controls

| Key | Action |
| --- | --- |
| `c` | Open or close the runtime configuration panel |
| `q` | Ask to quit; confirm with `Enter`/`y`, cancel with `n`/`Esc` |
| `Ctrl+C` | Quit immediately |

In the configuration panel, Up/Down (or `k`/`j`) selects a setting and
Left/Right (or `h`/`l`, `Enter`) changes it. Runtime changes take effect
immediately and are not saved to the configuration file.

Selecting text with the mouse copies it on release when the host clipboard or
the terminal's OSC 52 clipboard is available. The status line reports the
result (`Copied selection`, `Copy sent via terminal`, or `Clipboard unavailable`).
`Ctrl+Shift+C` belongs to the terminal, not this viewer.

## Configuration

Configuration discovery checks the nearest `opentui-markdown-render.jsonc` and
then `opentui-markdown-render.json` while walking up from the current working
directory. If no project file is found, it checks
`$XDG_CONFIG_HOME/otmd/config.jsonc` and `$XDG_CONFIG_HOME/otmd/config.json`
(falling back to `$HOME/.config` when `XDG_CONFIG_HOME` is unset or relative).
The file names use the renderer package name.

The viewer ships the bundled `light` theme and offers valid user themes placed
in `$XDG_CONFIG_HOME/otmd/themes` (or `~/.config/otmd/themes`). Invalid or
broken theme files are ignored. The status line defaults to a top border unless
`statusline.border` selects `none` or `bottom`.

See the renderer package documentation for the configuration and theme schema:
[`opentui-markdown-render` configuration](https://github.com/Desiment/opentui-markdown-render/blob/main/docs/CONFIGURATION.md)
and [API reference](https://github.com/Desiment/opentui-markdown-render/blob/main/docs/api.md).

## Development

```sh
bun install
bun run verify
```

`verify` rebuilds the committed `bin/otmd-main.js` bundle, runs TypeScript type
checking, and runs the Bun test suite. The compiled bundle in `bin/` is
committed so the `otmd` binary works directly from the package.
