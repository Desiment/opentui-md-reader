// @bun
// bin/otmd-main.tsx
import { createComponent as _$createComponent7 } from "@opentui/solid";
import { createCliRenderer } from "@opentui/core";
import { render } from "@opentui/solid";
import path8 from "path";
import { loadRendererConfig } from "opentui-markdown-render";

// src/cli.ts
var cliUsage = `Usage: otmd [options] [path | -]

Open a Markdown note, browse a folder of notes, or read Markdown from stdin.
With no path, otmd opens the current directory when stdin is a terminal and
reads stdin otherwise. Use - to read Markdown from stdin explicitly.

Options:
  -c, --config <path>  Load a specific JSON/JSONC config file
      --no-config      Disable automatic config discovery
  -h, --help           Show this help
  -v, --version        Show the package version

Viewer keys:
  1/2                   Switch sidebar tabs (Files / Outline)
  Tab                   Focus sidebar or return to document
  c                     Open or close runtime configuration
  o                     Open another folder
  t                     Theme picker with live preview
  z                     Zen mode
  Ctrl+P                Quick switcher
  /                     Find in document (n/N next/previous)
  [ / ]                 Jump to previous/next heading
  H / L                 History back / forward
  f                     Link picker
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

// src/invocation.ts
import { readFileSync, realpathSync, statSync } from "fs";
import path2 from "path";

// src/files/discovery.ts
import { accessSync, constants, lstatSync, readdirSync } from "fs";
import path from "path";
var MAX_DISCOVERY_DEPTH = 16;
var MAX_ENTRIES_PER_DIRECTORY = 2000;
var MAX_DISCOVERY_FILES = 5000;
var TRUNCATED_NOTICE = "Folder listing truncated";
function unreadableNotice(count) {
  return `Skipped ${count} unreadable items`;
}
function isMarkdownName(name) {
  return /\.(md|markdown)$/i.test(name);
}
function compareNames(a, b) {
  const al = a.toLowerCase();
  const bl = b.toLowerCase();
  if (al < bl)
    return -1;
  if (al > bl)
    return 1;
  if (a < b)
    return -1;
  if (a > b)
    return 1;
  return 0;
}
function directoryEntries(directory, unreadable) {
  let names;
  try {
    names = readdirSync(directory);
  } catch {
    unreadable.count++;
    return [];
  }
  const candidates = [];
  for (const name of names) {
    if (name.startsWith("."))
      continue;
    if (name === "node_modules")
      continue;
    let stats;
    try {
      stats = lstatSync(path.join(directory, name));
    } catch {
      unreadable.count++;
      continue;
    }
    if (stats.isSymbolicLink())
      continue;
    if (stats.isDirectory()) {
      candidates.push({ name, kind: "dir", stats });
    } else if (stats.isFile() && isMarkdownName(name)) {
      candidates.push({ name, kind: "file", stats });
    } else if (!stats.isDirectory() && !stats.isFile()) {
      continue;
    }
  }
  candidates.sort((a, b) => {
    if (a.kind !== b.kind)
      return a.kind === "dir" ? -1 : 1;
    return compareNames(a.name, b.name);
  });
  return candidates;
}
function fileReadable(file) {
  try {
    accessSync(file, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}
function discoverFolder(root, options = {}) {
  const maxDepth = options.maxDepth ?? MAX_DISCOVERY_DEPTH;
  const maxEntriesPerDirectory = options.maxEntriesPerDirectory ?? MAX_ENTRIES_PER_DIRECTORY;
  const maxFiles = options.maxFiles ?? MAX_DISCOVERY_FILES;
  const files = [];
  const directories = [];
  const unreadable = { count: 0 };
  let truncated = false;
  let aborted = false;
  const scan = (directory, relative, depth) => {
    if (aborted)
      return [];
    directories.push(relative);
    const all = directoryEntries(directory, unreadable);
    let candidates = all;
    if (candidates.length > maxEntriesPerDirectory) {
      truncated = true;
      candidates = candidates.slice(0, maxEntriesPerDirectory);
    }
    const nodes = [];
    for (const candidate of candidates) {
      if (aborted)
        break;
      const childRelative = relative ? `${relative}/${candidate.name}` : candidate.name;
      if (candidate.kind === "dir") {
        const childDepth = depth + 1;
        if (childDepth >= maxDepth) {
          truncated = true;
          continue;
        }
        const children = scan(path.join(directory, candidate.name), childRelative, childDepth);
        if (children.length === 0)
          continue;
        nodes.push({ name: candidate.name, path: childRelative, kind: "dir", children });
      } else {
        if (depth + 1 > maxDepth) {
          truncated = true;
          continue;
        }
        const absolute = path.join(directory, candidate.name);
        if (!fileReadable(absolute)) {
          unreadable.count++;
          continue;
        }
        if (files.length >= maxFiles) {
          truncated = true;
          aborted = true;
          break;
        }
        files.push(childRelative);
        nodes.push({ name: candidate.name, path: childRelative, kind: "file", children: [] });
      }
    }
    return nodes;
  };
  const children = scan(root, "", 0);
  const tree = { name: "", path: "", kind: "dir", children };
  return {
    root,
    tree,
    files,
    directories,
    truncated,
    unreadable: unreadable.count
  };
}
function isReadableDirectory(directory) {
  try {
    const stats = lstatSync(directory);
    if (!stats.isDirectory())
      return false;
    readdirSync(directory);
    return true;
  } catch {
    return false;
  }
}

// src/invocation.ts
async function resolveInvocation(options) {
  const { argument, cwd, isTTY, readStdin } = options;
  if (argument === "-" || argument === undefined && !isTTY) {
    return { mode: "stdin", content: await readStdin(), cwd };
  }
  if (argument === undefined) {
    return { mode: "folder", root: canonicalRoot(cwd) };
  }
  const filePath = path2.resolve(cwd, argument);
  let stats;
  try {
    stats = statSync(filePath);
  } catch {
    throw new Error(`file not found: ${filePath}`);
  }
  if (stats.isDirectory()) {
    return { mode: "folder", root: canonicalRoot(filePath) };
  }
  if (!stats.isFile())
    throw new Error(`not a readable file or directory: ${filePath}`);
  const content = readExplicitFile(filePath);
  const root = realpathSync(path2.dirname(filePath));
  const notePath = path2.join(root, path2.basename(filePath));
  return { mode: "file", root, notePath, content };
}
function canonicalRoot(directory) {
  let root;
  try {
    root = realpathSync(directory);
  } catch {
    throw new Error(`unable to open directory: ${directory}`);
  }
  if (!isReadableDirectory(root))
    throw new Error(`unable to open directory: ${directory}`);
  return root;
}
function readExplicitFile(filePath) {
  let bytes;
  try {
    bytes = readFileSync(filePath);
  } catch (error) {
    throw new Error(`unable to read ${filePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
  return new TextDecoder("utf-8").decode(bytes);
}

// src/viewer/app.tsx
import { memo as _$memo3 } from "@opentui/solid";
import { effect as _$effect7 } from "@opentui/solid";
import { createTextNode as _$createTextNode7 } from "@opentui/solid";
import { insertNode as _$insertNode7 } from "@opentui/solid";
import { createComponent as _$createComponent6 } from "@opentui/solid";
import { insert as _$insert7 } from "@opentui/solid";
import { setProp as _$setProp7 } from "@opentui/solid";
import { use as _$use } from "@opentui/solid";
import { createElement as _$createElement7 } from "@opentui/solid";
import { CliRenderEvents } from "@opentui/core";
import { createEffect, createMemo, createSignal, For as For5, onCleanup, Show as Show6 } from "solid-js";
import { readFileSync as readFileSync2, realpathSync as realpathSync2, statSync as statSync3 } from "fs";
import { readFile } from "fs/promises";
import os2 from "os";
import path7 from "path";
import { MarkdownRenderer, parseDocument as parseDocument2, StatusLine, useCanvasGraphics } from "opentui-markdown-render";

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
  if (index === -1)
    return direction >= 0 ? options[0] : options[options.length - 1];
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
      return { ...settings, frame: { ...settings.frame, align: cycle(["left", "center", "right"], frame.align ?? "left", direction) } };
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
import { existsSync, readdirSync as readdirSync2, statSync as statSync2 } from "fs";
import os from "os";
import path3 from "path";
import {
  defaultTheme,
  loadTheme,
  resolveTheme,
  themeFileNames
} from "opentui-markdown-render";
var builtInThemeNames = ["light", "dark", "solarized-light", "solarized-dark"];
var AUTO_THEME = "auto";
function userThemeDirectory(environment) {
  const configured = environment.XDG_CONFIG_HOME;
  const configHome = configured && path3.isAbsolute(configured) ? configured : path3.join(environment.HOME || os.homedir(), ".config");
  return path3.join(configHome, "otmd", "themes");
}
function userThemeFiles(environment) {
  const directory = userThemeDirectory(environment);
  if (!existsSync(directory))
    return [];
  const found = [];
  let entries;
  try {
    entries = readdirSync2(directory);
  } catch {
    return [];
  }
  for (const file of entries) {
    const suffix = themeFileNames.find((extension) => file.endsWith(extension));
    if (!suffix)
      continue;
    const name = file.slice(0, -suffix.length);
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name))
      continue;
    try {
      if (statSync2(path3.join(directory, file)).isFile())
        found.push({ name, file });
    } catch {}
  }
  return found;
}
function loadUserTheme(name, environment) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name))
    return;
  try {
    return loadTheme(name, environment);
  } catch {
    return;
  }
}
function resolveBuiltIn(name, environment) {
  const hasUserFile = userThemeFiles(environment).some((entry) => entry.name === name);
  const override = hasUserFile ? loadUserTheme(name, environment) : undefined;
  if (!override)
    return defaultTheme(name);
  return resolveTheme({ mode: override.mode ?? name, override });
}
function resolveExtra(name, environment) {
  const override = loadUserTheme(name, environment);
  if (!override)
    return;
  return resolveTheme({ mode: override.mode ?? "light", override });
}
function listViewerThemes(environment = { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, HOME: process.env.HOME }) {
  const extra = new Set;
  for (const { name } of userThemeFiles(environment)) {
    if (builtInThemeNames.includes(name))
      continue;
    if (resolveExtra(name, environment))
      extra.add(name);
  }
  return [...builtInThemeNames, ...[...extra].sort()];
}
function listThemePreferences(environment = { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, HOME: process.env.HOME }) {
  return [AUTO_THEME, ...listViewerThemes(environment)];
}
function resolveViewerTheme(name, environment = { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, HOME: process.env.HOME }) {
  if (builtInThemeNames.includes(name)) {
    return resolveBuiltIn(name, environment);
  }
  const extra = resolveExtra(name, environment);
  return extra ?? defaultTheme("light");
}
function effectiveThemeName(preference, rendererThemeMode) {
  if (preference === AUTO_THEME)
    return rendererThemeMode === "dark" ? "dark" : "light";
  if (builtInThemeNames.includes(preference))
    return preference;
  return preference;
}
function resolvePreferenceTheme(preference, rendererThemeMode, environment = { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, HOME: process.env.HOME }) {
  const effectiveName = effectiveThemeName(preference, rendererThemeMode);
  const theme = resolveViewerTheme(effectiveName, environment);
  return { effectiveName, theme };
}
function normalizeThemePreference(name, preferences) {
  if (name && preferences.includes(name))
    return name;
  if (name && builtInThemeNames.includes(name))
    return name;
  return "light";
}
function statusThemeMode(preference, rendererThemeMode) {
  const effective = effectiveThemeName(preference, rendererThemeMode);
  return preference === AUTO_THEME ? `theme:${effective} (auto)` : `theme:${effective}`;
}
function defaultThemeEnvironment() {
  return { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, HOME: process.env.HOME };
}

// src/viewer/model.ts
function inlineText(inlines) {
  let text = "";
  for (const node of inlines) {
    switch (node.type) {
      case "text":
      case "code":
        text += node.text;
        break;
      case "strong":
      case "em":
      case "del":
      case "link":
        text += inlineText(node.children);
        break;
      case "inline-image":
        text += node.alt;
        break;
      case "math":
        text += node.content;
        break;
      case "break":
        text += " ";
        break;
    }
  }
  return text;
}
function plainText(inlines) {
  return inlineText(inlines).replace(/\s+/g, " ").trim();
}
function extractOutline(document) {
  const headings = [];
  for (const block of document.blocks) {
    if (block.type !== "heading")
      continue;
    headings.push({
      level: block.level,
      text: plainText(block.children),
      sourceStart: block.source?.start ?? null,
      source: block.source ?? null
    });
  }
  return headings;
}
function documentUnits(document) {
  const units = [];
  for (const block of document.blocks) {
    if (block.type === "list") {
      for (const item of block.items) {
        units.push({ index: units.length, kind: "list-item", source: item.source ?? null });
      }
    } else {
      units.push({ index: units.length, kind: "block", source: block.source ?? null });
    }
  }
  return units;
}
function collectInlineLinks(inlines, links, baseStart) {
  let cursor = baseStart;
  const advance = (text) => {
    if (cursor !== null)
      cursor += text.length;
  };
  for (const node of inlines) {
    switch (node.type) {
      case "link": {
        const label = plainText(node.children);
        links.push({ label, href: node.href, sourceStart: cursor });
        advance(label);
        break;
      }
      case "text":
      case "code":
        advance(node.text);
        break;
      case "strong":
      case "em":
      case "del":
        collectInlineLinks(node.children, links, cursor);
        advance(inlineText(node.children));
        break;
      case "inline-image":
        advance(node.alt);
        break;
      case "math":
        advance(node.content);
        break;
      case "break":
        advance(" ");
        break;
    }
  }
}
function collectBlockLinks(block, links) {
  switch (block.type) {
    case "paragraph":
    case "heading":
      collectInlineLinks(block.children, links, block.source?.start ?? null);
      break;
    case "quote":
      for (const child of block.blocks)
        collectBlockLinks(child, links);
      break;
    case "list":
      for (const item of block.items) {
        for (const child of item.blocks)
          collectBlockLinks(child, links);
      }
      break;
    case "table":
      for (const cell of block.header)
        collectInlineLinks(cell.children, links, block.source?.start ?? null);
      for (const row of block.rows) {
        for (const cell of row)
          collectInlineLinks(cell.children, links, block.source?.start ?? null);
      }
      break;
    default:
      break;
  }
}
function extractLinks(document) {
  const links = [];
  for (const block of document.blocks)
    collectBlockLinks(block, links);
  return links;
}
function rangeContains(source, offset) {
  return offset >= source.start && offset <= source.end;
}
function rangeLength(source) {
  return Math.max(0, source.end - source.start);
}
function unitIndexForOffset(document, offset) {
  const units = documentUnits(document);
  let containing;
  let following;
  let previous;
  for (const unit of units) {
    if (!unit.source)
      continue;
    if (rangeContains(unit.source, offset)) {
      const length = rangeLength(unit.source);
      if (!containing || length < containing.length)
        containing = { index: unit.index, length };
    }
    if (unit.source.start >= offset && following === undefined)
      following = unit.index;
    if (unit.source.start <= offset)
      previous = unit.index;
  }
  if (containing)
    return containing.index;
  if (following !== undefined)
    return following;
  if (previous !== undefined)
    return previous;
  return units.length ? units[0].index : null;
}

// src/viewer/anchors.ts
function sameRange(a, b) {
  return a?.start === b?.start && a?.end === b?.end;
}
function createAnchorRegistry() {
  let canonical = [];
  let registrations = [];
  let nextId = 1;
  const resolveIndex = (registration) => {
    const info = registration.info();
    const source = info.source;
    const kind = info.kind;
    if (canonical.length === 0)
      return null;
    if (source) {
      const exact = canonical.find((unit) => unit.kind === kind && sameRange(unit.source, source));
      if (exact)
        return exact.index;
      const byRange = canonical.find((unit) => sameRange(unit.source, source));
      if (byRange)
        return byRange.index;
    }
    const fallback = canonical.find((unit) => unit.kind === kind);
    return fallback?.index ?? null;
  };
  const resolveUnits = () => {
    const units = [];
    const seen = new Set;
    for (const registration of registrations) {
      const index = resolveIndex(registration);
      if (index === null || seen.has(index))
        continue;
      const descriptor = canonical[index];
      if (!descriptor)
        continue;
      seen.add(index);
      units.push({
        index,
        kind: descriptor.kind,
        source: descriptor.source,
        info: registration.info,
        node: registration.node
      });
    }
    return units.sort((a, b) => a.index - b.index);
  };
  return {
    setDocument(document) {
      canonical = document ? documentUnits(document) : [];
    },
    register(info, node) {
      const registration = { id: nextId++, info, node };
      registrations.push(registration);
      return () => {
        registrations = registrations.filter((entry) => entry.id !== registration.id);
      };
    },
    units() {
      return resolveUnits();
    },
    byIndex(index) {
      return resolveUnits().find((unit) => unit.index === index);
    },
    nearestIndex(offset) {
      const units = resolveUnits().filter((unit) => unit.source !== null);
      if (units.length === 0)
        return canonical.length ? 0 : null;
      let containing;
      for (const unit of units) {
        const source = unit.source;
        if (offset >= source.start && offset <= source.end) {
          if (!containing || source.end - source.start < containing.source.end - containing.source.start) {
            containing = unit;
          }
        }
      }
      if (containing)
        return containing.index;
      let after;
      let before;
      for (const unit of units) {
        const source = unit.source;
        if (source.start >= offset && (!after || source.start < after.source.start))
          after = unit;
        if (source.end <= offset && (!before || source.end > before.source.end))
          before = unit;
      }
      if (after)
        return after.index;
      if (before)
        return before.index;
      return units[units.length - 1].index;
    },
    firstCrossing(topRow) {
      const units = resolveUnits().filter((unit) => unit.node());
      if (units.length === 0)
        return;
      const measured = units.map((unit) => {
        const node = unit.node();
        return { unit, top: node.screenY, height: Math.max(1, node.height) };
      }).sort((a, b) => a.top - b.top || a.unit.index - b.unit.index);
      const crossing = measured.find((entry) => entry.top <= topRow && entry.top + entry.height > topRow);
      if (crossing)
        return crossing.unit;
      let above;
      for (const entry of measured) {
        if (entry.top <= topRow)
          above = entry;
      }
      return (above ?? measured[0]).unit;
    },
    readingAnchor(topRow) {
      const units = resolveUnits();
      const crossing = this.firstCrossing(topRow);
      if (crossing?.source)
        return { unit: crossing, offset: crossing.source.start };
      const crossingNode = crossing?.node();
      const position = crossingNode?.screenY ?? topRow;
      const candidates = units.filter((unit) => unit.source && unit.node());
      if (candidates.length === 0)
        return;
      let best;
      let bestDistance = Infinity;
      for (const unit of candidates) {
        const distance = Math.abs(unit.node().screenY - position);
        if (distance < bestDistance) {
          best = unit;
          bestDistance = distance;
        }
      }
      return best?.source ? { unit: best, offset: best.source.start } : undefined;
    }
  };
}

// src/viewer/find.ts
import { findDocumentText } from "opentui-markdown-render";
function computeFindMatches(document, query) {
  if (!document || !query)
    return [];
  return findDocumentText(document, query);
}
function initialFindMatch(matches, topVisibleUnit) {
  if (matches.length === 0)
    return;
  if (topVisibleUnit === null)
    return matches[0];
  return matches.find((match) => match.unit >= topVisibleUnit) ?? matches[0];
}
function findMatchRef(match) {
  return match ? { unit: match.unit, start: match.start } : undefined;
}
function findIndex(matches, ref) {
  if (!ref)
    return -1;
  return matches.findIndex((match) => match.unit === ref.unit && match.start === ref.start);
}
function stepFindMatch(matches, active, direction) {
  if (matches.length === 0)
    return;
  const index = findIndex(matches, active);
  if (index === -1)
    return direction > 0 ? matches[0] : matches[matches.length - 1];
  const next = (index + direction + matches.length) % matches.length;
  return matches[next];
}
function matchSourceOffset(match) {
  if (!match)
    return;
  return (match.unitSource?.start ?? 0) + match.start;
}
function nearestFindMatch(matches, sourceOffset) {
  if (matches.length === 0)
    return { unit: 0, start: 0 };
  if (sourceOffset === undefined)
    return { unit: matches[0].unit, start: matches[0].start };
  let best = matches[0];
  let bestDistance = Infinity;
  for (const match of matches) {
    const offset = (match.unitSource?.start ?? 0) + match.start;
    const distance = Math.abs(offset - sourceOffset);
    if (distance < bestDistance) {
      best = match;
      bestDistance = distance;
    }
  }
  return { unit: best.unit, start: best.start };
}
function findBarLabel(matches, active) {
  const index = findIndex(matches, active);
  if (matches.length === 0 || index === -1)
    return "0/0";
  return `${index + 1}/${matches.length}`;
}

// src/viewer/history.ts
function createHistory() {
  return { back: [], forward: [] };
}
function pushHistory(history, entry) {
  return { back: [...history.back, entry], forward: [] };
}
function clearHistory(_history) {
  return createHistory();
}

// src/viewer/keys.ts
function resolveKeyRoute(key, state) {
  if (key.ctrl && key.shift && key.name.toLowerCase() === "c")
    return { kind: "ignore" };
  if (key.ctrl && key.name.toLowerCase() === "c")
    return { kind: "exit" };
  if (state.quitConfirm)
    return { kind: "quitConfirm" };
  if (state.themePicker)
    return { kind: "theme" };
  if (state.pathPrompt)
    return { kind: "path" };
  if (state.switcher)
    return { kind: "switcher" };
  if (state.links)
    return { kind: "links" };
  if (state.findBar)
    return { kind: "find" };
  if (state.settings)
    return { kind: "settings" };
  if (state.focus === "sidebar")
    return { kind: "sidebar" };
  return { kind: "doc" };
}
function isPrintable(text) {
  if (!text)
    return false;
  for (const char of text) {
    const code = char.codePointAt(0);
    if (code < 32 || code === 127)
      return false;
  }
  return true;
}
var namedKeys = new Set([
  "escape",
  "esc",
  "return",
  "enter",
  "tab",
  "backspace",
  "delete",
  "up",
  "down",
  "left",
  "right",
  "home",
  "end",
  "pageup",
  "pagedown",
  "insert",
  "space"
]);
function textInput(key) {
  if (key.ctrl || key.meta || key.super)
    return null;
  const name = key.name;
  if (name === "backspace")
    return { kind: "backspace" };
  if (name === "space")
    return { kind: "insert", text: " " };
  const sequence = key.sequence ?? key.raw;
  if (sequence !== undefined) {
    if (sequence === "")
      return null;
    if (isPrintable(sequence) && !sequence.startsWith("\x1B")) {
      return { kind: "insert", text: sequence };
    }
  }
  if (namedKeys.has(name))
    return null;
  if (name.length > 0 && isPrintable(name))
    return { kind: "insert", text: name };
  return null;
}
function applyTextInput(value, input) {
  if (!input)
    return value;
  if (input.kind === "insert")
    return value + input.text;
  const chars = [...value];
  chars.pop();
  return chars.join("");
}
function isCtrlP(key) {
  return Boolean(key.ctrl) && !key.shift && key.name.toLowerCase() === "p";
}
function isUpperKey(key, letter) {
  const lower = letter.toLowerCase();
  if (key.name === letter.toUpperCase())
    return true;
  if (!key.shift)
    return false;
  return key.name.toLowerCase() === lower;
}

// src/viewer/paths.ts
import path4 from "path";
function resolvePathInput(raw, options) {
  const { base, home } = options;
  let expanded = raw;
  if (expanded === "~")
    expanded = home;
  else if (expanded.startsWith("~/"))
    expanded = path4.join(home, expanded.slice(2));
  return path4.isAbsolute(expanded) ? path4.resolve(expanded) : path4.resolve(base, expanded);
}

// src/viewer/sidebar.ts
var NARROW_SIDEBAR_COLUMNS = 60;
var SIDEBAR_WIDTH_MIN = 20;
var SIDEBAR_WIDTH_MAX = 36;
function sidebarWidthFor(cols) {
  return Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, Math.floor(cols * 0.28)));
}

// src/viewer/links.ts
import { lstatSync as lstatSync2 } from "fs";
import path5 from "path";
function githubSlug(text) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s+/g, "-");
}
function sluggedHeadingKeys(headings) {
  const counts = new Map;
  return headings.map((heading) => {
    const slug = githubSlug(heading.text);
    const count = counts.get(slug) ?? 0;
    counts.set(slug, count + 1);
    return count === 0 ? slug : `${slug}-${count}`;
  });
}
function findHeadingForFragment(document, fragment) {
  const headings = extractOutline(document);
  let decoded = fragment;
  try {
    decoded = decodeURIComponent(fragment);
  } catch {
    decoded = fragment;
  }
  const keys = sluggedHeadingKeys(headings);
  for (let index = 0;index < headings.length; index++) {
    if (keys[index] === fragment || keys[index] === decoded) {
      return { index, heading: headings[index] };
    }
  }
  for (let index = 0;index < headings.length; index++) {
    if (headings[index].text === fragment || headings[index].text === decoded) {
      return { index, heading: headings[index] };
    }
  }
  return;
}
var schemePattern = /^([A-Za-z][A-Za-z0-9+.-]*):/;
function resolveLink(href, context) {
  const value = href.trim();
  if (!value)
    return { kind: "error", message: "Unsupported link", keepView: true };
  const scheme = schemePattern.exec(value);
  if (scheme) {
    const name = scheme[1].toLowerCase();
    if (name === "http" || name === "https" || name === "mailto") {
      return { kind: "external", href: value };
    }
    return { kind: "error", message: "Unsupported link", keepView: true };
  }
  if (value.startsWith("//") || path5.isAbsolute(value.split("#", 1)[0])) {
    return { kind: "error", message: "Unsupported link", keepView: true };
  }
  if (context.mode === "stdin" || !context.root || !context.notePath) {
    return { kind: "error", message: "Unsupported link", keepView: true };
  }
  const hashIndex = value.indexOf("#");
  const rawPath = hashIndex === -1 ? value : value.slice(0, hashIndex);
  const rawFragment = hashIndex === -1 ? undefined : value.slice(hashIndex + 1);
  const fragment = rawFragment !== undefined && rawFragment !== "" ? rawFragment : undefined;
  let decodedPath = rawPath;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    decodedPath = rawPath;
  }
  if (!/\.(md|markdown)$/i.test(decodedPath)) {
    return { kind: "error", message: "Unsupported link", keepView: true };
  }
  const root = path5.resolve(context.root);
  const target = path5.resolve(path5.dirname(context.notePath), decodedPath);
  const relative = path5.relative(root, target);
  if (relative === "" || relative === ".." || relative.startsWith(`..${path5.sep}`) || path5.isAbsolute(relative)) {
    return { kind: "error", message: "Link outside folder", keepView: true };
  }
  let current = root;
  const segments = relative.split(path5.sep);
  for (const segment of segments) {
    current = path5.join(current, segment);
    let stats;
    try {
      stats = lstatSync2(current);
    } catch {
      return { kind: "error", message: "Link target not found", keepView: true };
    }
    if (stats.isSymbolicLink()) {
      return { kind: "error", message: "Unsupported link", keepView: true };
    }
    if (current !== target && !stats.isDirectory()) {
      return { kind: "error", message: "Unsupported link", keepView: true };
    }
  }
  let finalStats;
  try {
    finalStats = lstatSync2(target);
  } catch {
    return { kind: "error", message: "Link target not found", keepView: true };
  }
  if (!finalStats.isFile() || finalStats.isSymbolicLink()) {
    return { kind: "error", message: "Unsupported link", keepView: true };
  }
  return { kind: "note", path: target, fragment };
}
function defaultSpawn(command, options) {
  const bun = globalThis.Bun;
  if (!bun)
    throw new Error("Bun runtime unavailable");
  return bun.spawn([...command], options);
}
function externalCommand(href, platform = process.platform) {
  if (platform === "darwin")
    return ["open", href];
  if (platform === "win32")
    return ["cmd", "/c", "start", "", href];
  return ["xdg-open", href];
}
function createExternalOpener(spawn = defaultSpawn, platform = process.platform) {
  return async (href) => {
    try {
      const child = spawn(externalCommand(href, platform), {
        detached: true,
        stdio: ["ignore", "ignore", "ignore"]
      });
      child.unref?.();
      return true;
    } catch {
      return false;
    }
  };
}

// src/files/tree.ts
function compareNames2(a, b) {
  const al = a.toLowerCase();
  const bl = b.toLowerCase();
  if (al < bl)
    return -1;
  if (al > bl)
    return 1;
  if (a < b)
    return -1;
  if (a > b)
    return 1;
  return 0;
}
function sortChildren(children) {
  return [...children].sort((a, b) => {
    if (a.kind !== b.kind)
      return a.kind === "dir" ? -1 : 1;
    return compareNames2(a.name, b.name);
  });
}
function ensureFileInTree(root, relativePath) {
  if (!relativePath)
    return root;
  const segments = relativePath.split("/").filter(Boolean);
  if (segments.length === 0)
    return root;
  const add = (node, index) => {
    const name = segments[index];
    const targetPath = segments.slice(0, index + 1).join("/");
    const isLeaf = index === segments.length - 1;
    if (!isLeaf) {
      const existing = node.children.find((child) => child.kind === "dir" && child.name === name);
      const next = existing ?? { name, path: targetPath, kind: "dir", children: [] };
      const updatedChild = add(next, index + 1);
      const others = node.children.filter((child) => !(child.kind === "dir" && child.name === name));
      return { ...node, children: sortChildren([...others, updatedChild]) };
    }
    if (node.children.some((child) => child.kind === "file" && child.path === targetPath))
      return node;
    const fileNode = { name, path: targetPath, kind: "file", children: [] };
    return { ...node, children: sortChildren([...node.children, fileNode]) };
  };
  return add(root, 0);
}
function expandAncestors(relativeFilePath) {
  const segments = relativeFilePath.split("/").filter(Boolean);
  const expanded = new Set;
  for (let index = 0;index < segments.length - 1; index++) {
    expanded.add(segments.slice(0, index + 1).join("/"));
  }
  return expanded;
}
function flattenVisibleTree(root, expanded) {
  const rows = [];
  const visit = (node, depth) => {
    for (const child of node.children) {
      if (child.kind === "dir") {
        const isExpanded = expanded.has(child.path);
        rows.push({ kind: "dir", name: child.name, path: child.path, depth, expanded: isExpanded });
        if (isExpanded)
          visit(child, depth + 1);
      } else {
        rows.push({ kind: "file", name: child.name, path: child.path, depth, expanded: false });
      }
    }
  };
  visit(root, 0);
  return rows;
}
function treeFilePaths(root) {
  const files = [];
  const visit = (node) => {
    for (const child of node.children) {
      if (child.kind === "file")
        files.push(child.path);
      else
        visit(child);
    }
  };
  visit(root);
  return files;
}

// src/files/index.ts
import { open, stat } from "fs/promises";
import path6 from "path";
import { parseDocument } from "opentui-markdown-render";
var MAX_INDEX_BYTES = 1024 * 1024;
var CHUNK_FILES = 4;
function sourceLines(text) {
  const lines = [];
  let start = 0;
  let lineNumber = 1;
  for (let index = 0;index <= text.length; index++) {
    if (index === text.length || text[index] === `
`) {
      let end = index;
      if (end > start && text[end - 1] === "\r")
        end--;
      lines.push({ line: lineNumber, text: text.slice(start, end), offset: start });
      start = index + 1;
      lineNumber++;
    }
  }
  return lines;
}
function lineNumberAt(text, offset) {
  let line = 1;
  const limit = Math.min(offset, text.length);
  for (let index = 0;index < limit; index++) {
    if (text[index] === `
`)
      line++;
  }
  return line;
}
function indexDocumentText(text) {
  const lines = sourceLines(text);
  const document = parseDocument(text);
  const headings = extractOutline(document).map((heading) => ({
    level: heading.level,
    text: heading.text,
    offset: heading.sourceStart ?? 0,
    line: lineNumberAt(text, heading.sourceStart ?? 0)
  }));
  return { headings, lines };
}
async function readUpTo(file, limit) {
  const handle = await open(file, "r");
  try {
    const buffer = Buffer.alloc(limit);
    let total = 0;
    while (total < limit) {
      const { bytesRead } = await handle.read(buffer, total, limit - total, total);
      if (bytesRead === 0)
        break;
      total += bytesRead;
    }
    return buffer.subarray(0, total);
  } finally {
    await handle.close();
  }
}

class FolderIndex {
  root;
  onUpdate;
  maxBytes;
  entries = new Map;
  files = [];
  queue = [];
  timer;
  generation = 0;
  disposed = false;
  pumping = false;
  idleWaiters = [];
  constructor(root, files = [], onUpdate = () => {}, maxBytes = MAX_INDEX_BYTES) {
    this.root = root;
    this.onUpdate = onUpdate;
    this.maxBytes = maxBytes;
    this.setFiles(files);
  }
  setFiles(files, changed) {
    this.generation++;
    const next = new Set(files);
    for (const file of [...this.entries.keys()]) {
      if (!next.has(file) || changed?.has(file))
        this.entries.delete(file);
    }
    this.files = [...files];
    this.queue = this.files.filter((file) => !this.entries.has(file));
    if (this.queue.length === 0) {
      this.notifyIdle();
      return;
    }
    this.schedule();
  }
  refresh(files, changed) {
    this.setFiles(files, changed);
  }
  get(file) {
    return this.entries.get(file);
  }
  has(file) {
    return this.entries.has(file);
  }
  snapshot() {
    return this.entries;
  }
  schedule() {
    if (this.disposed || this.timer !== undefined || this.pumping)
      return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.pump();
    }, 0);
  }
  async pump() {
    if (this.disposed || this.pumping)
      return;
    this.pumping = true;
    const gen = this.generation;
    try {
      while (!this.disposed && gen === this.generation && this.queue.length > 0) {
        const batch = this.queue.splice(0, CHUNK_FILES);
        for (const file of batch) {
          if (this.disposed || gen !== this.generation)
            break;
          const entry = await this.indexFile(file);
          if (this.disposed || gen !== this.generation)
            break;
          this.entries.set(file, entry);
          this.onUpdate();
        }
        this.notifyIdle();
      }
    } finally {
      this.pumping = false;
      if (!this.disposed && this.queue.length > 0)
        this.schedule();
      this.notifyIdle();
    }
  }
  async indexFile(file) {
    const absolute = path6.join(this.root, file);
    try {
      const info = await stat(absolute);
      if (info.size > this.maxBytes) {
        return { path: file, headings: [], lines: [], indexed: true, oversized: true };
      }
      const bytes = await readUpTo(absolute, this.maxBytes);
      const text = new TextDecoder("utf-8").decode(bytes);
      const indexed = indexDocumentText(text);
      return {
        path: file,
        headings: indexed.headings,
        lines: indexed.lines,
        indexed: true,
        oversized: false
      };
    } catch {
      return { path: file, headings: [], lines: [], indexed: true, oversized: false };
    }
  }
  notifyIdle() {
    if (this.queue.length > 0)
      return;
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const resolve of waiters)
      resolve();
  }
  waitForIdle() {
    if (this.queue.length === 0 && !this.pumping || this.disposed)
      return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }
  dispose() {
    this.disposed = true;
    this.generation++;
    if (this.timer !== undefined)
      clearTimeout(this.timer);
    this.timer = undefined;
    this.queue = [];
    this.notifyIdle();
  }
}

// src/files/watch.ts
import { watch as fsWatch } from "fs";
var defaultWatchFactory = (target, options, listener) => fsWatch(target, options, listener);

class FolderWatcher {
  debounceMs;
  pollIntervalMs;
  watchFactory;
  onChange;
  onFallback;
  watchers = new Map;
  targets = [];
  debounceTimer;
  pollTimer;
  disposed = false;
  polling = false;
  generation = 0;
  constructor(options) {
    this.debounceMs = options.debounceMs ?? 150;
    this.pollIntervalMs = options.pollIntervalMs ?? 1500;
    this.watchFactory = options.watchFactory ?? defaultWatchFactory;
    this.onChange = options.onChange;
    this.onFallback = options.onFallback;
  }
  setTargets(directories, notePath) {
    if (this.disposed)
      return;
    const wanted = new Set(directories);
    if (notePath)
      wanted.add(notePath);
    const sorted = [...wanted].sort();
    if (this.polling) {
      this.targets = sorted;
      return;
    }
    if (sorted.length === this.targets.length && sorted.every((value, index) => value === this.targets[index]))
      return;
    for (const [target, watcher] of this.watchers) {
      if (wanted.has(target))
        continue;
      try {
        watcher.close();
      } catch {}
      this.watchers.delete(target);
    }
    this.targets = sorted;
    for (const target of sorted) {
      if (this.watchers.has(target))
        continue;
      try {
        const watcher = this.watchFactory(target, { persistent: false }, () => this.schedule("watch"));
        watcher.on?.("error", (error) => {
          this.fail(error instanceof Error ? error.message : String(error));
        });
        this.watchers.set(target, watcher);
      } catch (error) {
        this.fail(error instanceof Error ? error.message : String(error));
        return;
      }
    }
  }
  fail(reason) {
    if (this.disposed || this.polling)
      return;
    this.polling = true;
    this.onFallback?.(reason);
    for (const watcher of this.watchers.values()) {
      try {
        watcher.close();
      } catch {}
    }
    this.watchers.clear();
    this.startPolling();
  }
  startPolling() {
    if (this.pollTimer !== undefined || this.disposed)
      return;
    this.pollTimer = setInterval(() => {
      if (this.disposed)
        return;
      this.onChange("poll");
    }, this.pollIntervalMs);
    if (typeof this.pollTimer === "object" && "unref" in this.pollTimer) {
      this.pollTimer.unref();
    }
  }
  schedule(source) {
    if (this.disposed)
      return;
    const generation = this.generation;
    if (source === "poll") {
      this.onChange("poll");
      return;
    }
    if (this.debounceTimer !== undefined)
      clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      if (this.disposed || generation !== this.generation)
        return;
      this.onChange("watch");
    }, this.debounceMs);
  }
  dispose() {
    this.disposed = true;
    this.generation++;
    if (this.debounceTimer !== undefined)
      clearTimeout(this.debounceTimer);
    if (this.pollTimer !== undefined)
      clearInterval(this.pollTimer);
    this.debounceTimer = undefined;
    this.pollTimer = undefined;
    for (const watcher of this.watchers.values()) {
      try {
        watcher.close();
      } catch {}
    }
    this.watchers.clear();
  }
}

// src/viewer/switcher.ts
var SWITCHER_RESULT_CAP = 100;
var SWITCHER_RECENTS_CAP = 10;
function stripMarkdownExtension(relativePath) {
  return relativePath.replace(/\.(md|markdown)$/i, "");
}
function pathKey(relativePath) {
  return relativePath.replaceAll("\\", "/");
}
function compareText(a, b) {
  if (a < b)
    return -1;
  if (a > b)
    return 1;
  return 0;
}
function searchSwitcher(options) {
  const cap = options.cap ?? SWITCHER_RESULT_CAP;
  const query = options.query;
  if (query === "") {
    if (options.stdin) {
      return { results: [], truncated: false, notice: "No recent notes" };
    }
    const seen = new Set;
    const discovered = new Set(options.files.map(pathKey));
    const results = [];
    for (const recent of options.recents) {
      const key = pathKey(recent);
      if (key === options.currentPath || seen.has(key))
        continue;
      seen.add(key);
      if (!discovered.has(key))
        continue;
      results.push({
        kind: "note",
        path: key,
        relativePath: key,
        label: stripMarkdownExtension(key),
        offset: 0
      });
      if (results.length >= SWITCHER_RECENTS_CAP)
        break;
    }
    return { results, truncated: false, ...results.length === 0 ? { notice: "No recent notes" } : {} };
  }
  const needle = query.toLowerCase();
  const matches = (text) => text.toLowerCase().includes(needle);
  const all = [];
  if (!options.stdin) {
    const notePaths = [...options.files].map(pathKey).sort(compareText);
    for (const relativePath of notePaths) {
      const withoutExtension = stripMarkdownExtension(relativePath);
      if (!matches(relativePath) && !matches(withoutExtension))
        continue;
      all.push({
        kind: "note",
        path: relativePath,
        relativePath,
        label: withoutExtension,
        offset: 0
      });
    }
  }
  const pushHeading = (path, relativePath, heading) => {
    if (!matches(heading.text))
      return;
    all.push({
      kind: "heading",
      path,
      relativePath,
      label: heading.text,
      line: heading.line,
      offset: heading.offset,
      level: heading.level
    });
  };
  const pushLine = (path, relativePath, line) => {
    if (!line.text)
      return;
    if (!matches(line.text))
      return;
    all.push({
      kind: "line",
      path,
      relativePath,
      label: line.text.trim(),
      line: line.line,
      offset: line.offset
    });
  };
  if (options.stdin) {
    for (const heading of [...options.stdin.headings].sort((a, b) => a.offset - b.offset)) {
      pushHeading(null, "stdin", heading);
    }
    for (const line of [...options.stdin.lines].sort((a, b) => a.offset - b.offset)) {
      pushLine(null, "stdin", line);
    }
  } else {
    const prepared = [...options.files].map(pathKey).sort(compareText).map((relativePath) => ({
      relativePath,
      entry: options.index(relativePath)
    }));
    for (const { relativePath, entry } of prepared) {
      if (!entry)
        continue;
      for (const heading of entry.headings)
        pushHeading(relativePath, relativePath, heading);
    }
    for (const { relativePath, entry } of prepared) {
      if (!entry)
        continue;
      for (const line of entry.lines)
        pushLine(relativePath, relativePath, line);
    }
  }
  if (all.length > cap) {
    return {
      results: all.slice(0, cap),
      truncated: true,
      notice: "Showing first 100 results \u2014 refine query"
    };
  }
  return { results: all, truncated: false };
}
function notePreview(content) {
  const lines = content.split(/\r?\n/);
  const head = lines.slice(0, 20).join(`
`);
  return head.slice(0, 2000);
}
function snippetPreview(content, targetLine, radius = 3) {
  const lines = content.split(/\r?\n/);
  const index = Math.max(0, Math.min(lines.length - 1, targetLine - 1));
  const start = Math.max(0, index - radius);
  const end = Math.min(lines.length, index + radius + 1);
  const snippet = [];
  for (let cursor = start;cursor < end; cursor++) {
    snippet.push({ number: cursor + 1, text: lines[cursor] ?? "", match: cursor === index });
  }
  return snippet;
}
function formatSwitcherPreview(preview) {
  if (typeof preview === "string")
    return preview;
  return preview.map((line) => `${line.match ? ">" : " "} ${String(line.number).padStart(4)} ${line.text}`).join(`
`);
}
function stdinIndex(content) {
  return indexDocumentText(content);
}

// src/viewer/components/SidePanel.tsx
import { createComponent as _$createComponent } from "@opentui/solid";
import { effect as _$effect } from "@opentui/solid";
import { createTextNode as _$createTextNode } from "@opentui/solid";
import { insertNode as _$insertNode } from "@opentui/solid";
import { insert as _$insert } from "@opentui/solid";
import { memo as _$memo } from "@opentui/solid";
import { setProp as _$setProp } from "@opentui/solid";
import { createElement as _$createElement } from "@opentui/solid";
import { For, Show } from "solid-js";
function SidePanel(props) {
  return (() => {
    var _el$ = _$createElement("box"), _el$2 = _$createElement("box"), _el$3 = _$createElement("box"), _el$4 = _$createElement("text"), _el$5 = _$createElement("text"), _el$7 = _$createElement("text");
    _$insertNode(_el$, _el$2);
    _$setProp(_el$, "height", "100%");
    _$setProp(_el$, "flexDirection", "column");
    _$setProp(_el$, "flexShrink", 0);
    _$setProp(_el$, "border", ["right"]);
    _$insertNode(_el$2, _el$3);
    _$setProp(_el$2, "flexDirection", "column");
    _$setProp(_el$2, "flexShrink", 0);
    _$insertNode(_el$3, _el$4);
    _$insertNode(_el$3, _el$5);
    _$insertNode(_el$3, _el$7);
    _$setProp(_el$3, "flexDirection", "row");
    _$setProp(_el$3, "height", 1);
    _$setProp(_el$3, "flexShrink", 0);
    _$setProp(_el$3, "paddingLeft", 1);
    _$setProp(_el$3, "paddingRight", 1);
    _$setProp(_el$4, "onMouseDown", () => props.onTab("files"));
    _$insert(_el$4, () => props.tab === "files" ? "\u25CF Files" : "Files");
    _$insertNode(_el$5, _$createTextNode(` \u2502 `));
    _$setProp(_el$7, "onMouseDown", () => props.onTab("outline"));
    _$insert(_el$7, () => props.tab === "outline" ? "\u25CF Outline" : "Outline");
    _$insert(_el$2, _$createComponent(Show, {
      get when() {
        return props.truncated;
      },
      get children() {
        var _el$8 = _$createElement("box"), _el$9 = _$createElement("text");
        _$insertNode(_el$8, _el$9);
        _$setProp(_el$8, "height", 1);
        _$setProp(_el$8, "flexShrink", 0);
        _$setProp(_el$8, "paddingLeft", 1);
        _$setProp(_el$8, "paddingRight", 1);
        _$insertNode(_el$9, _$createTextNode(`truncated`));
        _$effect((_$p) => _$setProp(_el$9, "fg", props.theme.text.feedback.warning, _$p));
        return _el$8;
      }
    }), null);
    _$insert(_el$, _$createComponent(Show, {
      get when() {
        return props.tab === "files";
      },
      get children() {
        return _$createComponent(Show, {
          get when() {
            return !props.stdin;
          },
          get fallback() {
            return (() => {
              var _el$12 = _$createElement("box"), _el$13 = _$createElement("text");
              _$insertNode(_el$12, _el$13);
              _$setProp(_el$12, "paddingLeft", 1);
              _$setProp(_el$12, "paddingTop", 1);
              _$insertNode(_el$13, _$createTextNode(`No folder open (stdin)`));
              _$effect((_$p) => _$setProp(_el$13, "fg", props.theme.text.muted, _$p));
              return _el$12;
            })();
          },
          get children() {
            return _$createComponent(Show, {
              get when() {
                return props.rows.length > 0;
              },
              get fallback() {
                return (() => {
                  var _el$15 = _$createElement("box"), _el$16 = _$createElement("text");
                  _$insertNode(_el$15, _el$16);
                  _$setProp(_el$15, "paddingLeft", 1);
                  _$setProp(_el$15, "paddingTop", 1);
                  _$insertNode(_el$16, _$createTextNode(`No Markdown files`));
                  _$effect((_$p) => _$setProp(_el$16, "fg", props.theme.text.muted, _$p));
                  return _el$15;
                })();
              },
              get children() {
                var _el$1 = _$createElement("box");
                _$setProp(_el$1, "flexDirection", "column");
                _$setProp(_el$1, "flexGrow", 1);
                _$setProp(_el$1, "paddingTop", 1);
                _$insert(_el$1, _$createComponent(For, {
                  get each() {
                    return props.rows;
                  },
                  children: (row) => {
                    const selected = () => props.treeSelected === row.path;
                    const open = () => props.openFile === row.path;
                    return (() => {
                      var _el$18 = _$createElement("text");
                      _$setProp(_el$18, "onMouseDown", () => props.onRowClick(row));
                      _$insert(_el$18, () => `${selected() ? "\u276F " : "  "}${"  ".repeat(row.depth)}${row.kind === "dir" ? row.expanded ? "\u25BE " : "\u25B8 " : "  "}${row.name}`);
                      _$effect((_$p) => _$setProp(_el$18, "fg", selected() || open() ? props.theme.accent : props.theme.text.base, _$p));
                      return _el$18;
                    })();
                  }
                }));
                return _el$1;
              }
            });
          }
        });
      }
    }), null);
    _$insert(_el$, _$createComponent(Show, {
      get when() {
        return props.tab === "outline";
      },
      get children() {
        return _$createComponent(Show, {
          get when() {
            return props.outline.length > 0;
          },
          get fallback() {
            return (() => {
              var _el$19 = _$createElement("box"), _el$20 = _$createElement("text");
              _$insertNode(_el$19, _el$20);
              _$setProp(_el$19, "paddingLeft", 1);
              _$setProp(_el$19, "paddingTop", 1);
              _$insertNode(_el$20, _$createTextNode(`No headings`));
              _$effect((_$p) => _$setProp(_el$20, "fg", props.theme.text.muted, _$p));
              return _el$19;
            })();
          },
          get children() {
            var _el$10 = _$createElement("box");
            _$setProp(_el$10, "flexDirection", "column");
            _$setProp(_el$10, "flexGrow", 1);
            _$setProp(_el$10, "paddingTop", 1);
            _$insert(_el$10, _$createComponent(For, {
              get each() {
                return props.outline;
              },
              children: (heading, index) => {
                const selected = () => props.outlineSelected === index();
                const current = () => props.currentHeading === index();
                return (() => {
                  var _el$22 = _$createElement("text");
                  _$setProp(_el$22, "onMouseDown", () => props.onOutlineClick(index()));
                  _$insert(_el$22, () => `${selected() ? "\u276F " : "  "}${"  ".repeat(heading.level - 1)}${heading.text}`);
                  _$effect((_$p) => _$setProp(_el$22, "fg", selected() ? props.theme.accent : current() ? props.theme.markdown.heading : props.theme.text.base, _$p));
                  return _el$22;
                })();
              }
            }), null);
            _$insert(_el$10, _$createComponent(Show, {
              get when() {
                return _$memo(() => props.outlineSelected < 0)() && props.currentHeading === null;
              },
              get children() {
                var _el$11 = _$createElement("box");
                _$setProp(_el$11, "height", 0);
                return _el$11;
              }
            }), null);
            return _el$10;
          }
        });
      }
    }), null);
    _$effect((_p$) => {
      var _v$ = props.width, _v$2 = props.theme.border.base, _v$3 = props.theme.background.base, _v$4 = props.tab === "files" ? props.theme.accent : props.theme.text.muted, _v$5 = props.theme.text.muted, _v$6 = props.tab === "outline" ? props.theme.accent : props.theme.text.muted;
      _v$ !== _p$.e && (_p$.e = _$setProp(_el$, "width", _v$, _p$.e));
      _v$2 !== _p$.t && (_p$.t = _$setProp(_el$, "borderColor", _v$2, _p$.t));
      _v$3 !== _p$.a && (_p$.a = _$setProp(_el$, "backgroundColor", _v$3, _p$.a));
      _v$4 !== _p$.o && (_p$.o = _$setProp(_el$4, "fg", _v$4, _p$.o));
      _v$5 !== _p$.i && (_p$.i = _$setProp(_el$5, "fg", _v$5, _p$.i));
      _v$6 !== _p$.n && (_p$.n = _$setProp(_el$7, "fg", _v$6, _p$.n));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined,
      o: undefined,
      i: undefined,
      n: undefined
    });
    return _el$;
  })();
}

// src/viewer/components/QuickSwitcher.tsx
import { createComponent as _$createComponent2 } from "@opentui/solid";
import { effect as _$effect2 } from "@opentui/solid";
import { insert as _$insert2 } from "@opentui/solid";
import { createTextNode as _$createTextNode2 } from "@opentui/solid";
import { insertNode as _$insertNode2 } from "@opentui/solid";
import { setProp as _$setProp2 } from "@opentui/solid";
import { createElement as _$createElement2 } from "@opentui/solid";
import { For as For2, Show as Show2 } from "solid-js";
function QuickSwitcher(props) {
  const width = () => Math.max(20, props.cols);
  const height = () => Math.max(5, props.rows);
  const listHeight = () => Math.max(1, height() - 5);
  return (() => {
    var _el$ = _$createElement2("box"), _el$2 = _$createElement2("box"), _el$3 = _$createElement2("text"), _el$5 = _$createElement2("text"), _el$7 = _$createElement2("box"), _el$8 = _$createElement2("box"), _el$10 = _$createElement2("text");
    _$insertNode2(_el$, _el$2);
    _$insertNode2(_el$, _el$7);
    _$insertNode2(_el$, _el$10);
    _$setProp2(_el$, "position", "absolute");
    _$setProp2(_el$, "left", 0);
    _$setProp2(_el$, "top", 0);
    _$setProp2(_el$, "zIndex", 60);
    _$setProp2(_el$, "border", true);
    _$setProp2(_el$, "flexDirection", "column");
    _$setProp2(_el$, "paddingLeft", 1);
    _$setProp2(_el$, "paddingRight", 1);
    _$insertNode2(_el$2, _el$3);
    _$insertNode2(_el$2, _el$5);
    _$setProp2(_el$2, "flexDirection", "row");
    _$setProp2(_el$2, "height", 1);
    _$setProp2(_el$2, "flexShrink", 0);
    _$insertNode2(_el$3, _$createTextNode2(`Quick switcher `));
    _$insert2(_el$5, () => `> ${props.query}`);
    _$insert2(_el$, _$createComponent2(Show2, {
      get when() {
        return props.notice;
      },
      get children() {
        var _el$6 = _$createElement2("text");
        _$insert2(_el$6, () => props.notice);
        _$effect2((_$p) => _$setProp2(_el$6, "fg", props.theme.text.feedback.warning, _$p));
        return _el$6;
      }
    }), _el$7);
    _$insertNode2(_el$7, _el$8);
    _$setProp2(_el$7, "flexDirection", "row");
    _$setProp2(_el$7, "flexGrow", 1);
    _$setProp2(_el$8, "flexDirection", "column");
    _$insert2(_el$8, _$createComponent2(Show2, {
      get when() {
        return props.results.length > 0;
      },
      get fallback() {
        return (() => {
          var _el$12 = _$createElement2("text");
          _$insertNode2(_el$12, _$createTextNode2(`No matches`));
          _$effect2((_$p) => _$setProp2(_el$12, "fg", props.theme.text.muted, _$p));
          return _el$12;
        })();
      },
      get children() {
        return _$createComponent2(For2, {
          get each() {
            return props.results;
          },
          children: (result, index) => {
            const isSelected = () => index() === props.selected;
            return (() => {
              var _el$14 = _$createElement2("text");
              _$setProp2(_el$14, "onMouseDown", () => {
                props.onSelect(index());
                props.onOpen(index());
              });
              _$insert2(_el$14, () => `${isSelected() ? "\u276F " : "  "}${result.kind}: ${result.label}  ${result.relativePath}${result.line ? `:${result.line}` : ""}`);
              _$effect2((_$p) => _$setProp2(_el$14, "fg", isSelected() ? props.theme.accent : props.theme.text.base, _$p));
              return _el$14;
            })();
          }
        });
      }
    }));
    _$insert2(_el$7, _$createComponent2(Show2, {
      get when() {
        return props.cols >= 80;
      },
      get children() {
        var _el$9 = _$createElement2("box"), _el$0 = _$createElement2("text");
        _$insertNode2(_el$9, _el$0);
        _$setProp2(_el$9, "flexDirection", "column");
        _$setProp2(_el$9, "flexGrow", 1);
        _$setProp2(_el$9, "border", ["left"]);
        _$setProp2(_el$9, "paddingLeft", 1);
        _$setProp2(_el$9, "overflow", "hidden");
        _$insertNode2(_el$0, _$createTextNode2(`Preview`));
        _$insert2(_el$9, _$createComponent2(For2, {
          get each() {
            return (props.preview ?? "Loading preview\u2026").split(`
`).slice(0, Math.max(1, listHeight() - 1));
          },
          children: (line) => (() => {
            var _el$15 = _$createElement2("text");
            _$insert2(_el$15, line);
            _$effect2((_$p) => _$setProp2(_el$15, "fg", line.startsWith(">") ? props.theme.accent : props.theme.text.base, _$p));
            return _el$15;
          })()
        }), null);
        _$effect2((_p$) => {
          var _v$ = props.theme.border.base, _v$2 = props.theme.text.muted;
          _v$ !== _p$.e && (_p$.e = _$setProp2(_el$9, "borderColor", _v$, _p$.e));
          _v$2 !== _p$.t && (_p$.t = _$setProp2(_el$0, "fg", _v$2, _p$.t));
          return _p$;
        }, {
          e: undefined,
          t: undefined
        });
        return _el$9;
      }
    }), null);
    _$insertNode2(_el$10, _$createTextNode2(`Enter: open Up/Down: select Esc: close`));
    _$effect2((_p$) => {
      var _v$3 = width(), _v$4 = height(), _v$5 = props.theme.accent, _v$6 = props.theme.background.base, _v$7 = props.theme.accent, _v$8 = props.theme.text.base, _v$9 = listHeight(), _v$0 = props.cols >= 80 ? Math.floor((width() - 4) * 0.55) : "100%", _v$1 = props.theme.text.muted;
      _v$3 !== _p$.e && (_p$.e = _$setProp2(_el$, "width", _v$3, _p$.e));
      _v$4 !== _p$.t && (_p$.t = _$setProp2(_el$, "height", _v$4, _p$.t));
      _v$5 !== _p$.a && (_p$.a = _$setProp2(_el$, "borderColor", _v$5, _p$.a));
      _v$6 !== _p$.o && (_p$.o = _$setProp2(_el$, "backgroundColor", _v$6, _p$.o));
      _v$7 !== _p$.i && (_p$.i = _$setProp2(_el$3, "fg", _v$7, _p$.i));
      _v$8 !== _p$.n && (_p$.n = _$setProp2(_el$5, "fg", _v$8, _p$.n));
      _v$9 !== _p$.s && (_p$.s = _$setProp2(_el$7, "height", _v$9, _p$.s));
      _v$0 !== _p$.h && (_p$.h = _$setProp2(_el$8, "width", _v$0, _p$.h));
      _v$1 !== _p$.r && (_p$.r = _$setProp2(_el$10, "fg", _v$1, _p$.r));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined,
      o: undefined,
      i: undefined,
      n: undefined,
      s: undefined,
      h: undefined,
      r: undefined
    });
    return _el$;
  })();
}

// src/viewer/components/ThemePicker.tsx
import { effect as _$effect3 } from "@opentui/solid";
import { insert as _$insert3 } from "@opentui/solid";
import { createComponent as _$createComponent3 } from "@opentui/solid";
import { createTextNode as _$createTextNode3 } from "@opentui/solid";
import { insertNode as _$insertNode3 } from "@opentui/solid";
import { setProp as _$setProp3 } from "@opentui/solid";
import { createElement as _$createElement3 } from "@opentui/solid";
import { For as For3, Show as Show3 } from "solid-js";
function ThemePicker(props) {
  const width = () => Math.min(Math.max(20, props.cols - 4), 60);
  const height = () => Math.min(Math.max(6, props.rows - 2), 18);
  const left = () => Math.max(0, Math.floor((props.cols - width()) / 2));
  const top = () => Math.max(0, Math.floor((Math.max(1, props.rows - 1) - height()) / 2));
  const visibleCount = () => Math.max(1, height() - 5);
  const windowStart = () => {
    const center = Math.max(0, props.selected - Math.floor(visibleCount() / 2));
    const maxStart = Math.max(0, props.items.length - visibleCount());
    return Math.min(center, maxStart);
  };
  const visibleItems = () => {
    const start = windowStart();
    return props.items.slice(start, start + visibleCount());
  };
  const listWidth = () => Math.max(10, Math.min(22, width() - 4));
  return (() => {
    var _el$ = _$createElement3("box"), _el$2 = _$createElement3("text"), _el$4 = _$createElement3("box"), _el$5 = _$createElement3("box"), _el$6 = _$createElement3("box"), _el$7 = _$createElement3("text"), _el$8 = _$createElement3("text"), _el$0 = _$createElement3("text"), _el$10 = _$createElement3("text"), _el$12 = _$createElement3("text"), _el$18 = _$createElement3("text");
    _$insertNode3(_el$, _el$2);
    _$insertNode3(_el$, _el$4);
    _$insertNode3(_el$, _el$18);
    _$setProp3(_el$, "position", "absolute");
    _$setProp3(_el$, "zIndex", 65);
    _$setProp3(_el$, "border", true);
    _$setProp3(_el$, "flexDirection", "column");
    _$setProp3(_el$, "paddingLeft", 1);
    _$setProp3(_el$, "paddingRight", 1);
    _$insertNode3(_el$2, _$createTextNode3(`Themes \u2014 Enter: apply Esc: cancel`));
    _$insertNode3(_el$4, _el$5);
    _$insertNode3(_el$4, _el$6);
    _$setProp3(_el$4, "flexDirection", "row");
    _$setProp3(_el$4, "flexGrow", 1);
    _$setProp3(_el$5, "flexDirection", "column");
    _$insert3(_el$5, _$createComponent3(For3, {
      get each() {
        return visibleItems();
      },
      children: (name) => {
        const index = () => props.items.indexOf(name);
        const selected = () => index() === props.selected;
        return (() => {
          var _el$19 = _$createElement3("text");
          _$insert3(_el$19, () => `${selected() ? "\u276F " : "  "}${name === "auto" ? "Auto" : name}`);
          _$effect3((_$p) => _$setProp3(_el$19, "fg", selected() ? props.theme.accent : props.previewTheme.text.base, _$p));
          return _el$19;
        })();
      }
    }));
    _$insertNode3(_el$6, _el$7);
    _$insertNode3(_el$6, _el$8);
    _$insertNode3(_el$6, _el$0);
    _$insertNode3(_el$6, _el$10);
    _$insertNode3(_el$6, _el$12);
    _$setProp3(_el$6, "flexDirection", "column");
    _$setProp3(_el$6, "flexGrow", 1);
    _$setProp3(_el$6, "border", ["left"]);
    _$setProp3(_el$6, "paddingLeft", 1);
    _$insert3(_el$7, () => `Preview: ${props.previewName}`);
    _$insertNode3(_el$8, _$createTextNode3(`Heading`));
    _$insertNode3(_el$0, _$createTextNode3(`Body text`));
    _$insertNode3(_el$10, _$createTextNode3(`Link`));
    _$insertNode3(_el$12, _$createTextNode3(`Code`));
    _$insert3(_el$6, _$createComponent3(Show3, {
      get when() {
        return height() > 8;
      },
      get children() {
        return [(() => {
          var _el$14 = _$createElement3("text");
          _$insertNode3(_el$14, _$createTextNode3(`Quote`));
          _$effect3((_$p) => _$setProp3(_el$14, "fg", props.previewTheme.markdown.blockQuote, _$p));
          return _el$14;
        })(), (() => {
          var _el$16 = _$createElement3("text");
          _$insertNode3(_el$16, _$createTextNode3(`List item`));
          _$effect3((_$p) => _$setProp3(_el$16, "fg", props.previewTheme.markdown.listItem, _$p));
          return _el$16;
        })()];
      }
    }), null);
    _$insert3(_el$18, () => `${props.selected + 1}/${props.items.length}  Up/Down: preview`);
    _$effect3((_p$) => {
      var _v$ = left(), _v$2 = top(), _v$3 = width(), _v$4 = height(), _v$5 = props.theme.accent, _v$6 = props.previewTheme.background.base, _v$7 = props.theme.accent, _v$8 = listWidth(), _v$9 = props.previewTheme.border.base, _v$0 = props.previewTheme.text.muted, _v$1 = props.previewTheme.markdown.heading, _v$10 = props.previewTheme.markdown.text, _v$11 = props.previewTheme.markdown.link, _v$12 = props.previewTheme.markdown.code, _v$13 = props.theme.text.muted;
      _v$ !== _p$.e && (_p$.e = _$setProp3(_el$, "left", _v$, _p$.e));
      _v$2 !== _p$.t && (_p$.t = _$setProp3(_el$, "top", _v$2, _p$.t));
      _v$3 !== _p$.a && (_p$.a = _$setProp3(_el$, "width", _v$3, _p$.a));
      _v$4 !== _p$.o && (_p$.o = _$setProp3(_el$, "height", _v$4, _p$.o));
      _v$5 !== _p$.i && (_p$.i = _$setProp3(_el$, "borderColor", _v$5, _p$.i));
      _v$6 !== _p$.n && (_p$.n = _$setProp3(_el$, "backgroundColor", _v$6, _p$.n));
      _v$7 !== _p$.s && (_p$.s = _$setProp3(_el$2, "fg", _v$7, _p$.s));
      _v$8 !== _p$.h && (_p$.h = _$setProp3(_el$5, "width", _v$8, _p$.h));
      _v$9 !== _p$.r && (_p$.r = _$setProp3(_el$6, "borderColor", _v$9, _p$.r));
      _v$0 !== _p$.d && (_p$.d = _$setProp3(_el$7, "fg", _v$0, _p$.d));
      _v$1 !== _p$.l && (_p$.l = _$setProp3(_el$8, "fg", _v$1, _p$.l));
      _v$10 !== _p$.u && (_p$.u = _$setProp3(_el$0, "fg", _v$10, _p$.u));
      _v$11 !== _p$.c && (_p$.c = _$setProp3(_el$10, "fg", _v$11, _p$.c));
      _v$12 !== _p$.w && (_p$.w = _$setProp3(_el$12, "fg", _v$12, _p$.w));
      _v$13 !== _p$.m && (_p$.m = _$setProp3(_el$18, "fg", _v$13, _p$.m));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined,
      o: undefined,
      i: undefined,
      n: undefined,
      s: undefined,
      h: undefined,
      r: undefined,
      d: undefined,
      l: undefined,
      u: undefined,
      c: undefined,
      w: undefined,
      m: undefined
    });
    return _el$;
  })();
}

// src/viewer/components/FindBar.tsx
import { effect as _$effect4 } from "@opentui/solid";
import { insert as _$insert4 } from "@opentui/solid";
import { memo as _$memo2 } from "@opentui/solid";
import { createTextNode as _$createTextNode4 } from "@opentui/solid";
import { insertNode as _$insertNode4 } from "@opentui/solid";
import { setProp as _$setProp4 } from "@opentui/solid";
import { createElement as _$createElement4 } from "@opentui/solid";
function FindBar(props) {
  return (() => {
    var _el$ = _$createElement4("box"), _el$2 = _$createElement4("text"), _el$4 = _$createElement4("text"), _el$5 = _$createElement4("text");
    _$insertNode4(_el$, _el$2);
    _$insertNode4(_el$, _el$4);
    _$insertNode4(_el$, _el$5);
    _$setProp4(_el$, "height", 1);
    _$setProp4(_el$, "flexShrink", 0);
    _$setProp4(_el$, "flexDirection", "row");
    _$setProp4(_el$, "paddingLeft", 1);
    _$setProp4(_el$, "paddingRight", 1);
    _$insertNode4(_el$2, _$createTextNode4(`Find: `));
    _$insert4(_el$4, () => props.query || " ");
    _$insert4(_el$5, () => `  ${props.label}  (Enter: accept  Esc: clear)`);
    _$effect4((_p$) => {
      var _v$ = props.theme.background.base, _v$2 = props.theme.accent, _v$3 = props.theme.text.base, _v$4 = props.theme.text.muted;
      _v$ !== _p$.e && (_p$.e = _$setProp4(_el$, "backgroundColor", _v$, _p$.e));
      _v$2 !== _p$.t && (_p$.t = _$setProp4(_el$2, "fg", _v$2, _p$.t));
      _v$3 !== _p$.a && (_p$.a = _$setProp4(_el$4, "fg", _v$3, _p$.a));
      _v$4 !== _p$.o && (_p$.o = _$setProp4(_el$5, "fg", _v$4, _p$.o));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined,
      o: undefined
    });
    return _el$;
  })();
}

// src/viewer/components/LinkPicker.tsx
import { effect as _$effect5 } from "@opentui/solid";
import { insert as _$insert5 } from "@opentui/solid";
import { createComponent as _$createComponent4 } from "@opentui/solid";
import { createTextNode as _$createTextNode5 } from "@opentui/solid";
import { insertNode as _$insertNode5 } from "@opentui/solid";
import { setProp as _$setProp5 } from "@opentui/solid";
import { createElement as _$createElement5 } from "@opentui/solid";
import { For as For4, Show as Show4 } from "solid-js";
function LinkPicker(props) {
  const width = () => Math.min(Math.max(24, props.cols - 4), 76);
  const height = () => Math.min(Math.max(6, props.rows - 3), 20);
  const left = () => Math.max(0, Math.floor((props.cols - width()) / 2));
  const top = () => Math.max(0, Math.floor((Math.max(1, props.rows - 1) - height()) / 2));
  return (() => {
    var _el$ = _$createElement5("box"), _el$2 = _$createElement5("text");
    _$insertNode5(_el$, _el$2);
    _$setProp5(_el$, "position", "absolute");
    _$setProp5(_el$, "zIndex", 62);
    _$setProp5(_el$, "border", true);
    _$setProp5(_el$, "flexDirection", "column");
    _$setProp5(_el$, "paddingLeft", 1);
    _$setProp5(_el$, "paddingRight", 1);
    _$insertNode5(_el$2, _$createTextNode5(`Links \u2014 Enter: open Esc: close`));
    _$insert5(_el$, _$createComponent4(Show4, {
      get when() {
        return props.links.length > 0;
      },
      get fallback() {
        return (() => {
          var _el$4 = _$createElement5("text");
          _$insertNode5(_el$4, _$createTextNode5(`No links in this note`));
          _$effect5((_$p) => _$setProp5(_el$4, "fg", props.theme.text.muted, _$p));
          return _el$4;
        })();
      },
      get children() {
        return _$createComponent4(For4, {
          get each() {
            return props.links;
          },
          children: (link, index) => {
            const selected = () => index() === props.selected;
            const quick = () => index() < 9 ? `${index() + 1} ` : "  ";
            return (() => {
              var _el$6 = _$createElement5("text");
              _$setProp5(_el$6, "onMouseDown", () => {
                props.onSelect(index());
                props.onOpen(index());
              });
              _$insert5(_el$6, () => `${selected() ? "\u276F " : "  "}${quick()}${link.label || link.href} \u2192 ${link.href}`);
              _$effect5((_$p) => _$setProp5(_el$6, "fg", selected() ? props.theme.accent : props.theme.text.base, _$p));
              return _el$6;
            })();
          }
        });
      }
    }), null);
    _$effect5((_p$) => {
      var _v$ = left(), _v$2 = top(), _v$3 = width(), _v$4 = height(), _v$5 = props.theme.accent, _v$6 = props.theme.background.base, _v$7 = props.theme.accent;
      _v$ !== _p$.e && (_p$.e = _$setProp5(_el$, "left", _v$, _p$.e));
      _v$2 !== _p$.t && (_p$.t = _$setProp5(_el$, "top", _v$2, _p$.t));
      _v$3 !== _p$.a && (_p$.a = _$setProp5(_el$, "width", _v$3, _p$.a));
      _v$4 !== _p$.o && (_p$.o = _$setProp5(_el$, "height", _v$4, _p$.o));
      _v$5 !== _p$.i && (_p$.i = _$setProp5(_el$, "borderColor", _v$5, _p$.i));
      _v$6 !== _p$.n && (_p$.n = _$setProp5(_el$, "backgroundColor", _v$6, _p$.n));
      _v$7 !== _p$.s && (_p$.s = _$setProp5(_el$2, "fg", _v$7, _p$.s));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined,
      o: undefined,
      i: undefined,
      n: undefined,
      s: undefined
    });
    return _el$;
  })();
}

// src/viewer/components/PathPrompt.tsx
import { createComponent as _$createComponent5 } from "@opentui/solid";
import { effect as _$effect6 } from "@opentui/solid";
import { insert as _$insert6 } from "@opentui/solid";
import { createTextNode as _$createTextNode6 } from "@opentui/solid";
import { insertNode as _$insertNode6 } from "@opentui/solid";
import { setProp as _$setProp6 } from "@opentui/solid";
import { createElement as _$createElement6 } from "@opentui/solid";
import { Show as Show5 } from "solid-js";
function PathPrompt(props) {
  const width = () => Math.min(Math.max(24, props.cols - 4), 70);
  const left = () => Math.max(0, Math.floor((props.cols - width()) / 2));
  return (() => {
    var _el$ = _$createElement6("box"), _el$2 = _$createElement6("text"), _el$4 = _$createElement6("text");
    _$insertNode6(_el$, _el$2);
    _$insertNode6(_el$, _el$4);
    _$setProp6(_el$, "position", "absolute");
    _$setProp6(_el$, "top", 1);
    _$setProp6(_el$, "zIndex", 70);
    _$setProp6(_el$, "border", true);
    _$setProp6(_el$, "flexDirection", "column");
    _$setProp6(_el$, "paddingLeft", 1);
    _$setProp6(_el$, "paddingRight", 1);
    _$insertNode6(_el$2, _$createTextNode6(`Open folder (Enter: switch Esc: cancel)`));
    _$insert6(_el$4, () => `${props.value}\u258C`);
    _$insert6(_el$, _$createComponent5(Show5, {
      get when() {
        return props.error;
      },
      get children() {
        var _el$5 = _$createElement6("text");
        _$insert6(_el$5, () => props.error);
        _$effect6((_$p) => _$setProp6(_el$5, "fg", props.theme.text.feedback.error, _$p));
        return _el$5;
      }
    }), null);
    _$effect6((_p$) => {
      var _v$ = left(), _v$2 = width(), _v$3 = props.error ? 5 : 4, _v$4 = props.theme.accent, _v$5 = props.theme.background.base, _v$6 = props.theme.accent, _v$7 = props.theme.text.base;
      _v$ !== _p$.e && (_p$.e = _$setProp6(_el$, "left", _v$, _p$.e));
      _v$2 !== _p$.t && (_p$.t = _$setProp6(_el$, "width", _v$2, _p$.t));
      _v$3 !== _p$.a && (_p$.a = _$setProp6(_el$, "height", _v$3, _p$.a));
      _v$4 !== _p$.o && (_p$.o = _$setProp6(_el$, "borderColor", _v$4, _p$.o));
      _v$5 !== _p$.i && (_p$.i = _$setProp6(_el$, "backgroundColor", _v$5, _p$.i));
      _v$6 !== _p$.n && (_p$.n = _$setProp6(_el$2, "fg", _v$6, _p$.n));
      _v$7 !== _p$.s && (_p$.s = _$setProp6(_el$4, "fg", _v$7, _p$.s));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined,
      o: undefined,
      i: undefined,
      n: undefined,
      s: undefined
    });
    return _el$;
  })();
}

// src/viewer/app.tsx
function toPosix(value) {
  return value.replaceAll(path7.sep, "/");
}
function relativeInside(root, target) {
  const relative = path7.relative(root, target);
  if (!relative || relative === ".." || relative.startsWith(`..${path7.sep}`) || path7.isAbsolute(relative))
    return;
  return toPosix(relative);
}
function safeDiscover(root) {
  try {
    return discoverFolder(root);
  } catch {
    return {
      root,
      tree: {
        name: "",
        path: "",
        kind: "dir",
        children: []
      },
      files: [],
      directories: [],
      truncated: false,
      unreadable: 0
    };
  }
}
function UnitAnchor(props) {
  let node;
  const unregister = props.registry.register(props.info, () => node);
  onCleanup(unregister);
  return (() => {
    var _el$ = _$createElement7("box");
    _$use((element) => {
      node = element;
    }, _el$);
    _$setProp7(_el$, "width", "100%");
    _$setProp7(_el$, "flexDirection", "column");
    _$setProp7(_el$, "flexShrink", 0);
    _$insert7(_el$, () => props.children);
    return _el$;
  })();
}
function StandaloneViewer(props) {
  const renderer = props.renderer;
  const themeEnv = props.themeEnvironment ?? defaultThemeEnvironment();
  const themePreferences = listThemePreferences(themeEnv);
  const manualThemes = themePreferences.filter((name) => name !== AUTO_THEME);
  const initialConfigTheme = props.config.theme?.name;
  const initialPreference = normalizeThemePreference(initialConfigTheme, themePreferences);
  const [cols, setCols] = createSignal(Math.max(1, renderer.terminalWidth || 80));
  const [rows, setRows] = createSignal(Math.max(1, renderer.terminalHeight || 24));
  const initialMode = props.mode ?? (props.root ? "folder" : "stdin");
  const initialRoot = initialMode === "stdin" ? undefined : path7.resolve(props.root ?? props.cwd);
  const initialNotePath = initialMode === "file" && props.notePath ? path7.isAbsolute(props.notePath) ? props.notePath : path7.resolve(initialRoot ?? props.cwd, props.notePath) : undefined;
  let initialContent = props.content ?? "";
  let initialRawBytes;
  if (initialMode === "stdin") {
    initialRawBytes = Buffer.from(initialContent, "utf8");
  } else if (initialMode === "file" && initialNotePath) {
    try {
      const bytes = readFileSync2(initialNotePath);
      initialRawBytes = bytes;
      if (props.content === undefined)
        initialContent = new TextDecoder("utf-8").decode(bytes);
    } catch {
      if (props.content !== undefined)
        initialRawBytes = Buffer.from(initialContent, "utf8");
      else
        initialContent = "";
    }
  }
  const initialDiscovery = initialRoot ? safeDiscover(initialRoot) : undefined;
  const initialExplicit = initialMode === "file" && initialRoot && initialNotePath ? relativeInside(initialRoot, initialNotePath) : undefined;
  const initialExpanded = initialExplicit ? expandAncestors(initialExplicit) : new Set;
  const [sourceMode, setSourceMode] = createSignal(initialMode);
  const [root, setRoot] = createSignal(initialRoot);
  const [notePath, setNotePath] = createSignal(initialNotePath);
  const [content, setContent] = createSignal(initialContent);
  const [deleted, setDeleted] = createSignal(false);
  const [explicitRelative, setExplicitRelative] = createSignal(initialExplicit);
  const [baseDiscovery, setBaseDiscovery] = createSignal(initialDiscovery ?? {
    root: initialRoot ?? "",
    tree: {
      name: "",
      path: "",
      kind: "dir",
      children: []
    },
    files: [],
    directories: [],
    truncated: false,
    unreadable: 0
  });
  const [expandedDirs, setExpandedDirs] = createSignal(initialExpanded);
  const [treeSelected, setTreeSelected] = createSignal(initialExplicit);
  const [sidebarVisible, setSidebarVisible] = createSignal(cols() >= NARROW_SIDEBAR_COLUMNS);
  const [drawerOpen, setDrawerOpen] = createSignal(false);
  const [sidebarFocus, setSidebarFocus] = createSignal(initialMode === "folder" && cols() >= NARROW_SIDEBAR_COLUMNS ? "sidebar" : "doc");
  const [sidebarTab, setSidebarTab] = createSignal("files");
  const [outlineSelected, setOutlineSelected] = createSignal(-1);
  const [panelOpen, setPanelOpen] = createSignal(false);
  const [confirmExit, setConfirmExit] = createSignal(false);
  const [selectedSetting, setSelectedSetting] = createSignal(0);
  const [settings, setSettings] = createSignal({
    themeName: initialPreference,
    classLayout: props.config.mermaid?.classLayout ?? "builtin",
    frame: props.frame ?? props.config.frame ?? {},
    tables: props.config.tables ?? {}
  });
  const [previewPreference, setPreviewPreference] = createSignal(undefined);
  const [themePickerOpen, setThemePickerOpen] = createSignal(false);
  const [themePickerSelected, setThemePickerSelected] = createSignal(0);
  const [rendererThemeMode, setRendererThemeMode] = createSignal(renderer.themeMode ?? null);
  const [pathPromptOpen, setPathPromptOpen] = createSignal(false);
  const [pathInput, setPathInput] = createSignal("");
  const [pathError, setPathError] = createSignal(undefined);
  const [switcherOpen, setSwitcherOpen] = createSignal(false);
  const [switcherQuery, setSwitcherQuery] = createSignal("");
  const [switcherSelected, setSwitcherSelected] = createSignal(0);
  const [switcherPreview, setSwitcherPreview] = createSignal(undefined);
  const [linksOpen, setLinksOpen] = createSignal(false);
  const [linksSelected, setLinksSelected] = createSignal(0);
  const [zen, setZen] = createSignal(false);
  const [findOpen, setFindOpen] = createSignal(false);
  const [findQuery, setFindQuery] = createSignal("");
  const [findLastQuery, setFindLastQuery] = createSignal("");
  const [findActive, setFindActive] = createSignal(undefined);
  const [history, setHistory] = createSignal(createHistory());
  const [recents, setRecents] = createSignal([]);
  const [toastMessage, setToastMessage] = createSignal(undefined);
  const [copyStatus, setCopyStatus] = createSignal(undefined);
  const [position, setPosition] = createSignal("1/1");
  const [indexVersion, setIndexVersion] = createSignal(0);
  const [folderIndex, setFolderIndex] = createSignal(undefined);
  const [layoutTick, setLayoutTick] = createSignal(0);
  const openExternal = props.openExternal ?? createExternalOpener();
  let rawBytes = initialRawBytes;
  let scroll;
  let toastTimer;
  let disposed = false;
  let restoreGeneration = 0;
  let switcherPreviewSeq = 0;
  let watcher;
  let watcherRoot;
  let watcherGeneration = 0;
  let truncatedToastShown = false;
  let unreadableToastShown = false;
  const fileStats = new Map;
  let zenSaved;
  function seedFileStats(currentRoot, files) {
    for (const file of files) {
      try {
        const stats = statSync3(path7.join(currentRoot, file));
        fileStats.set(file, {
          size: stats.size,
          mtimeMs: stats.mtimeMs,
          ctimeMs: stats.ctimeMs
        });
      } catch {
        fileStats.delete(file);
      }
    }
  }
  if (initialRoot && initialDiscovery)
    seedFileStats(initialRoot, initialDiscovery.files);
  function toast(message, duration = 2500) {
    if (toastTimer !== undefined)
      clearTimeout(toastTimer);
    setToastMessage(message);
    toastTimer = setTimeout(() => {
      toastTimer = undefined;
      setToastMessage(undefined);
    }, duration);
  }
  const stopCopying = enableSelectionCopy(renderer, setCopyStatus);
  onCleanup(stopCopying);
  const graphics = useCanvasGraphics(renderer);
  const anchors = createAnchorRegistry();
  const document = createMemo(() => parseDocument2(content()));
  const outline = createMemo(() => extractOutline(document()));
  const links = createMemo(() => extractLinks(document()));
  createEffect(() => {
    anchors.setDocument(document());
  });
  const effectivePreference = () => previewPreference() ?? settings().themeName;
  const resolvedTheme = createMemo(() => resolvePreferenceTheme(effectivePreference(), rendererThemeMode(), themeEnv));
  const theme = () => resolvedTheme().theme;
  const effectiveName = () => resolvedTheme().effectiveName;
  const findMatches = createMemo(() => computeFindMatches(document(), findQuery()));
  const findLabel = createMemo(() => findBarLabel(findMatches(), findActive()));
  const findHighlight = createMemo(() => {
    const query = findQuery();
    if (!query)
      return;
    return {
      query,
      active: findActive()
    };
  });
  const showDocument = () => sourceMode() === "stdin" || notePath() !== undefined;
  const sidebarWidth = () => sidebarWidthFor(cols());
  const zenColumnWidth = () => Math.min(80, Math.max(1, cols() - 4));
  const zenLeftGutter = () => Math.floor((cols() - zenColumnWidth()) / 2);
  const statusEnabled = () => !zen() && props.config.statusline?.enabled !== false;
  const statusRows = () => {
    if (!statusEnabled())
      return 0;
    const border = props.config.statusline?.border ?? "top";
    return border === "none" ? 1 : 2;
  };
  const contentRows = () => Math.max(1, rows() - statusRows());
  const title = createMemo(() => {
    if (sourceMode() === "stdin")
      return props.title ?? "stdin";
    if (notePath())
      return path7.basename(notePath());
    if (root())
      return path7.basename(root()) || root();
    return props.title ?? "stdin";
  });
  const assetBase = () => notePath() ? path7.dirname(notePath()) : root() ?? props.assetBase ?? props.cwd;
  const displayTree = createMemo(() => {
    const base = baseDiscovery().tree;
    const explicit = explicitRelative();
    const currentRoot = root();
    if (!explicit || deleted() || !currentRoot)
      return base;
    try {
      if (!statSync3(path7.join(currentRoot, explicit)).isFile())
        return base;
    } catch {
      return base;
    }
    return ensureFileInTree(base, explicit);
  });
  const treeRows = createMemo(() => flattenVisibleTree(displayTree(), expandedDirs()));
  const currentRelative = createMemo(() => {
    const currentRoot = root();
    const currentNote = notePath();
    if (!currentRoot || !currentNote)
      return null;
    return relativeInside(currentRoot, currentNote) ?? null;
  });
  const openRelative = () => currentRelative() ?? undefined;
  const onThemeMode = (mode) => {
    if (!disposed)
      setRendererThemeMode(mode);
  };
  renderer.on(CliRenderEvents.THEME_MODE, onThemeMode);
  if (typeof renderer.waitForThemeMode === "function") {
    renderer.waitForThemeMode(1000).then((mode) => {
      if (!disposed && mode && rendererThemeMode() === null)
        setRendererThemeMode(mode);
    }).catch(() => {});
  }
  const onResize = (width, height) => {
    const w = width && width > 0 ? width : renderer.terminalWidth;
    const h = height && height > 0 ? height : renderer.terminalHeight;
    if (w > 0) {
      const narrow = w < NARROW_SIDEBAR_COLUMNS;
      const wasNarrow = cols() < NARROW_SIDEBAR_COLUMNS;
      setCols(w);
      if (narrow && !wasNarrow) {
        setDrawerOpen(false);
        setSidebarFocus("doc");
      } else if (!narrow && wasNarrow) {
        if (drawerOpen())
          setSidebarVisible(true);
        setDrawerOpen(false);
      }
    }
    if (h > 0)
      setRows(h);
  };
  renderer.on("resize", onResize);
  const positionTimer = setInterval(() => {
    if (!scroll)
      return;
    const total = Math.max(0, scroll.scrollHeight - scroll.viewport.height);
    const top = Math.min(total, Math.max(0, scroll.scrollTop));
    setPosition(`${top + 1}/${total + 1}`);
    setLayoutTick((value) => value + 1);
  }, 200);
  const topContentRow = () => (scroll?.screenY ?? 0) + 1;
  const readingAnchor = () => {
    if (!scroll || !showDocument())
      return;
    return anchors.readingAnchor(topContentRow())?.offset;
  };
  const topVisibleUnitIndex = () => {
    if (!scroll)
      return null;
    return anchors.firstCrossing(topContentRow())?.index ?? null;
  };
  function scheduleAfterLayout(callback) {
    const current = scroll;
    if (!current)
      return;
    const generation = ++restoreGeneration;
    current.afterLayout(() => {
      if (generation !== restoreGeneration || disposed)
        return;
      const active = scroll;
      if (!active)
        return;
      callback(active);
    });
  }
  function scrollToUnitIndex(index) {
    scheduleAfterLayout((element) => {
      const unit = anchors.byIndex(index);
      const node = unit?.node();
      if (node)
        element.scrollChildIntoView(node, {
          align: "start",
          inset: 1
        });
      else
        element.scrollTop = 0;
      updatePosition();
      setLayoutTick((value) => value + 1);
    });
  }
  function restoreOffset(offset) {
    if (offset === undefined)
      return;
    scheduleAfterLayout((element) => {
      const index = anchors.nearestIndex(offset);
      if (index === null) {
        element.scrollTop = 0;
      } else {
        const unit = anchors.byIndex(index);
        const node = unit?.node();
        if (node)
          element.scrollChildIntoView(node, {
            align: "start",
            inset: 1
          });
        else
          element.scrollTop = 0;
      }
      updatePosition();
      setLayoutTick((value) => value + 1);
    });
  }
  function scrollTop() {
    if (!scroll)
      return;
    restoreGeneration++;
    scroll.scrollTop = 0;
    updatePosition();
  }
  function scrollBottom() {
    if (!scroll)
      return;
    restoreGeneration++;
    const max = Math.max(0, scroll.scrollHeight - scroll.viewport.height);
    scroll.scrollTop = max;
    updatePosition();
  }
  function scrollLines(delta) {
    if (!scroll)
      return;
    restoreGeneration++;
    const max = Math.max(0, scroll.scrollHeight - scroll.viewport.height);
    scroll.scrollTop = Math.min(max, Math.max(0, scroll.scrollTop + delta));
    updatePosition();
  }
  function scrollPage(direction) {
    if (!scroll)
      return;
    const step = Math.max(1, scroll.viewport.height - 1);
    scrollLines(direction * step);
  }
  function updatePosition() {
    if (!scroll)
      return;
    const total = Math.max(0, scroll.scrollHeight - scroll.viewport.height);
    const top = Math.min(total, Math.max(0, scroll.scrollTop));
    setPosition(`${top + 1}/${total + 1}`);
    setLayoutTick((value) => value + 1);
  }
  function focusDoc() {
    if (zen())
      return;
    setSidebarFocus("doc");
    if (cols() < NARROW_SIDEBAR_COLUMNS)
      setDrawerOpen(false);
  }
  function focusSidebar() {
    if (zen())
      return;
    if (cols() < NARROW_SIDEBAR_COLUMNS)
      setDrawerOpen(true);
    else
      setSidebarVisible(true);
    setSidebarFocus("sidebar");
  }
  function enteringOutline() {
    const current = currentHeadingIndex();
    if (current !== null)
      setOutlineSelected(current);
    else
      setOutlineSelected(outline().length > 0 ? 0 : -1);
  }
  function switchSidebarTab(tab) {
    if (tab === sidebarTab()) {
      focusSidebar();
      return;
    }
    setSidebarTab(tab);
    if (tab === "outline")
      enteringOutline();
    focusSidebar();
  }
  function moveTree(delta) {
    const rows = treeRows();
    if (rows.length === 0)
      return;
    const currentIndex = rows.findIndex((row) => row.path === treeSelected());
    let next;
    if (currentIndex === -1)
      next = delta > 0 ? 0 : rows.length - 1;
    else
      next = Math.min(rows.length - 1, Math.max(0, currentIndex + delta));
    const row = rows[next];
    if (row)
      setTreeSelected(row.path);
  }
  function toggleExpanded(relativePath) {
    setExpandedDirs((current) => {
      const next = new Set(current);
      if (next.has(relativePath))
        next.delete(relativePath);
      else
        next.add(relativePath);
      return next;
    });
  }
  function activateTreeRow(row) {
    if (row.kind === "dir") {
      toggleExpanded(row.path);
      return;
    }
    const currentRoot = root();
    if (!currentRoot)
      return;
    const absolute = path7.join(currentRoot, row.path);
    const opened = openNotePath(absolute, {
      offset: 0,
      recordHistory: true,
      clearFind: true
    });
    if (opened) {
      setTreeSelected(row.path);
      focusDoc();
    }
  }
  function rowClick(row) {
    if (zen())
      return;
    if (cols() < NARROW_SIDEBAR_COLUMNS)
      setDrawerOpen(true);
    setSidebarFocus("sidebar");
    setTreeSelected(row.path);
    activateTreeRow(row);
  }
  function resolveTreeRow() {
    const rows = treeRows();
    const selected = rows.find((entry) => entry.path === treeSelected());
    if (selected)
      return selected;
    const first = rows[0];
    if (!first)
      return;
    setTreeSelected(first.path);
    return first;
  }
  function treeKeyRight() {
    const row = resolveTreeRow();
    if (!row)
      return;
    if (row.kind === "dir") {
      setExpandedDirs((current) => {
        if (current.has(row.path))
          return current;
        const next = new Set(current);
        next.add(row.path);
        return next;
      });
    }
  }
  function treeKeyLeft() {
    const row = resolveTreeRow();
    if (!row)
      return;
    if (row.kind === "dir" && expandedDirs().has(row.path)) {
      toggleExpanded(row.path);
      return;
    }
    const parent = row.path.includes("/") ? row.path.slice(0, row.path.lastIndexOf("/")) : undefined;
    if (parent)
      setTreeSelected(parent);
  }
  function activateSelectedTreeRow() {
    const row = resolveTreeRow();
    if (row)
      activateTreeRow(row);
  }
  function moveOutline(delta) {
    const count = outline().length;
    if (count === 0)
      return;
    const current = outlineSelected();
    const base = current < 0 ? 0 : current;
    setOutlineSelected(Math.min(count - 1, Math.max(0, base + delta)));
  }
  function jumpToHeading(index) {
    const heading = outline()[index];
    if (!heading || heading.sourceStart === null)
      return;
    setOutlineSelected(index);
    jumpToOffsetCurrent(heading.sourceStart, true);
    focusDoc();
  }
  function activateOutline(index) {
    jumpToHeading(index);
  }
  function currentEntry() {
    const current = notePath();
    if (!current)
      return;
    return {
      notePath: current,
      sourceAnchor: readingAnchor()
    };
  }
  function pushRecent(absolute) {
    if (!root())
      return;
    setRecents((previous) => [absolute, ...previous.filter((entry) => entry !== absolute)].slice(0, 50));
  }
  function clearFindState() {
    setFindOpen(false);
    setFindQuery("");
    setFindActive(undefined);
  }
  function applyNoteBytes(targetPath, bytes, options) {
    const text = new TextDecoder("utf-8").decode(bytes);
    if (options.recordHistory) {
      const entry = currentEntry();
      if (entry)
        setHistory(pushHistory(history(), entry));
    }
    rawBytes = bytes;
    setNotePath(targetPath);
    setContent(text);
    setDeleted(false);
    if (options.clearFind)
      clearFindState();
    const currentRoot = root();
    const relative = currentRoot ? relativeInside(currentRoot, targetPath) : undefined;
    setExplicitRelative(relative);
    if (relative) {
      setExpandedDirs((current) => {
        const next = new Set(current);
        for (const ancestor of expandAncestors(relative))
          next.add(ancestor);
        return next;
      });
      setTreeSelected(relative);
    }
    pushRecent(targetPath);
    restoreOffset(options.offset ?? 0);
  }
  function jumpToUnit(unitIndex, recordHistory) {
    const descriptor = documentUnitsAtIndex(unitIndex);
    const targetAnchor = descriptor?.source?.start;
    if (recordHistory) {
      const entry = currentEntry();
      if (entry && targetAnchor !== undefined && entry.sourceAnchor !== targetAnchor) {
        setHistory(pushHistory(history(), entry));
      } else if (entry && targetAnchor === undefined) {
        setHistory(pushHistory(history(), entry));
      }
    }
    scrollToUnitIndex(unitIndex);
  }
  function documentUnitsAtIndex(unitIndex) {
    const doc = document();
    let index = 0;
    for (const block of doc.blocks) {
      if (block.type === "list") {
        for (const item of block.items) {
          if (index === unitIndex)
            return {
              kind: "list-item",
              source: item.source ?? null
            };
          index++;
        }
      } else {
        if (index === unitIndex)
          return {
            kind: "block",
            source: block.source ?? null
          };
        index++;
      }
    }
    return;
  }
  function jumpToOffsetCurrent(offset, recordHistory) {
    const index = unitIndexForOffset(document(), offset);
    if (index === null)
      return;
    const descriptor = documentUnitsAtIndex(index);
    const targetAnchor = descriptor?.source?.start ?? offset;
    if (recordHistory) {
      const entry = currentEntry();
      if (entry && entry.sourceAnchor !== targetAnchor) {
        setHistory(pushHistory(history(), entry));
      }
    }
    scrollToUnitIndex(index);
  }
  function openNotePath(targetPath, options) {
    const absolute = path7.resolve(targetPath);
    if (notePath() === absolute && !deleted()) {
      const offset = options.offset ?? 0;
      jumpToOffsetCurrent(offset, options.recordHistory);
      return true;
    }
    let bytes;
    try {
      const stats = statSync3(absolute);
      if (!stats.isFile())
        throw new Error("not a file");
      bytes = readFileSync2(absolute);
    } catch (error) {
      const code = error?.code;
      toast(code === "ENOENT" ? `File not found: ${path7.basename(absolute)}` : `Unable to open ${path7.basename(absolute)}`);
      return false;
    }
    applyNoteBytes(absolute, bytes, {
      offset: options.offset ?? 0,
      recordHistory: options.recordHistory,
      clearFind: options.clearFind
    });
    return true;
  }
  function restoreHistory(direction) {
    const entry = currentEntry();
    if (!entry) {
      toast("No history");
      return;
    }
    const h = history();
    const sourceStack = direction === "back" ? [...h.back] : [...h.forward];
    if (sourceStack.length === 0) {
      toast("No history");
      return;
    }
    let target;
    let targetBytes;
    let skipped = false;
    while (sourceStack.length > 0) {
      const candidate = sourceStack.pop();
      try {
        const stats = statSync3(candidate.notePath);
        if (!stats.isFile())
          throw new Error("not a file");
        targetBytes = readFileSync2(candidate.notePath);
        target = candidate;
        break;
      } catch {
        skipped = true;
        toast("History target unavailable");
      }
    }
    const nextHistory = direction === "back" ? {
      back: sourceStack,
      forward: [...h.forward, entry]
    } : {
      forward: sourceStack,
      back: [...h.back, entry]
    };
    if (!target || !targetBytes) {
      setHistory(direction === "back" ? {
        back: sourceStack,
        forward: h.forward
      } : {
        forward: sourceStack,
        back: h.back
      });
      if (!skipped)
        toast("No history");
      return;
    }
    setHistory(nextHistory);
    const sameNote = notePath() === target.notePath && !deleted() && sourceMode() !== "stdin";
    if (sameNote) {
      restoreOffset(target.sourceAnchor ?? 0);
    } else {
      const text = new TextDecoder("utf-8").decode(targetBytes);
      rawBytes = targetBytes;
      setNotePath(target.notePath);
      setContent(text);
      setDeleted(false);
      clearFindState();
      const currentRoot = root();
      const relative = currentRoot ? relativeInside(currentRoot, target.notePath) : undefined;
      setExplicitRelative(relative);
      if (relative) {
        setExpandedDirs((current) => {
          const next = new Set(current);
          for (const ancestor of expandAncestors(relative))
            next.add(ancestor);
          return next;
        });
        setTreeSelected(relative);
      }
      pushRecent(target.notePath);
      restoreOffset(target.sourceAnchor ?? 0);
    }
    focusDoc();
  }
  function currentFindSourceOffset() {
    const query = findQuery();
    if (!query)
      return;
    const matches = computeFindMatches(document(), query);
    const active = findActive();
    const match = matches.find((entry) => entry.unit === active?.unit && entry.start === active?.start);
    return matchSourceOffset(match);
  }
  function jumpToFindMatch(match) {
    const targetAnchor = match.unitSource?.start;
    const entry = currentEntry();
    if (entry && targetAnchor !== undefined && entry.sourceAnchor !== targetAnchor) {
      setHistory(pushHistory(history(), entry));
    }
    scrollToUnitIndex(match.unit);
  }
  function setFindQueryAndMatch(query) {
    setFindQuery(query);
    if (query)
      setFindLastQuery(query);
    if (!query) {
      setFindActive(undefined);
      return;
    }
    const matches = computeFindMatches(document(), query);
    const initial = initialFindMatch(matches, topVisibleUnitIndex());
    if (!initial) {
      setFindActive(undefined);
      return;
    }
    setFindActive(findMatchRef(initial));
    jumpToFindMatch(initial);
  }
  function openFind() {
    setFindOpen(true);
    if (findQuery() !== "") {
      setFindQueryAndMatch(findQuery());
    } else if (findLastQuery() !== "") {
      setFindQueryAndMatch(findLastQuery());
    }
  }
  function acceptFind() {
    setFindOpen(false);
  }
  function clearFind() {
    setFindOpen(false);
    setFindQuery("");
    setFindActive(undefined);
  }
  function stepFind(direction) {
    const query = findQuery();
    if (!query)
      return;
    const matches = computeFindMatches(document(), query);
    const next = stepFindMatch(matches, findActive(), direction);
    if (!next)
      return;
    setFindActive(findMatchRef(next));
    jumpToFindMatch(next);
  }
  function headingScreenRows() {
    const doc = document();
    const headings = outline();
    return headings.map((heading, index) => {
      if (heading.sourceStart === null)
        return {
          index,
          top: undefined
        };
      const unitIndex = unitIndexForOffset(doc, heading.sourceStart);
      if (unitIndex === null)
        return {
          index,
          top: undefined
        };
      const unit = anchors.byIndex(unitIndex);
      const node = unit?.node();
      return {
        index,
        top: node ? node.screenY : undefined
      };
    });
  }
  function currentHeadingIndex() {
    layoutTick();
    if (!showDocument() || outline().length === 0)
      return null;
    const topRow = topContentRow();
    let current = null;
    for (const row of headingScreenRows()) {
      if (row.top !== undefined && row.top <= topRow)
        current = row.index;
    }
    return current;
  }
  function jumpHeadingPrev() {
    const current = currentHeadingIndex();
    if (current === null || current <= 0)
      return;
    jumpToHeading(current - 1);
  }
  function jumpHeadingNext() {
    const topRow = topContentRow();
    const target = headingScreenRows().find((row) => row.top !== undefined && row.top > topRow);
    if (!target)
      return;
    jumpToHeading(target.index);
  }
  const switcherFiles = createMemo(() => treeFilePaths(displayTree()));
  const stdinSwitcherIndex = createMemo(() => sourceMode() === "stdin" ? stdinIndex(content()) : undefined);
  const switcherResults = createMemo(() => {
    indexVersion();
    const currentRoot = root();
    const stdinData = stdinSwitcherIndex();
    return searchSwitcher({
      query: switcherQuery(),
      files: switcherFiles(),
      currentPath: currentRelative(),
      recents: recents().map((absolute) => currentRoot ? relativeInside(currentRoot, absolute) : undefined).filter((relative) => relative !== undefined),
      index: (relative) => folderIndex()?.get(relative),
      stdin: stdinData ? {
        headings: stdinData.headings,
        lines: stdinData.lines
      } : undefined,
      cap: 100
    });
  });
  function openSwitcher() {
    setSwitcherOpen(true);
    setSwitcherQuery("");
    setSwitcherSelected(0);
    setSwitcherPreview(undefined);
  }
  async function loadSwitcherPreview(result, sequence) {
    let text;
    try {
      if (result.path === null || sourceMode() === "stdin") {
        text = content();
      } else {
        const currentRoot = root();
        if (!currentRoot)
          throw new Error("no root");
        text = await readFile(path7.join(currentRoot, result.path), "utf8");
      }
    } catch {
      if (sequence === switcherPreviewSeq)
        setSwitcherPreview(undefined);
      return;
    }
    if (sequence !== switcherPreviewSeq || !switcherOpen())
      return;
    if (result.kind === "note")
      setSwitcherPreview(notePreview(text));
    else if (result.line)
      setSwitcherPreview(formatSwitcherPreview(snippetPreview(text, result.line)));
  }
  createEffect(() => {
    if (!switcherOpen())
      return;
    const results = switcherResults().results;
    const index = Math.min(Math.max(0, switcherSelected()), Math.max(0, results.length - 1));
    const selected = results[index];
    const sequence = ++switcherPreviewSeq;
    setSwitcherPreview(undefined);
    if (!selected)
      return;
    loadSwitcherPreview(selected, sequence);
  });
  function openSwitcherResult(index) {
    const result = switcherResults().results[index];
    if (!result)
      return;
    setSwitcherOpen(false);
    if (result.path === null) {
      jumpToOffsetCurrent(result.offset, false);
      focusDoc();
      return;
    }
    const currentRoot = root();
    if (!currentRoot)
      return;
    const absolute = path7.join(currentRoot, result.path);
    const offset = result.kind === "note" ? 0 : result.offset;
    const opened = openNotePath(absolute, {
      offset,
      recordHistory: true,
      clearFind: true
    });
    if (opened)
      focusDoc();
  }
  function openLinkPicker() {
    setLinksOpen(true);
    setLinksSelected(0);
  }
  function followLink(link) {
    setLinksOpen(false);
    const context = {
      mode: sourceMode(),
      root: root(),
      notePath: notePath()
    };
    const resolved = resolveLink(link.href, context);
    if (resolved.kind === "error") {
      toast(resolved.message);
      return;
    }
    if (resolved.kind === "external") {
      Promise.resolve().then(() => openExternal(resolved.href)).then((ok) => {
        if (!ok)
          toast("Unable to open link");
      }).catch(() => toast("Unable to open link"));
      return;
    }
    let bytes;
    try {
      const stats = statSync3(resolved.path);
      if (!stats.isFile())
        throw new Error("not a file");
      bytes = readFileSync2(resolved.path);
    } catch {
      toast("Link target not found");
      return;
    }
    const sameNote = notePath() === resolved.path && !deleted();
    let targetOffset = 0;
    if (resolved.fragment) {
      const text = sameNote ? content() : new TextDecoder("utf-8").decode(bytes);
      let foundOffset;
      try {
        const targetDocument = parseDocument2(text);
        const found = findHeadingForFragment(targetDocument, resolved.fragment);
        if (found && found.heading.sourceStart !== null)
          foundOffset = found.heading.sourceStart;
      } catch {
        foundOffset = undefined;
      }
      if (foundOffset === undefined) {
        if (sameNote) {
          toast("Heading not found");
          return;
        }
        applyNoteBytes(resolved.path, bytes, {
          offset: 0,
          recordHistory: true,
          clearFind: true
        });
        toast("Heading not found");
        focusDoc();
        return;
      }
      targetOffset = foundOffset;
    }
    if (sameNote) {
      jumpToOffsetCurrent(targetOffset ?? 0, true);
      focusDoc();
      return;
    }
    applyNoteBytes(resolved.path, bytes, {
      offset: targetOffset ?? 0,
      recordHistory: true,
      clearFind: true
    });
    focusDoc();
  }
  function followSelectedLink(index) {
    const link = links()[index];
    if (link)
      followLink(link);
  }
  function indexFilesForTree(tree) {
    return treeFilePaths(tree);
  }
  function attachIndex(currentRoot, files, changed) {
    const existing = folderIndex();
    if (!currentRoot) {
      existing?.dispose();
      setFolderIndex(undefined);
      return;
    }
    if (existing && existing.root === currentRoot) {
      existing.refresh(files, changed);
      setIndexVersion((value) => value + 1);
      return;
    }
    existing?.dispose();
    const created = new FolderIndex(currentRoot, files, () => setIndexVersion((value) => value + 1));
    setFolderIndex(created);
    setIndexVersion((value) => value + 1);
  }
  function notifyDiscovery(result) {
    if (result.truncated && !truncatedToastShown) {
      truncatedToastShown = true;
      toast(TRUNCATED_NOTICE);
    }
    if (result.unreadable > 0 && !unreadableToastShown) {
      unreadableToastShown = true;
      toast(unreadableNotice(result.unreadable));
    }
  }
  function rescanFolder(changed) {
    const currentRoot = root();
    if (!currentRoot || sourceMode() === "stdin")
      return;
    let result;
    try {
      result = discoverFolder(currentRoot);
    } catch {
      return;
    }
    const changedPaths = new Set(changed ?? []);
    const currentIndex = folderIndex();
    for (const file of result.files) {
      const absolute = path7.join(currentRoot, file);
      try {
        const stats = statSync3(absolute);
        const previous = fileStats.get(file);
        if (previous && (previous.size !== stats.size || previous.mtimeMs !== stats.mtimeMs || previous.ctimeMs !== stats.ctimeMs) || !previous && currentIndex?.root === currentRoot && currentIndex.has(file)) {
          changedPaths.add(file);
        }
        fileStats.set(file, {
          size: stats.size,
          mtimeMs: stats.mtimeMs,
          ctimeMs: stats.ctimeMs
        });
      } catch {
        fileStats.delete(file);
      }
    }
    for (const file of [...fileStats.keys()]) {
      if (!result.files.includes(file))
        fileStats.delete(file);
    }
    setBaseDiscovery(result);
    const files = indexFilesForTree(displayTree());
    attachIndex(currentRoot, files, changedPaths);
    notifyDiscovery(result);
  }
  function switchFolder(nextRoot) {
    truncatedToastShown = false;
    unreadableToastShown = false;
    fileStats.clear();
    watcherGeneration++;
    watcher?.dispose();
    watcher = undefined;
    watcherRoot = undefined;
    rawBytes = undefined;
    const result = safeDiscover(nextRoot);
    seedFileStats(nextRoot, result.files);
    setSourceMode("folder");
    setRoot(nextRoot);
    setNotePath(undefined);
    setContent("");
    setDeleted(false);
    setExplicitRelative(undefined);
    setBaseDiscovery(result);
    setExpandedDirs(new Set);
    setTreeSelected(undefined);
    setSidebarTab("files");
    setOutlineSelected(-1);
    setFindOpen(false);
    setFindQuery("");
    setFindLastQuery("");
    setFindActive(undefined);
    setHistory(clearHistory(history()));
    setRecents([]);
    setPanelOpen(false);
    setConfirmExit(false);
    setThemePickerOpen(false);
    setPreviewPreference(undefined);
    setSwitcherOpen(false);
    setSwitcherQuery("");
    setSwitcherSelected(0);
    setSwitcherPreview(undefined);
    setLinksOpen(false);
    setLinksSelected(0);
    setPathPromptOpen(false);
    setPathInput("");
    setPathError(undefined);
    setSidebarVisible(cols() >= NARROW_SIDEBAR_COLUMNS);
    setDrawerOpen(false);
    setSidebarFocus("doc");
    attachIndex(nextRoot, indexFilesForTree(result.tree));
    notifyDiscovery(result);
    scrollTop();
  }
  function openPathPrompt() {
    setPathInput(root() ?? props.cwd);
    setPathError(undefined);
    setPathPromptOpen(true);
  }
  function commitPathPrompt() {
    const raw = pathInput();
    if (!raw.trim()) {
      setPathError("Path is required");
      return;
    }
    const home = process.env.HOME || os2.homedir();
    const resolved = resolvePathInput(raw, {
      base: root() ?? props.cwd,
      home
    });
    let canonical;
    try {
      canonical = realpathSync2(resolved);
    } catch {
      setPathError(`Not a readable directory: ${raw}`);
      return;
    }
    if (!isReadableDirectory(canonical)) {
      setPathError(`Not a readable directory: ${raw}`);
      return;
    }
    if (sourceMode() !== "stdin" && root() === canonical) {
      setPathPromptOpen(false);
      setPathError(undefined);
      return;
    }
    setPathPromptOpen(false);
    setPathError(undefined);
    switchFolder(canonical);
  }
  function recalcFindAfterReload(text, oldOffset) {
    const query = findQuery();
    if (!query)
      return;
    const newDocument = parseDocument2(text);
    const matches = computeFindMatches(newDocument, query);
    if (matches.length === 0) {
      setFindActive({
        unit: 0,
        start: 0
      });
      return;
    }
    setFindActive(nearestFindMatch(matches, oldOffset));
  }
  function handleFileSystemEvent(generation) {
    if (generation !== watcherGeneration || disposed)
      return;
    const currentRoot = root();
    if (!currentRoot || sourceMode() === "stdin")
      return;
    const currentNote = notePath();
    let changed = new Set;
    if (currentNote) {
      const relative = relativeInside(currentRoot, currentNote);
      try {
        const bytes = readFileSync2(currentNote);
        const wasDeleted = deleted();
        if (wasDeleted) {
          const oldAnchor = readingAnchor();
          const oldFindOffset = currentFindSourceOffset();
          const text = new TextDecoder("utf-8").decode(bytes);
          rawBytes = bytes;
          setDeleted(false);
          if (text !== content())
            setContent(text);
          recalcFindAfterReload(text, oldFindOffset);
          restoreOffset(oldAnchor);
          toast("Reloaded");
          if (relative)
            changed.add(relative);
        } else if (!rawBytes || !bytes.equals(rawBytes)) {
          const oldAnchor = readingAnchor();
          const oldFindOffset = currentFindSourceOffset();
          const text = new TextDecoder("utf-8").decode(bytes);
          rawBytes = bytes;
          setContent(text);
          recalcFindAfterReload(text, oldFindOffset);
          restoreOffset(oldAnchor);
          toast("Reloaded");
          if (relative)
            changed.add(relative);
        }
      } catch (error) {
        const code = error?.code;
        if (code === "ENOENT") {
          if (!deleted()) {
            setDeleted(true);
            setExplicitRelative((value) => value);
          }
          if (relative)
            changed.add(relative);
        } else {
          toast(`Unable to read ${path7.basename(currentNote)}`);
        }
      }
    }
    rescanFolder(changed);
    updateWatcherTargets();
  }
  function updateWatcherTargets() {
    if (!watcher)
      return;
    const currentRoot = root();
    if (!currentRoot || sourceMode() === "stdin") {
      watcher.setTargets([]);
      return;
    }
    const discovery = baseDiscovery();
    const dirs = [currentRoot, ...discovery.directories.filter((relative) => relative !== "").map((relative) => path7.join(currentRoot, relative))];
    watcher.setTargets(dirs, notePath());
  }
  createEffect(() => {
    const mode = sourceMode();
    const currentRoot = root();
    const discovery = baseDiscovery();
    const currentNote = notePath();
    deleted();
    if (mode === "stdin" || !currentRoot) {
      watcherGeneration++;
      watcher?.dispose();
      watcher = undefined;
      watcherRoot = undefined;
      return;
    }
    if (!watcher || watcherRoot !== currentRoot) {
      watcher?.dispose();
      const generation = ++watcherGeneration;
      watcher = new FolderWatcher({
        debounceMs: props.watchDebounceMs,
        pollIntervalMs: props.watchPollIntervalMs,
        watchFactory: props.watchFactory,
        onChange: () => {
          if (generation === watcherGeneration)
            handleFileSystemEvent(generation);
        }
      });
      watcherRoot = currentRoot;
    }
    const dirs = [currentRoot, ...discovery.directories.filter((relative) => relative !== "").map((relative) => path7.join(currentRoot, relative))];
    watcher.setTargets(dirs, currentNote);
  });
  if (initialRoot) {
    attachIndex(initialRoot, indexFilesForTree(displayTree()));
    notifyDiscovery(baseDiscovery());
  }
  function enterZen() {
    zenSaved = {
      visible: sidebarVisible(),
      drawer: drawerOpen(),
      tab: sidebarTab(),
      focus: sidebarFocus()
    };
    const anchor = readingAnchor();
    setZen(true);
    setSidebarFocus("doc");
    restoreOffset(anchor);
    setLayoutTick((value) => value + 1);
  }
  function exitZen() {
    const anchor = readingAnchor();
    setZen(false);
    if (zenSaved) {
      setSidebarVisible(zenSaved.visible);
      setDrawerOpen(zenSaved.drawer);
      setSidebarTab(zenSaved.tab);
      setSidebarFocus(zenSaved.visible || zenSaved.drawer ? zenSaved.focus : "doc");
    } else {
      setSidebarFocus("doc");
    }
    zenSaved = undefined;
    restoreOffset(anchor);
    setLayoutTick((value) => value + 1);
  }
  function toggleZen() {
    if (zen())
      exitZen();
    else
      enterZen();
  }
  function openThemePicker() {
    const index = Math.max(0, themePreferences.indexOf(settings().themeName));
    setThemePickerSelected(index);
    setPreviewPreference(settings().themeName);
    setThemePickerOpen(true);
  }
  function moveThemePicker(delta) {
    const count = themePreferences.length;
    if (count === 0)
      return;
    const next = Math.min(count - 1, Math.max(0, themePickerSelected() + delta));
    setThemePickerSelected(next);
    setPreviewPreference(themePreferences[next] ?? settings().themeName);
  }
  function commitThemePicker() {
    const choice = themePreferences[themePickerSelected()] ?? settings().themeName;
    setPreviewPreference(undefined);
    setSettings((current) => ({
      ...current,
      themeName: choice
    }));
    setThemePickerOpen(false);
  }
  function cancelThemePicker() {
    setPreviewPreference(undefined);
    setThemePickerOpen(false);
  }
  function openSettings() {
    setPanelOpen(true);
  }
  function closeSettings() {
    setPanelOpen(false);
  }
  function changeCurrentSetting(direction) {
    const key = settingKeys[selectedSetting()];
    if (!key)
      return;
    setSettings((current) => changeSetting(current, key, direction, themePreferences));
  }
  function handleSidebarKey(key) {
    if (zen())
      return false;
    const tab = sidebarTab();
    const plain = !key.ctrl && !key.meta && !key.shift;
    if (tab === "files") {
      if (key.name === "up" || plain && key.name === "k") {
        moveTree(-1);
        return true;
      }
      if (key.name === "down" || plain && key.name === "j") {
        moveTree(1);
        return true;
      }
      if (key.name === "return" || key.name === "enter") {
        activateSelectedTreeRow();
        return true;
      }
      if (key.name === "right") {
        treeKeyRight();
        return true;
      }
      if (key.name === "left") {
        treeKeyLeft();
        return true;
      }
      if (key.name === "1") {
        setSidebarTab("files");
        return true;
      }
      if (key.name === "2") {
        switchSidebarTab("outline");
        return true;
      }
      if (key.name === "tab" || key.name === "escape" || key.name === "esc") {
        focusDoc();
        return true;
      }
      return false;
    }
    if (key.name === "up" || plain && key.name === "k") {
      moveOutline(-1);
      return true;
    }
    if (key.name === "down" || plain && key.name === "j") {
      moveOutline(1);
      return true;
    }
    if (key.name === "return" || key.name === "enter") {
      activateOutline(outlineSelected());
      return true;
    }
    if (key.name === "1") {
      setSidebarTab("files");
      return true;
    }
    if (key.name === "2") {
      switchSidebarTab("outline");
      return true;
    }
    if (key.name === "tab" || key.name === "escape" || key.name === "esc") {
      focusDoc();
      return true;
    }
    if (key.name === "right" || key.name === "left")
      return true;
    return false;
  }
  function handleDocKey(key) {
    if (isCtrlP(key)) {
      openSwitcher();
      return true;
    }
    if (key.ctrl || key.meta)
      return false;
    if (!showDocument() && sourceMode() === "folder") {
      if (key.name === "up" || key.name === "k" && !key.shift) {
        moveTree(-1);
        return true;
      }
      if (key.name === "down" || key.name === "j" && !key.shift) {
        moveTree(1);
        return true;
      }
      if (key.name === "return" || key.name === "enter") {
        activateSelectedTreeRow();
        return true;
      }
      if (key.name === "right") {
        treeKeyRight();
        return true;
      }
      if (key.name === "left") {
        treeKeyLeft();
        return true;
      }
      if (key.name === "1") {
        switchSidebarTab("files");
        return true;
      }
      if (key.name === "2") {
        switchSidebarTab("outline");
        return true;
      }
    }
    if (key.name === "c") {
      openSettings();
      return true;
    }
    if (key.name === "q") {
      setConfirmExit(true);
      return true;
    }
    if (key.name === "o") {
      openPathPrompt();
      return true;
    }
    if (key.name === "t") {
      openThemePicker();
      return true;
    }
    if (key.name === "z") {
      toggleZen();
      return true;
    }
    if (key.name === "/") {
      openFind();
      return true;
    }
    if (findQuery() !== "" && (key.name === "n" || isUpperKey(key, "n"))) {
      stepFind(isUpperKey(key, "n") ? -1 : 1);
      return true;
    }
    if (key.name === "[") {
      jumpHeadingPrev();
      return true;
    }
    if (key.name === "]") {
      jumpHeadingNext();
      return true;
    }
    if (isUpperKey(key, "h")) {
      restoreHistory("back");
      return true;
    }
    if (isUpperKey(key, "l")) {
      restoreHistory("forward");
      return true;
    }
    if (key.name === "f") {
      openLinkPicker();
      return true;
    }
    if (key.name === "tab") {
      if (zen())
        return true;
      focusSidebar();
      return true;
    }
    if (isUpperKey(key, "g")) {
      scrollBottom();
      return true;
    }
    if (plainScroll(key)) {
      if (key.name === "j") {
        scrollLines(1);
        return true;
      }
      if (key.name === "k") {
        scrollLines(-1);
        return true;
      }
      if (key.name === "g") {
        scrollTop();
        return true;
      }
      if (key.name === "down") {
        scrollLines(1);
        return true;
      }
      if (key.name === "up") {
        scrollLines(-1);
        return true;
      }
    }
    if (key.name === "pageup" || key.name === "page_up") {
      scrollPage(-1);
      return true;
    }
    if (key.name === "pagedown" || key.name === "page_down") {
      scrollPage(1);
      return true;
    }
    return false;
  }
  function plainScroll(key) {
    if (key.ctrl || key.meta)
      return false;
    if (key.name === "down" || key.name === "up")
      return true;
    if (key.shift)
      return false;
    return key.name === "j" || key.name === "k" || key.name === "g";
  }
  function handleThemeKey(key) {
    if (key.name === "up" || key.name === "k" || key.name === "left" || key.name === "h") {
      moveThemePicker(-1);
      return;
    }
    if (key.name === "down" || key.name === "j" || key.name === "right" || key.name === "l") {
      moveThemePicker(1);
      return;
    }
    if (key.name === "pageup") {
      moveThemePicker(-5);
      return;
    }
    if (key.name === "pagedown") {
      moveThemePicker(5);
      return;
    }
    if (key.name === "return" || key.name === "enter") {
      commitThemePicker();
      return;
    }
    if (key.name === "escape" || key.name === "esc") {
      cancelThemePicker();
      return;
    }
  }
  function handlePathKey(key) {
    if (key.name === "escape" || key.name === "esc") {
      setPathPromptOpen(false);
      setPathError(undefined);
      return;
    }
    if (key.name === "return" || key.name === "enter") {
      commitPathPrompt();
      return;
    }
    const input = textInput(key);
    if (input) {
      setPathInput((value) => applyTextInput(value, input));
      setPathError(undefined);
    }
  }
  function handleSwitcherKey(key) {
    const input = textInput(key);
    if (input) {
      setSwitcherQuery((value) => applyTextInput(value, input));
      setSwitcherSelected(0);
      return;
    }
    const results = switcherResults().results;
    const count = results.length;
    if (key.name === "up") {
      setSwitcherSelected((value) => Math.max(0, Math.min(count - 1, value - 1)));
      return;
    }
    if (key.name === "down") {
      setSwitcherSelected((value) => Math.min(Math.max(0, count - 1), value + 1));
      return;
    }
    if (key.name === "pageup") {
      setSwitcherSelected((value) => Math.max(0, value - 10));
      return;
    }
    if (key.name === "pagedown") {
      setSwitcherSelected((value) => Math.min(Math.max(0, count - 1), value + 10));
      return;
    }
    if (key.name === "return" || key.name === "enter") {
      openSwitcherResult(switcherSelected());
      return;
    }
    if (key.name === "escape" || key.name === "esc") {
      setSwitcherOpen(false);
      return;
    }
  }
  function handleLinksKey(key) {
    const count = links().length;
    if (key.name === "up" || key.name === "k") {
      setLinksSelected((value) => Math.max(0, Math.min(count - 1, value - 1)));
      return;
    }
    if (key.name === "down" || key.name === "j") {
      setLinksSelected((value) => Math.min(Math.max(0, count - 1), value + 1));
      return;
    }
    if (key.name === "return" || key.name === "enter") {
      followSelectedLink(linksSelected());
      return;
    }
    if (key.name === "escape" || key.name === "esc") {
      setLinksOpen(false);
      return;
    }
    if (/^[1-9]$/.test(key.name)) {
      const index = Number(key.name) - 1;
      if (index < Math.min(9, count))
        followSelectedLink(index);
    }
  }
  function handleFindKey(key) {
    if (key.name === "return" || key.name === "enter") {
      acceptFind();
      return;
    }
    if (key.name === "escape" || key.name === "esc") {
      clearFind();
      return;
    }
    const input = textInput(key);
    if (input) {
      const next = applyTextInput(findQuery(), input);
      setFindQueryAndMatch(next);
    }
  }
  function handleSettingsKey(key) {
    if (key.name === "q" && !key.ctrl && !key.meta) {
      setConfirmExit(true);
      return;
    }
    if (key.name === "c" || key.name === "escape" || key.name === "esc") {
      closeSettings();
      return;
    }
    if (key.name === "up" || key.name === "k") {
      setSelectedSetting((index) => (index + settingKeys.length - 1) % settingKeys.length);
      return;
    }
    if (key.name === "down" || key.name === "j") {
      setSelectedSetting((index) => (index + 1) % settingKeys.length);
      return;
    }
    if (key.name === "left" || key.name === "h") {
      changeCurrentSetting(-1);
      return;
    }
    if (key.name === "right" || key.name === "l" || key.name === "return" || key.name === "enter") {
      changeCurrentSetting(1);
    }
  }
  function handleQuitConfirmKey(key) {
    if (!key.ctrl && (key.name === "y" || key.name === "return" || key.name === "enter")) {
      props.onExit();
      return;
    }
    if (key.name === "n" || key.name === "escape" || key.name === "esc") {
      setConfirmExit(false);
    }
  }
  const onKeypress = (key) => {
    const route = resolveKeyRoute(key, {
      quitConfirm: confirmExit(),
      themePicker: themePickerOpen(),
      pathPrompt: pathPromptOpen(),
      switcher: switcherOpen(),
      links: linksOpen(),
      findBar: findOpen(),
      settings: panelOpen(),
      focus: sidebarFocus()
    });
    switch (route.kind) {
      case "ignore":
        key.preventDefault();
        return;
      case "exit":
        key.preventDefault();
        props.onExit();
        return;
      case "quitConfirm":
        handleQuitConfirmKey(key);
        key.preventDefault();
        return;
      case "theme":
        handleThemeKey(key);
        key.preventDefault();
        return;
      case "path":
        handlePathKey(key);
        key.preventDefault();
        return;
      case "switcher":
        handleSwitcherKey(key);
        key.preventDefault();
        return;
      case "links":
        handleLinksKey(key);
        key.preventDefault();
        return;
      case "find":
        handleFindKey(key);
        key.preventDefault();
        return;
      case "settings":
        handleSettingsKey(key);
        key.preventDefault();
        return;
      case "sidebar":
        if (handleSidebarKey(key)) {
          key.preventDefault();
          return;
        }
        if (handleDocKey(key))
          key.preventDefault();
        return;
      case "doc":
        if (handleDocKey(key))
          key.preventDefault();
        return;
    }
  };
  renderer.keyInput.on("keypress", onKeypress);
  onCleanup(() => renderer.keyInput.off("keypress", onKeypress));
  onCleanup(() => {
    disposed = true;
    clearInterval(positionTimer);
    if (toastTimer !== undefined)
      clearTimeout(toastTimer);
    renderer.off(CliRenderEvents.THEME_MODE, onThemeMode);
    renderer.off("resize", onResize);
    watcherGeneration++;
    watcher?.dispose();
    folderIndex()?.dispose();
  });
  const state = () => ({
    title: title(),
    mode: statusThemeMode(effectivePreference(), rendererThemeMode()),
    protocol: graphics.protocol(),
    cell: graphics.cell() ? `${graphics.cell().width}x${graphics.cell().height}` : undefined,
    position: position(),
    hint: copyStatus() ?? "c:config q:quit"
  });
  const renderUnit = (info, body) => _$createComponent6(UnitAnchor, {
    registry: anchors,
    info,
    children: body
  });
  function DocumentMarkdown() {
    return _$createComponent6(MarkdownRenderer, {
      document: () => document(),
      renderer,
      get theme() {
        return theme();
      },
      assetBase: () => assetBase(),
      config: () => ({
        ...props.config,
        mermaid: {
          ...props.config.mermaid,
          classLayout: settings().classLayout
        }
      }),
      frame: () => zen() ? {
        ...settings().frame,
        enabled: false
      } : settings().frame,
      tables: () => settings().tables,
      get cwd() {
        return props.cwd;
      },
      discoverConfig: false,
      renderUnit,
      find: () => findHighlight()
    });
  }
  const settingsOverlay = () => (() => {
    var _el$2 = _$createElement7("box"), _el$3 = _$createElement7("scrollbox"), _el$4 = _$createElement7("text"), _el$6 = _$createElement7("text"), _el$8 = _$createElement7("box");
    _$insertNode7(_el$2, _el$3);
    _$setProp7(_el$2, "position", "absolute");
    _$setProp7(_el$2, "left", 0);
    _$setProp7(_el$2, "top", 0);
    _$setProp7(_el$2, "width", "100%");
    _$setProp7(_el$2, "height", "100%");
    _$setProp7(_el$2, "zIndex", 80);
    _$setProp7(_el$2, "flexDirection", "column");
    _$insertNode7(_el$3, _el$4);
    _$insertNode7(_el$3, _el$6);
    _$insertNode7(_el$3, _el$8);
    _$setProp7(_el$3, "width", "100%");
    _$setProp7(_el$3, "flexGrow", 1);
    _$setProp7(_el$3, "contentOptions", {
      paddingLeft: 2,
      paddingTop: 1,
      paddingBottom: 1
    });
    _$insertNode7(_el$4, _$createTextNode7(`Configuration`));
    _$insertNode7(_el$6, _$createTextNode7(`Up/Down: select Left/Right: change c/Esc: close q: confirm quit`));
    _$setProp7(_el$8, "height", 1);
    _$insert7(_el$3, _$createComponent6(For5, {
      get each() {
        return settingRows(settings());
      },
      children: (row, index) => (() => {
        var _el$9 = _$createElement7("text"), _el$0 = _$createTextNode7(`: `);
        _$insertNode7(_el$9, _el$0);
        _$insert7(_el$9, () => selectedSetting() === index() ? "\u276F " : "  ", _el$0);
        _$insert7(_el$9, () => row.label, _el$0);
        _$insert7(_el$9, () => row.value, null);
        _$effect7((_$p) => _$setProp7(_el$9, "fg", selectedSetting() === index() ? theme().accent : theme().text.base, _$p));
        return _el$9;
      })()
    }), null);
    _$effect7((_p$) => {
      var _v$ = theme().background.base, _v$2 = theme().text.base, _v$3 = theme().text.muted;
      _v$ !== _p$.e && (_p$.e = _$setProp7(_el$2, "backgroundColor", _v$, _p$.e));
      _v$2 !== _p$.t && (_p$.t = _$setProp7(_el$4, "fg", _v$2, _p$.t));
      _v$3 !== _p$.a && (_p$.a = _$setProp7(_el$6, "fg", _v$3, _p$.a));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined
    });
    return _el$2;
  })();
  return (() => {
    var _el$1 = _$createElement7("box"), _el$10 = _$createElement7("box"), _el$11 = _$createElement7("box"), _el$12 = _$createElement7("box"), _el$13 = _$createElement7("box"), _el$14 = _$createElement7("scrollbox");
    _$insertNode7(_el$1, _el$10);
    _$setProp7(_el$1, "width", "100%");
    _$setProp7(_el$1, "height", "100%");
    _$setProp7(_el$1, "flexDirection", "column");
    _$insertNode7(_el$10, _el$11);
    _$setProp7(_el$10, "position", "relative");
    _$setProp7(_el$10, "flexGrow", 1);
    _$setProp7(_el$10, "flexDirection", "column");
    _$insertNode7(_el$11, _el$12);
    _$setProp7(_el$11, "flexGrow", 1);
    _$setProp7(_el$11, "flexDirection", "row");
    _$insert7(_el$11, _$createComponent6(Show6, {
      get when() {
        return _$memo3(() => !!(!zen() && cols() >= NARROW_SIDEBAR_COLUMNS))() && sidebarVisible();
      },
      get children() {
        return _$createComponent6(SidePanel, {
          get theme() {
            return theme();
          },
          get width() {
            return sidebarWidth();
          },
          get tab() {
            return sidebarTab();
          },
          get rows() {
            return treeRows();
          },
          get treeSelected() {
            return treeSelected();
          },
          get openFile() {
            return openRelative();
          },
          get outline() {
            return outline();
          },
          get outlineSelected() {
            return outlineSelected();
          },
          get currentHeading() {
            return currentHeadingIndex();
          },
          get truncated() {
            return baseDiscovery().truncated;
          },
          get stdin() {
            return sourceMode() === "stdin";
          },
          onTab: (tab) => switchSidebarTab(tab),
          onRowClick: (row) => rowClick(row),
          onOutlineClick: (index) => {
            setSidebarFocus("sidebar");
            activateOutline(index);
          }
        });
      }
    }), _el$12);
    _$insertNode7(_el$12, _el$13);
    _$setProp7(_el$12, "flexGrow", 1);
    _$setProp7(_el$12, "flexDirection", "column");
    _$insertNode7(_el$13, _el$14);
    _$setProp7(_el$13, "flexGrow", 1);
    _$setProp7(_el$13, "flexDirection", "column");
    _$use((element) => {
      scroll = element;
    }, _el$14);
    _$setProp7(_el$14, "width", "100%");
    _$setProp7(_el$14, "flexGrow", 1);
    _$insert7(_el$14, _$createComponent6(Show6, {
      get when() {
        return showDocument();
      },
      get fallback() {
        return (() => {
          var _el$29 = _$createElement7("box"), _el$30 = _$createElement7("text"), _el$31 = _$createElement7("text");
          _$insertNode7(_el$29, _el$30);
          _$insertNode7(_el$29, _el$31);
          _$setProp7(_el$29, "flexDirection", "column");
          _$setProp7(_el$29, "paddingLeft", 1);
          _$insert7(_el$30, () => `Folder: ${root() ?? ""}`);
          _$insertNode7(_el$31, _$createTextNode7(`Enter: open note Tab: sidebar Ctrl+P: switcher o: folder q: quit`));
          _$effect7((_p$) => {
            var _v$14 = theme().text.base, _v$15 = theme().text.muted;
            _v$14 !== _p$.e && (_p$.e = _$setProp7(_el$30, "fg", _v$14, _p$.e));
            _v$15 !== _p$.t && (_p$.t = _$setProp7(_el$31, "fg", _v$15, _p$.t));
            return _p$;
          }, {
            e: undefined,
            t: undefined
          });
          return _el$29;
        })();
      },
      get children() {
        return _$createComponent6(Show6, {
          get when() {
            return zen();
          },
          get fallback() {
            return _$createComponent6(DocumentMarkdown, {});
          },
          get children() {
            var _el$15 = _$createElement7("box");
            _$setProp7(_el$15, "paddingLeft", 1);
            _$setProp7(_el$15, "paddingRight", 1);
            _$setProp7(_el$15, "flexDirection", "column");
            _$insert7(_el$15, _$createComponent6(DocumentMarkdown, {}));
            _$effect7((_p$) => {
              var _v$4 = zenColumnWidth(), _v$5 = zenLeftGutter();
              _v$4 !== _p$.e && (_p$.e = _$setProp7(_el$15, "width", _v$4, _p$.e));
              _v$5 !== _p$.t && (_p$.t = _$setProp7(_el$15, "marginLeft", _v$5, _p$.t));
              return _p$;
            }, {
              e: undefined,
              t: undefined
            });
            return _el$15;
          }
        });
      }
    }));
    _$insert7(_el$13, _$createComponent6(Show6, {
      get when() {
        return findOpen();
      },
      get children() {
        return _$createComponent6(FindBar, {
          get theme() {
            return theme();
          },
          get query() {
            return findQuery();
          },
          get label() {
            return findLabel();
          }
        });
      }
    }), null);
    _$insert7(_el$10, _$createComponent6(Show6, {
      get when() {
        return _$memo3(() => !!(!zen() && cols() < NARROW_SIDEBAR_COLUMNS))() && drawerOpen();
      },
      get children() {
        var _el$16 = _$createElement7("box");
        _$setProp7(_el$16, "position", "absolute");
        _$setProp7(_el$16, "left", 0);
        _$setProp7(_el$16, "top", 0);
        _$setProp7(_el$16, "width", "100%");
        _$setProp7(_el$16, "height", "100%");
        _$setProp7(_el$16, "zIndex", 30);
        _$insert7(_el$16, _$createComponent6(SidePanel, {
          get theme() {
            return theme();
          },
          width: "100%",
          get tab() {
            return sidebarTab();
          },
          get rows() {
            return treeRows();
          },
          get treeSelected() {
            return treeSelected();
          },
          get openFile() {
            return openRelative();
          },
          get outline() {
            return outline();
          },
          get outlineSelected() {
            return outlineSelected();
          },
          get currentHeading() {
            return currentHeadingIndex();
          },
          get truncated() {
            return baseDiscovery().truncated;
          },
          get stdin() {
            return sourceMode() === "stdin";
          },
          onTab: (tab) => switchSidebarTab(tab),
          onRowClick: (row) => rowClick(row),
          onOutlineClick: (index) => {
            setSidebarFocus("sidebar");
            activateOutline(index);
          }
        }));
        return _el$16;
      }
    }), null);
    _$insert7(_el$10, _$createComponent6(Show6, {
      get when() {
        return deleted();
      },
      get children() {
        var _el$17 = _$createElement7("box"), _el$18 = _$createElement7("text");
        _$insertNode7(_el$17, _el$18);
        _$setProp7(_el$17, "position", "absolute");
        _$setProp7(_el$17, "left", 0);
        _$setProp7(_el$17, "top", 0);
        _$setProp7(_el$17, "width", "100%");
        _$setProp7(_el$17, "zIndex", 40);
        _$setProp7(_el$17, "paddingLeft", 1);
        _$insertNode7(_el$18, _$createTextNode7(`Deleted on disk`));
        _$effect7((_p$) => {
          var _v$6 = theme().background.base, _v$7 = theme().text.feedback.error;
          _v$6 !== _p$.e && (_p$.e = _$setProp7(_el$17, "backgroundColor", _v$6, _p$.e));
          _v$7 !== _p$.t && (_p$.t = _$setProp7(_el$18, "fg", _v$7, _p$.t));
          return _p$;
        }, {
          e: undefined,
          t: undefined
        });
        return _el$17;
      }
    }), null);
    _$insert7(_el$10, _$createComponent6(Show6, {
      get when() {
        return toastMessage();
      },
      get children() {
        var _el$20 = _$createElement7("box"), _el$21 = _$createElement7("text");
        _$insertNode7(_el$20, _el$21);
        _$setProp7(_el$20, "position", "absolute");
        _$setProp7(_el$20, "left", 1);
        _$setProp7(_el$20, "bottom", 0);
        _$setProp7(_el$20, "zIndex", 50);
        _$setProp7(_el$20, "paddingLeft", 1);
        _$setProp7(_el$20, "paddingRight", 1);
        _$insert7(_el$21, toastMessage);
        _$effect7((_p$) => {
          var _v$8 = theme().background.base, _v$9 = theme().accent;
          _v$8 !== _p$.e && (_p$.e = _$setProp7(_el$20, "backgroundColor", _v$8, _p$.e));
          _v$9 !== _p$.t && (_p$.t = _$setProp7(_el$21, "fg", _v$9, _p$.t));
          return _p$;
        }, {
          e: undefined,
          t: undefined
        });
        return _el$20;
      }
    }), null);
    _$insert7(_el$10, _$createComponent6(Show6, {
      get when() {
        return switcherOpen();
      },
      get children() {
        return _$createComponent6(QuickSwitcher, {
          get theme() {
            return theme();
          },
          get cols() {
            return cols();
          },
          get rows() {
            return contentRows();
          },
          get query() {
            return switcherQuery();
          },
          get results() {
            return switcherResults().results;
          },
          get selected() {
            return switcherSelected();
          },
          get preview() {
            return switcherPreview();
          },
          get notice() {
            return switcherResults().notice;
          },
          onSelect: (index) => setSwitcherSelected(index),
          onOpen: (index) => openSwitcherResult(index)
        });
      }
    }), null);
    _$insert7(_el$10, _$createComponent6(Show6, {
      get when() {
        return themePickerOpen();
      },
      get children() {
        return _$createComponent6(ThemePicker, {
          get theme() {
            return theme();
          },
          get previewTheme() {
            return resolvePreferenceTheme(themePreferences[themePickerSelected()] ?? settings().themeName, rendererThemeMode(), themeEnv).theme;
          },
          get previewName() {
            return effectiveThemeName(themePreferences[themePickerSelected()] ?? settings().themeName, rendererThemeMode());
          },
          items: themePreferences,
          get selected() {
            return themePickerSelected();
          },
          get cols() {
            return cols();
          },
          get rows() {
            return contentRows();
          }
        });
      }
    }), null);
    _$insert7(_el$10, _$createComponent6(Show6, {
      get when() {
        return pathPromptOpen();
      },
      get children() {
        return _$createComponent6(PathPrompt, {
          get theme() {
            return theme();
          },
          get cols() {
            return cols();
          },
          get rows() {
            return contentRows();
          },
          get value() {
            return pathInput();
          },
          get error() {
            return pathError();
          }
        });
      }
    }), null);
    _$insert7(_el$10, _$createComponent6(Show6, {
      get when() {
        return linksOpen();
      },
      get children() {
        return _$createComponent6(LinkPicker, {
          get theme() {
            return theme();
          },
          get cols() {
            return cols();
          },
          get rows() {
            return contentRows();
          },
          get links() {
            return links();
          },
          get selected() {
            return linksSelected();
          },
          onSelect: (index) => setLinksSelected(index),
          onOpen: (index) => followSelectedLink(index)
        });
      }
    }), null);
    _$insert7(_el$10, _$createComponent6(Show6, {
      get when() {
        return panelOpen();
      },
      get children() {
        return settingsOverlay();
      }
    }), null);
    _$insert7(_el$10, _$createComponent6(Show6, {
      get when() {
        return confirmExit();
      },
      get children() {
        var _el$22 = _$createElement7("box"), _el$23 = _$createElement7("text"), _el$25 = _$createElement7("text"), _el$27 = _$createElement7("text");
        _$insertNode7(_el$22, _el$23);
        _$insertNode7(_el$22, _el$25);
        _$insertNode7(_el$22, _el$27);
        _$setProp7(_el$22, "position", "absolute");
        _$setProp7(_el$22, "left", 0);
        _$setProp7(_el$22, "top", 0);
        _$setProp7(_el$22, "width", "100%");
        _$setProp7(_el$22, "height", "100%");
        _$setProp7(_el$22, "zIndex", 90);
        _$setProp7(_el$22, "flexDirection", "column");
        _$setProp7(_el$22, "alignItems", "center");
        _$setProp7(_el$22, "justifyContent", "center");
        _$insertNode7(_el$23, _$createTextNode7(`Quit viewer?`));
        _$insertNode7(_el$25, _$createTextNode7(`Configuration changes are not saved.`));
        _$insertNode7(_el$27, _$createTextNode7(`Enter/y: exit n/Esc: stay`));
        _$effect7((_p$) => {
          var _v$0 = theme().background.base, _v$1 = theme().accent, _v$10 = theme().text.muted, _v$11 = theme().text.base;
          _v$0 !== _p$.e && (_p$.e = _$setProp7(_el$22, "backgroundColor", _v$0, _p$.e));
          _v$1 !== _p$.t && (_p$.t = _$setProp7(_el$23, "fg", _v$1, _p$.t));
          _v$10 !== _p$.a && (_p$.a = _$setProp7(_el$25, "fg", _v$10, _p$.a));
          _v$11 !== _p$.o && (_p$.o = _$setProp7(_el$27, "fg", _v$11, _p$.o));
          return _p$;
        }, {
          e: undefined,
          t: undefined,
          a: undefined,
          o: undefined
        });
        return _el$22;
      }
    }), null);
    _$insert7(_el$1, _$createComponent6(Show6, {
      get when() {
        return statusEnabled();
      },
      get children() {
        return _$createComponent6(StatusLine, {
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
    _$effect7((_p$) => {
      var _v$12 = theme().background.base, _v$13 = zen() ? {
        paddingLeft: 0,
        paddingRight: 0,
        paddingTop: 1,
        paddingBottom: 1
      } : {
        paddingLeft: 1,
        paddingRight: 1,
        paddingTop: 1,
        paddingBottom: 1
      };
      _v$12 !== _p$.e && (_p$.e = _$setProp7(_el$1, "backgroundColor", _v$12, _p$.e));
      _v$13 !== _p$.t && (_p$.t = _$setProp7(_el$14, "contentOptions", _v$13, _p$.t));
      return _p$;
    }, {
      e: undefined,
      t: undefined
    });
    return _el$1;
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
var resolved;
try {
  resolved = await resolveInvocation({
    argument: command.file,
    cwd: process.cwd(),
    isTTY: Boolean(process.stdin.isTTY),
    readStdin: () => new Response(Bun.stdin).text()
  });
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
var config = loadRendererConfig(command.configPath, process.cwd(), {
  discover: command.discoverConfig
});
var renderer = await createCliRenderer({});
var onExit = () => {
  renderer.destroy();
  process.exit(0);
};
var props = resolved.mode === "stdin" ? {
  renderer,
  mode: "stdin",
  content: resolved.content,
  title: "stdin",
  assetBase: resolved.cwd,
  cwd: resolved.cwd,
  config,
  onExit
} : resolved.mode === "folder" ? {
  renderer,
  mode: "folder",
  root: resolved.root,
  cwd: process.cwd(),
  config,
  onExit
} : {
  renderer,
  mode: "file",
  root: resolved.root,
  notePath: resolved.notePath,
  content: resolved.content,
  title: path8.basename(resolved.notePath),
  assetBase: resolved.root,
  cwd: process.cwd(),
  config,
  onExit
};
await render(() => _$createComponent7(StandaloneViewer, props), renderer);
