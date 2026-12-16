# Liam's Widgets

Desktop widgets for Windows, built with Rust ([Tauri](https://tauri.app)). One small app holds every widget and lets you place them (left, center, right, top, middle, bottom, any display, plus a nudge). On the desktop the widgets can't be dragged.

## Widgets

**Claude Usage**: liquid-glass widget with two pies, 5-hour and weekly.
Each pie shows used, left, and a marker for where you *should* be to land the week at full usage. The marker only advances during your waking hours (default 7 am to 11 pm, changeable in the app). A one-line status sits underneath, picked from about 35 sentences.

Usage comes from Anthropic's `api.anthropic.com/api/oauth/usage` endpoint, using the Claude Code login already on your PC (`~/.claude/.credentials.json`, read-only, never stored or sent anywhere else). It is an undocumented endpoint and may change.

## Build

Needs Rust (`x86_64-pc-windows-gnu` works, with MSYS2 `ucrt64` gcc on PATH) and the WebView2 runtime (ships with Windows 11).

```
cd src-tauri
cargo build --release
```

Run `src-tauri/target/release/liams-widgets.exe`. Closing the app window keeps the widgets running in the tray; use the tray menu or the Quit button to exit.

## Layout

- `src-tauri/`: Rust core (window placement, usage fetch, tray, settings).
- `ui/`: plain HTML/CSS/JS. `widget.*` is the Claude Usage widget, `index.html` + `manager.js` is the app, `fx.*` the light-sweep effects.
