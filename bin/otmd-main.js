// @bun
// bin/otmd-main.tsx
import { createComponent as _$createComponent2 } from "@opentui/solid";
import { memo as _$memo2 } from "@opentui/solid";
import { createCliRenderer } from "@opentui/core";
import { render } from "@opentui/solid";
import path2 from "path";
import { loadRendererConfig } from "opentui-markdown-render";

// src/cli.ts
var cliUsage = `Usage: otmd [options] [file]

Render a Markdown file in the terminal. Use - to read Markdown from stdin.

Options:
  -c, --config <path>  Load a specific JSON/JSONC config file
      --no-config      Disable automatic config discovery
  -h, --help           Show this help
  -v, --version        Show the package version

Viewer keys:
  c                     Open or close runtime configuration
  q                     Ask to quit
  Ctrl+C                Quit immediately
`;
function parseCliArgs(args) {
  let configPath;
  let discoverConfig = true;
  let file;
  for (let index = 0;index < args.length; index++) {
    const argument = args[index];
    if (argument === "--") {
      if (file !== undefined || index + 1 >= args.length)
        throw new Error("Expected one Markdown file after --");
      file = args[++index];
      continue;
    }
    if (argument === "-h" || argument === "--help")
      return { kind: "help" };
    if (argument === "-v" || argument === "--version")
      return { kind: "version" };
    if (argument === "--no-config") {
      discoverConfig = false;
      continue;
    }
    if (argument === "-") {
      if (file !== undefined)
        throw new Error("Only one Markdown file can be rendered");
      file = argument;
      continue;
    }
    if (argument === "-c" || argument === "--config") {
      const value = args[++index];
      if (!value)
        throw new Error(`${argument} requires a path`);
      configPath = value;
      continue;
    }
    if (argument.startsWith("--config=")) {
      const value = argument.slice("--config=".length);
      if (!value)
        throw new Error("--config requires a path");
      configPath = value;
      continue;
    }
    if (argument.startsWith("-"))
      throw new Error(`Unknown option: ${argument}`);
    if (file !== undefined)
      throw new Error("Only one Markdown file can be rendered");
    file = argument;
  }
  return { kind: "run", file, configPath, discoverConfig };
}

// src/viewer/app.tsx
import { use as _$use } from "@opentui/solid";
import { insert as _$insert } from "@opentui/solid";
import { memo as _$memo } from "@opentui/solid";
import { createComponent as _$createComponent } from "@opentui/solid";
import { effect as _$effect } from "@opentui/solid";
import { createTextNode as _$createTextNode } from "@opentui/solid";
import { insertNode as _$insertNode } from "@opentui/solid";
import { setProp as _$setProp } from "@opentui/solid";
import { createElement as _$createElement } from "@opentui/solid";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { MarkdownRenderer, resolveRendererTheme, StatusLine, useCanvasGraphics } from "opentui-markdown-render";

// src/viewer/clipboard.ts
import { createClipboard, createHostClipboard, createRendererClipboardAdapter } from "@opentui/core";
function enableSelectionCopy(renderer, report, clipboard) {
  const owned = clipboard ? undefined : createClipboard({
    host: createHostClipboard(),
    terminal: createRendererClipboardAdapter(renderer)
  });
  const service = clipboard ?? owned;
  let active = true;
  let clear;
  const status = (message) => {
    if (!active)
      return;
    report(message);
    if (clear)
      clearTimeout(clear);
    clear = setTimeout(() => report(undefined), 2500);
  };
  const onSelection = (selection) => {
    const text = selection.getSelectedText();
    if (!text)
      return;
    service.writeText(text, { destination: "best-available", allowRemoteHost: false }).then((result) => {
      if (result.host.status === "written")
        status("Copied selection");
      else if (result.terminal.status === "attempted")
        status("Copy sent via terminal");
      else
        status("Clipboard unavailable");
    }).catch(() => status("Clipboard unavailable"));
  };
  renderer.on("selection", onSelection);
  return () => {
    active = false;
    if (clear)
      clearTimeout(clear);
    renderer.off("selection", onSelection);
    if (owned)
      owned.dispose();
  };
}

// src/viewer/quit.ts
function quitAction(key, confirming) {
  if (key.ctrl && !key.shift && key.name === "c")
    return "exit";
  if (confirming) {
    if (!key.ctrl && (key.name === "y" || key.name === "return" || key.name === "enter"))
      return "exit";
    if (key.name === "n" || key.name === "escape")
      return "cancel";
    return "none";
  }
  return key.name === "q" && !key.ctrl ? "prompt" : "none";
}

// src/viewer/settings.ts
var settingKeys = [
  "mode",
  "classLayout",
  "frameEnabled",
  "frameStyle",
  "frameAlign",
  "frameWidth",
  "framePadding",
  "tableWidth",
  "tableOverflow",
  "tableFitter",
  "tablePadding"
];
function settingRows(settings) {
  return [
    { key: "mode", label: "Theme", value: settings.themeName },
    { key: "classLayout", label: "Class layout", value: settings.classLayout },
    { key: "frameEnabled", label: "Frame", value: settings.frame.enabled ? "on" : "off" },
    { key: "frameStyle", label: "Frame style", value: settings.frame.style ?? "box" },
    { key: "frameAlign", label: "Frame align", value: settings.frame.align ?? "left" },
    { key: "frameWidth", label: "Frame width", value: String(settings.frame.width ?? "full") },
    { key: "framePadding", label: "Frame padding", value: String(settings.frame.paddingX ?? 1) },
    { key: "tableWidth", label: "Table width", value: settings.tables.widthMode ?? "content" },
    { key: "tableOverflow", label: "Table overflow", value: settings.tables.overflow ?? "scroll" },
    { key: "tableFitter", label: "Table fitter", value: settings.tables.columnFitter ?? "balanced" },
    { key: "tablePadding", label: "Table padding", value: String(settings.tables.cellPaddingX ?? 1) }
  ];
}
function cycle(options, value, direction) {
  const index = options.indexOf(value);
  return options[(index + direction + options.length) % options.length];
}
function step(value, direction, min, max) {
  return Math.min(max, Math.max(min, value + direction));
}
function changeSetting(settings, key, direction, themes = ["light"]) {
  const { frame, tables } = settings;
  switch (key) {
    case "mode":
      return { ...settings, themeName: cycle(themes, settings.themeName, direction) };
    case "classLayout":
      return { ...settings, classLayout: cycle(["builtin", "dagre"], settings.classLayout, direction) };
    case "frameEnabled":
      return { ...settings, frame: { ...frame, enabled: !frame.enabled } };
    case "frameStyle":
      return { ...settings, frame: { ...frame, style: cycle(["box", "ascii", "rounded", "heavy", "double"], frame.style ?? "box", direction) } };
    case "frameAlign":
      return { ...settings, frame: { ...frame, align: cycle(["left", "center", "right"], frame.align ?? "left", direction) } };
    case "frameWidth":
      return { ...settings, frame: { ...frame, width: step(frame.width ?? 100, direction * 5, 20, 200) } };
    case "framePadding":
      return { ...settings, frame: { ...frame, paddingX: step(frame.paddingX ?? 1, direction, 0, 8) } };
    case "tableWidth":
      return { ...settings, tables: { ...tables, widthMode: cycle(["content", "full"], tables.widthMode ?? "content", direction) } };
    case "tableOverflow":
      return { ...settings, tables: { ...tables, overflow: cycle(["scroll", "wrap"], tables.overflow ?? "scroll", direction) } };
    case "tableFitter":
      return { ...settings, tables: { ...tables, columnFitter: cycle(["balanced", "proportional"], tables.columnFitter ?? "balanced", direction) } };
    case "tablePadding":
      return { ...settings, tables: { ...tables, cellPaddingX: step(tables.cellPaddingX ?? 1, direction, 0, 8) } };
  }
}

// src/viewer/themes.ts
import { existsSync, readdirSync, statSync } from "fs";
import os from "os";
import path from "path";
import { bundledThemeNames, loadTheme, themeFileNames } from "opentui-markdown-render";
function userThemeDirectory(environment) {
  const configured = environment.XDG_CONFIG_HOME;
  const configHome = configured && path.isAbsolute(configured) ? configured : path.join(environment.HOME || os.homedir(), ".config");
  return path.join(configHome, "otmd", "themes");
}
function listViewerThemes(environment = { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, HOME: process.env.HOME }) {
  const names = new Set(bundledThemeNames);
  const directory = userThemeDirectory(environment);
  if (existsSync(directory)) {
    for (const file of readdirSync(directory)) {
      const suffix = themeFileNames.find((extension) => file.endsWith(extension));
      if (!suffix)
        continue;
      const name = file.slice(0, -suffix.length);
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name))
        continue;
      try {
        if (statSync(path.join(directory, file)).isFile() && loadTheme(name, environment))
          names.add(name);
      } catch {}
    }
  }
  return ["light", ...[...names].filter((name) => name !== "light").sort()];
}

// src/viewer/app.tsx
function StandaloneViewer(props) {
  const themes = listViewerThemes();
  const initialTheme = props.config.theme?.name;
  const [settings, setSettings] = createSignal({
    themeName: initialTheme && themes.includes(initialTheme) ? initialTheme : "light",
    classLayout: props.config.mermaid?.classLayout ?? "builtin",
    frame: props.frame ?? props.config.frame ?? {},
    tables: props.config.tables ?? {}
  });
  const [panelOpen, setPanelOpen] = createSignal(false);
  const [confirmExit, setConfirmExit] = createSignal(false);
  const [selected, setSelected] = createSignal(0);
  const [position, setPosition] = createSignal("1/1");
  const [copyStatus, setCopyStatus] = createSignal();
  const stopCopying = enableSelectionCopy(props.renderer, setCopyStatus);
  onCleanup(stopCopying);
  const viewerConfig = () => ({
    ...props.config,
    theme: {
      name: settings().themeName
    }
  });
  const theme = () => resolveRendererTheme(props.renderer, {
    config: viewerConfig(),
    cwd: props.cwd
  });
  const graphics = useCanvasGraphics(props.renderer);
  let scroll;
  let savedScrollTop = 0;
  const timer = setInterval(() => {
    if (!scroll)
      return;
    const total = Math.max(0, scroll.scrollHeight - scroll.viewport.height);
    const top = Math.min(total, Math.max(0, scroll.scrollTop));
    setPosition(`${top + 1}/${total + 1}`);
  }, 200);
  onCleanup(() => clearInterval(timer));
  const onKeypress = (key) => {
    if (key.ctrl && key.shift && key.name === "c") {
      key.preventDefault();
      return;
    }
    const action = quitAction(key, confirmExit());
    if (action === "exit") {
      props.onExit();
      return;
    }
    if (action === "prompt") {
      if (scroll) {
        savedScrollTop = scroll.scrollTop;
        scroll = undefined;
      }
      setConfirmExit(true);
      key.preventDefault();
      return;
    }
    if (confirmExit()) {
      if (action === "cancel")
        setConfirmExit(false);
      key.preventDefault();
      return;
    }
    if (key.name === "c" || panelOpen() && key.name === "escape") {
      if (!panelOpen() && scroll) {
        savedScrollTop = scroll.scrollTop;
        scroll = undefined;
      }
      setPanelOpen(!panelOpen());
      key.preventDefault();
      return;
    }
    if (!panelOpen())
      return;
    if (key.name === "up" || key.name === "k") {
      setSelected((index) => (index + settingKeys.length - 1) % settingKeys.length);
    } else if (key.name === "down" || key.name === "j") {
      setSelected((index) => (index + 1) % settingKeys.length);
    } else if (key.name === "left" || key.name === "h") {
      setSettings((current) => changeSetting(current, settingKeys[selected()], -1, themes));
    } else if (key.name === "right" || key.name === "l" || key.name === "return") {
      setSettings((current) => changeSetting(current, settingKeys[selected()], 1, themes));
    } else {
      return;
    }
    key.preventDefault();
  };
  props.renderer.keyInput.on("keypress", onKeypress);
  onCleanup(() => props.renderer.keyInput.off("keypress", onKeypress));
  const state = () => ({
    title: props.title,
    mode: `theme:${settings().themeName}`,
    protocol: graphics.protocol(),
    cell: graphics.cell() ? `${graphics.cell().width}x${graphics.cell().height}` : undefined,
    position: position(),
    hint: copyStatus() ?? "c:config q:quit"
  });
  return (() => {
    var _el$ = _$createElement("box");
    _$setProp(_el$, "width", "100%");
    _$setProp(_el$, "height", "100%");
    _$setProp(_el$, "flexDirection", "column");
    _$insert(_el$, _$createComponent(Show, {
      get when() {
        return confirmExit();
      },
      get fallback() {
        return _$createComponent(Show, {
          get when() {
            return panelOpen();
          },
          get fallback() {
            return (() => {
              var _el$13 = _$createElement("scrollbox");
              _$use((element) => {
                scroll = element;
                queueMicrotask(() => {
                  element.scrollTop = savedScrollTop;
                });
              }, _el$13);
              _$setProp(_el$13, "width", "100%");
              _$setProp(_el$13, "flexGrow", 1);
              _$setProp(_el$13, "contentOptions", {
                paddingLeft: 1,
                paddingRight: 1,
                paddingTop: 1,
                paddingBottom: 1
              });
              _$insert(_el$13, _$createComponent(MarkdownRenderer, {
                content: () => props.content,
                get renderer() {
                  return props.renderer;
                },
                assetBase: () => props.assetBase,
                config: () => ({
                  ...viewerConfig(),
                  mermaid: {
                    ...props.config.mermaid,
                    classLayout: settings().classLayout
                  }
                }),
                frame: () => settings().frame,
                tables: () => settings().tables,
                get cwd() {
                  return props.cwd;
                },
                discoverConfig: false
              }));
              return _el$13;
            })();
          },
          get children() {
            var _el$9 = _$createElement("scrollbox"), _el$0 = _$createElement("text"), _el$10 = _$createElement("text"), _el$12 = _$createElement("box");
            _$insertNode(_el$9, _el$0);
            _$insertNode(_el$9, _el$10);
            _$insertNode(_el$9, _el$12);
            _$setProp(_el$9, "width", "100%");
            _$setProp(_el$9, "flexGrow", 1);
            _$setProp(_el$9, "contentOptions", {
              paddingLeft: 2,
              paddingTop: 1,
              paddingBottom: 1
            });
            _$insertNode(_el$0, _$createTextNode(`Configuration`));
            _$insertNode(_el$10, _$createTextNode(`Up/Down: select Left/Right: change c/Esc: close q: confirm quit`));
            _$setProp(_el$12, "height", 1);
            _$insert(_el$9, _$createComponent(For, {
              get each() {
                return settingRows(settings());
              },
              children: (row, index) => (() => {
                var _el$14 = _$createElement("text"), _el$15 = _$createTextNode(`: `);
                _$insertNode(_el$14, _el$15);
                _$insert(_el$14, () => selected() === index() ? "\u276F " : "  ", _el$15);
                _$insert(_el$14, () => row.label, _el$15);
                _$insert(_el$14, () => row.value, null);
                _$effect((_$p) => _$setProp(_el$14, "fg", selected() === index() ? theme().accent : theme().text.base, _$p));
                return _el$14;
              })()
            }), null);
            _$effect((_p$) => {
              var _v$4 = theme().text.base, _v$5 = theme().text.muted;
              _v$4 !== _p$.e && (_p$.e = _$setProp(_el$0, "fg", _v$4, _p$.e));
              _v$5 !== _p$.t && (_p$.t = _$setProp(_el$10, "fg", _v$5, _p$.t));
              return _p$;
            }, {
              e: undefined,
              t: undefined
            });
            return _el$9;
          }
        });
      },
      get children() {
        var _el$2 = _$createElement("box"), _el$3 = _$createElement("text"), _el$5 = _$createElement("text"), _el$7 = _$createElement("text");
        _$insertNode(_el$2, _el$3);
        _$insertNode(_el$2, _el$5);
        _$insertNode(_el$2, _el$7);
        _$setProp(_el$2, "width", "100%");
        _$setProp(_el$2, "flexGrow", 1);
        _$setProp(_el$2, "flexDirection", "column");
        _$setProp(_el$2, "alignItems", "center");
        _$setProp(_el$2, "justifyContent", "center");
        _$insertNode(_el$3, _$createTextNode(`Quit viewer?`));
        _$insertNode(_el$5, _$createTextNode(`Configuration changes are not saved.`));
        _$insertNode(_el$7, _$createTextNode(`Enter/y: exit n/Esc: stay`));
        _$effect((_p$) => {
          var _v$ = theme().accent, _v$2 = theme().text.muted, _v$3 = theme().text.base;
          _v$ !== _p$.e && (_p$.e = _$setProp(_el$3, "fg", _v$, _p$.e));
          _v$2 !== _p$.t && (_p$.t = _$setProp(_el$5, "fg", _v$2, _p$.t));
          _v$3 !== _p$.a && (_p$.a = _$setProp(_el$7, "fg", _v$3, _p$.a));
          return _p$;
        }, {
          e: undefined,
          t: undefined,
          a: undefined
        });
        return _el$2;
      }
    }), null);
    _$insert(_el$, _$createComponent(Show, {
      get when() {
        return props.config.statusline?.enabled !== false;
      },
      get children() {
        return _$createComponent(StatusLine, {
          get theme() {
            return theme();
          },
          state,
          get fields() {
            return props.config.statusline?.fields;
          },
          get separator() {
            return props.config.statusline?.separator;
          },
          get border() {
            return props.config.statusline?.border ?? "top";
          },
          get style() {
            return props.config.statusline?.style;
          },
          get highlight() {
            return props.config.statusline?.highlight;
          }
        });
      }
    }), null);
    _$effect((_$p) => _$setProp(_el$, "backgroundColor", theme().background.base, _$p));
    return _el$;
  })();
}

// bin/otmd-main.tsx
var manifest = await Bun.file(new URL("../package.json", import.meta.url)).json();
function fail(message) {
  console.error(`otmd: ${message}`);
  console.error("Try 'otmd --help' for usage.");
  process.exit(2);
}
var command;
try {
  command = parseCliArgs(process.argv.slice(2));
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
if (command.kind === "help") {
  process.stdout.write(cliUsage);
  process.exit(0);
}
if (command.kind === "version") {
  process.stdout.write(`${manifest.version}
`);
  process.exit(0);
}
var file = command.file;
var filePath = file && file !== "-" ? path2.resolve(file) : undefined;
var content = file === "-" ? await new Response(Bun.stdin).text() : filePath ? await readFile(filePath) : fail("a Markdown file is required (use - to read stdin)");
var assetBase = filePath ? path2.dirname(filePath) : process.cwd();
var config = loadRendererConfig(command.configPath, process.cwd(), {
  discover: command.discoverConfig
});
var renderer = await createCliRenderer({});
var onExit = () => {
  renderer.destroy();
  process.exit(0);
};
await render(() => _$createComponent2(StandaloneViewer, {
  renderer,
  content,
  get title() {
    return filePath ? path2.basename(filePath) : "stdin";
  },
  assetBase,
  get cwd() {
    return process.cwd();
  },
  config,
  onExit
}), renderer);
async function readFile(filePath) {
  const file = Bun.file(filePath);
  if (!await file.exists())
    fail(`file not found: ${filePath}`);
  try {
    return await file.text();
  } catch (error) {
    fail(`unable to read ${filePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
