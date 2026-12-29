# OpenTUI Markdown Reader

`opentui-markdown-reader` is the standalone terminal Markdown reader and `otmd`
CLI built on [`opentui-markdown-render`](https://github.com/Desiment/opentui-markdown-render). The renderer
package owns Markdown parsing, layout, themes, find scanning, and terminal
rendering; this package owns the folder browser, viewport shell, overlays,
runtime settings, clipboard copying, live reload, and command-line entrypoint.

## Install

Bun is required at runtime because both `otmd` and the binary bootstrap execute
TypeScript and use Bun's native addon loader. Install globally with npm or Bun:

```sh
npm install -g opentui-markdown-reader
# or: bun add -g opentui-markdown-reader
```

**Dependency note:** find highlighting and `findDocumentText` require
`opentui-markdown-render` 0.4.0 or newer; the package depends on `^0.4.0`.

## Usage

```sh
otmd notes/              # folder browser rooted at `notes/`, Files tab active
otmd README.md           # open a file with the folder tree at its dirname
otmd                     # folder browser in a TTY, stdin when piped
cat README.md | otmd -   # explicit stdin mode
otmd --config ./otmd.jsonc README.md
otmd --no-config README.md
otmd --help
otmd --version
```

- `otmd <dir>` canonicalizes the directory with `realpath` and opens the folder
  browser with no note selected. A missing or unreadable directory is a CLI
  error (exit code 2).
- `otmd <file>` opens the note and roots the sidebar at `dirname(file)`. An
  explicit file appears in the tree even if it is hidden, is not Markdown, or is
  a symlink; discovery filters only affect folder scans.
- Bare `otmd` behaves like the folder browser when stdin is a terminal and reads
  stdin otherwise. `otmd -` always reads stdin.
- `-c PATH` / `--config PATH` loads a JSON/JSONC config, `--no-config` disables
  discovery, and `--` stops option parsing. Unknown options, multiple paths, and
  missing/unreadable explicit paths exit with code 2.

### Viewer controls

| Key | Action |
| --- | --- |
| `1` / `2` | Switch sidebar Files / Outline tab while the sidebar is focused (or click a tab) |
| `Tab` | Focus the sidebar; below 60 columns it opens a full-width drawer; from sidebar return to the document |
| `Up`/`Down` or `j`/`k` | Move sidebar selection (tree or outline) without scrolling the document; otherwise scroll one line |
| `Enter` | Toggle a directory / open a file in the tree; jump to an outline heading; open a switcher/link result |
| `Right` / `Left` | Expand a directory / collapse it or select its parent |
| `g` / `G` | Document top / bottom |
| `PgUp` / `PgDn` | Page up / down |
| `c` | Open or close the runtime configuration panel |
| `q` | Ask to quit; confirm with `Enter`/`y`, cancel with `n`/`Esc` |
| `o` | Open the folder path prompt |
| `t` | Theme picker with live preview (Enter commits, Esc restores) |
| `z` | Toggle zen mode |
| `Ctrl+P` | Quick switcher |
| `/` | Find in the current note/document |
| `n` / `N` | Next / previous find match (wraps) when a find query is active |
| `[` / `]` | Jump to the heading before the current heading / the next heading below the top row |
| `H` / `L` | History back / forward |
| `f` | Link picker |
| `Ctrl+C` | Quit immediately |
| `Ctrl+Shift+C` | Ignored; belongs to the terminal |

`c` settings select rows with Up/Down (`j`/`k`) and change them with
Left/Right (`h`/`l`, `Enter`). The Theme row cycles `auto` plus every manual
theme. All runtime changes, including theme commits, are not saved to disk.
The default status-line hint is `c:config q:quit`. Selecting text with the mouse
copies it on release when the host clipboard or terminal OSC 52 is available,
with a 2.5-second status toast (`Copied selection`, `Copy sent via terminal`, or
`Clipboard unavailable`).

## Folder discovery and sidebar

Folder scans include regular files ending in `.md` or `.markdown`
(case-insensitive). They exclude entries whose bare name starts with `.`,
directories named `node_modules`, and all symlinks (files and directories).
There is no `.gitignore` processing.

Limits are deterministic:

- maximum relative file depth is 16 path segments;
- at most the first 2000 eligible entries in each directory after exclusions
  and sorting are considered;
- at most the first 5000 eligible files in depth-first traversal are kept.

Entries sort directories before files, then case-insensitively by name, then
by exact name. Directories with no eligible Markdown files are omitted. Hitting
any cap sets the truncated flag: the Files header shows `truncated` and a
one-time toast reports `Folder listing truncated`. Unreadable directories and
Markdown files are skipped and counted in one aggregate toast
`Skipped N unreadable items`. An empty root shows `No Markdown files` in the
sidebar while the document pane names the folder and key hints.

The panel has only Files and Outline tabs. Its width clamps to
`clamp(20, floor(cols * 0.28), 36)`. At 60 columns or wider the sidebar is
always docked next to the document. Below 60 columns there is no docked
sidebar: the panel becomes a transient full-width drawer that is closed by
default, `Tab` opens it focused, and `Tab`/`Esc` returns to the document.
Shrinking the terminal below 60 columns closes the drawer and returns focus to
the document, so the document never stays covered; growing the window back
restores the docked sidebar. The rule depends on the current width only, so a
session that starts narrow shows the docked sidebar as soon as the window is
wide enough. The tree shows root children, collapses other directories in
folder mode, expands ancestors in file mode, highlights the open file, and
selects/expands a note's ancestors whenever a note is opened from anywhere.
`Right`/`Left` act on the selected row and, when nothing is selected, on the
first visible row.

The Outline tab lists only top-level Markdown heading blocks (headings inside
quotes/lists are not entries), with plain-text labels flattened from inline
text/code/links/alt/math and indented two spaces per level. Entering Outline
selects the current heading (the last heading whose rendered top row is at or
above the first content row) or the first heading. Moving the outline selection
does not scroll the document; `Enter` or a click jumps the heading to the top
content row and focuses the document. `[` and `]` do not wrap.

For the quick switcher, a background index reads at most the first 1 MiB of
each file for headings and source lines. Larger files remain listed and
openable but contribute only note-path results. The index is built lazily in
chunks and invalidates changed or removed paths when the folder is rescanned.

## Quick switcher

`Ctrl+P` opens a modal query field, result list, and (at 80 columns or wider) a
preview pane. Below 80 columns the preview is omitted but `Enter` still opens
the selected result.

- Empty query: notes opened this session in the current folder, newest first,
  excluding the current note, at most 10. A folder switch clears recents. In
  stdin mode this shows `No recent notes`.
- Non-empty query: case-insensitive literal substring matching (no fuzzy
  search) over relative paths with or without their Markdown extension (note
  results appear immediately from tree paths), top-level heading text, and raw
  source lines. Results group as notes, then headings, then lines; path/source
  order is preserved within each group. At 100 results the notice asks to refine
  the query.

Rows show the result type, label, relative path, and line number where
relevant. The preview shows the first 20 lines/2000 characters for notes, or
±3 source lines with the matching line marked for headings/lines. Typing edits
the query (including `c`, `q`, `o`, `t`, `f`, `/`); Backspace removes a code
point; Up/Down and PageUp/PageDown select; Enter opens; Esc closes; Ctrl+C
exits. Async index/preview results older than the latest sequence are ignored.
Opening loads a note at the top, or jumps to the smallest rendered unit
containing a heading/line offset; missing or unreadable targets toast and keep
the current view, while success pushes history and focuses the document.

## Live reload

In file and folder modes the viewer watches the open note and every visited
directory with non-persistent `fs.watch` handles, debounced by 150 ms. If
watchers cannot be installed (including too many watches), it falls back to a
1500 ms polling tick. Stdin mode installs no watchers. Watchers and polling are
disposed on folder switch and exit, and generation tokens discard stale
callbacks.

Reloads compare raw file bytes, not mtime. Unchanged bytes do nothing. Changed
bytes replace the document, show a `Reloaded` toast, restore the reading
position via the top unit's source anchor (clamped when the offset disappears),
and recompute an active find match to the nearest match by old unit source
offset plus local start (otherwise `0/0`) without changing the reading anchor.
A failed read keeps the old content and shows an error toast; later events
retry. `ENOENT` marks the note `Deleted on disk`: content stays visible with a
persistent banner while the note is removed from the tree and switcher.
Recreating the file reloads it and clears the banner; renames appear as a
delete plus add in the tree and switcher.

## Themes

The theme registry contains the built-in presets `light`, `dark`,
`solarized-light`, and `solarized-dark` from the renderer's `defaultTheme`.
Valid user theme files in `$XDG_CONFIG_HOME/otmd/themes` (an absolute XDG path,
otherwise `$HOME/.config/otmd/themes`) add themes sorted after the built-ins.
A valid user file named after a built-in merges over that preset; invalid files
are ignored and the built-in remains.

`config.theme.name` accepts `auto` or any registry name; unknown names fall
back to `light`. In `auto` mode the effective theme is `dark` only when the
renderer reports exactly `dark`; reports of `light`, no mode (`null`), or any
unknown mode resolve to `light`. The viewer waits up to 1000 ms for the
renderer's theme mode and subscribes to `theme_mode` updates so auto changes
immediately, including while the theme picker is open. The concrete resolved
theme is passed to `MarkdownRenderer` directly. The status line shows
`theme:<effective>`, with `(auto)` appended for the auto preference.

`t` opens a scrollable theme picker for `Auto` plus all manual themes. It shows
a live preview sample with heading, body, link, code, quote, and list colors
and live-previews the viewer as selection moves. Enter commits the selection
for this runtime session only; Esc restores the previous choice.

## Zen mode

`z` toggles zen mode. Entering captures the reading anchor, saves the drawer
state, active tab, and focus, then renders without the sidebar, status line, or
frame borders without modifying settings or config. The document is a centered
column whose outer width (including the existing 1-column left/right padding)
is `columnWidth = min(80, max(1, cols - 4))`, placed at
`leftGutter = floor((cols - columnWidth) / 2)`, leaving at least two gutter
columns when the terminal allows.

Scrolling and navigation keys continue to work. Exiting captures the current
anchor, restores the saved tab, and restores the sidebar for the current width:
a terminal at 60 columns or wider shows the docked sidebar, a narrower one
shows the drawer only when it was open before zen. The focus is restored only
when a sidebar is actually visible, otherwise the document is focused.
Restoring status/frame rendering, and restoring the captured anchor after
layout, follow. Overlays, toasts, and the deleted-on-disk banner stay visible
in zen mode.

## Find in document

`/` opens the find bar for the current note (or stdin buffer), prefilled with
the previous query. Matching is the renderer's smart-case literal scan
(`findDocumentText`) over text, code, tables, math, and image alt text; the
renderer paints all matches and the active match. The bar shows `current/total`
or `0/0` when empty or unmatched. The initial match is the first match at or
after the current top visible unit, wrapping around, and the view jumps to the
smallest rendered unit containing it.

- `n` / `N` step forward/backward with wrapping.
- Enter closes the bar while keeping the query, highlights, and active match.
- Esc clears the query and highlights; the last query is remembered for reopen.
- Opening another note clears find; intra-note jumps keep it.
- While the bar is open, printable keys (including `c`, `q`, `o`, `t`, `f`,
  `/`, `n`, `N`, `j`, `k`) edit the query, Backspace removes a code point,
  Ctrl+C still exits.

## History

`H` and `L` move back and forward through a session-only stack of
`{notePath, sourceAnchor}` entries. Before every explicit navigation that
changes location (tree, switcher, outline, `[`/`]`, find jumps, link follow)
the current note and top visible source anchor are pushed and forward history
cleared. Pure scrolling does not push history, but the scroll position before
leaving is captured at navigation time. Back/forward restore the note and
source anchor without pushing a new entry, skip missing/deleted targets with a
toast, and report `No history` when empty. A folder switch clears history.

## Links

`f` lists inline links in the current note in document order, walking quotes,
lists, tables, and headings, with their plain-text label and href. Up/Down
selects, `1`–`9` quick-picks the first nine, Enter follows, and Esc closes.
External `http`, `https`, and `mailto` links open only after an explicit Enter
or digit via the platform handler (`xdg-open`, `open`, or `cmd /c start` with
an argument array, detached); failures toast. The reader never makes network
requests itself.

Relative `.md`/`.markdown` links (with optional `#fragment`) resolve against
the note's directory. They must be lexically inside the folder root, contain no
symlink segment anywhere, and point to a regular non-symlink Markdown file.
Refusals toast `Link outside folder` or `Unsupported link`; missing targets
toast and keep the current view. Opening a target pushes history. Fragments
match GitHub-style heading slugs (duplicate suffixes `-1`, `-2`, ...) first,
then exact plain heading text; a failed fragment opens the target at the top
(or keeps the current note) with a toast. Stdin mode allows external links but
refuses relative note links. No link opening is automatic.

## Configuration

Configuration discovery checks the nearest `opentui-markdown-render.jsonc` and
then `opentui-markdown-render.json` while walking up from the current working
directory. If no project file is found, it checks
`$XDG_CONFIG_HOME/otmd/config.jsonc` and `$XDG_CONFIG_HOME/otmd/config.json`
(falling back to `$HOME/.config` when `XDG_CONFIG_HOME` is unset or relative).
The file names use the renderer package name. Frame, tables, headings, mermaid
class layout, and status-line settings (fields, separator, border, style,
highlight) are passed through to the renderer; existing runtime settings for
frame, tables, and class layout remain available in the `c` panel.

See the renderer package documentation for the configuration and theme schema:
[`opentui-markdown-render` configuration](https://github.com/Desiment/opentui-markdown-render/blob/main/docs/CONFIGURATION.md)
and [API reference](https://github.com/Desiment/opentui-markdown-render/blob/main/docs/api.md).

## Limitations and non-goals

- The reader never creates, edits, or saves notes, folders, themes, or config.
  Runtime settings and theme commits are session-only.
- Discovery does not honor `.gitignore`, hidden entries, `node_modules`,
  symlinked directories/files, or files outside the current folder root.
- Switcher search is literal substring matching, not fuzzy search; heading and
  line indexing stops at the 1 MiB per-file limit, and larger files are note
  hits only.
- Stdin mode has no file tree, folder search, watching, or history for a
  filesystem note. It still supports outline/heading jumps, buffer find, the
  quick switcher over buffer headings/lines, themes, zen, and external links.
- Live reload compares raw bytes and does not merge concurrent edits; deleted
  notes keep their last content until recreated or another note is opened.
- Opening external URLs delegates to the OS handler only on explicit action.

## Development

```sh
bun install
bun run verify
```

`verify` rebuilds the committed `bin/otmd-main.js` bundle, runs TypeScript type
checking, and runs the Bun test suite. The compiled bundle in `bin/` is
committed so the `otmd` binary works directly from the package. `scripts/build-cli.ts`
keeps `opentui-markdown-render` and OpenTUI/Solid packages external.
