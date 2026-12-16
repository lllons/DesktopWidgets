#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent,
};

const WIDGET: &str = "claude-usage";
const WIDGET_SIZE: (f64, f64) = (480.0, 330.0); // logical px, includes the transparent shadow padding
const EDGE: f64 = 8.0; // gap between window edge and screen edge (logical px)

#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
struct Settings {
    enabled: bool,
    monitor: usize,
    h: String, // left | center | right
    v: String, // top | middle | bottom
    dx: i32,   // nudge, logical px (+ = right)
    dy: i32,   // nudge, logical px (+ = down)
    wake_start: u32,
    wake_end: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Self { enabled: true, monitor: 0, h: "right".into(), v: "top".into(), dx: 0, dy: 0, wake_start: 7, wake_end: 23 }
    }
}

/// Makes the widget part of the desktop itself: a child of Progman, above the wallpaper and below the icons.
/// Show Desktop (Win+D) only hides top-level windows, so a child of the desktop layer survives it.
#[cfg(windows)]
mod desktop {
    use windows_sys::Win32::{Foundation::*, Graphics::Gdi::ScreenToClient, UI::WindowsAndMessaging::*};

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(Some(0)).collect()
    }

    // shortcut: Windows 11 24H2+ desktop layout only (WorkerW is a child of Progman); older builds need the sibling-WorkerW route.
    pub fn embed(hwnd: isize, x: i32, y: i32, cx: i32, cy: i32) {
        unsafe {
            let hwnd = hwnd as HWND;
            let progman = FindWindowW(wide("Progman").as_ptr(), std::ptr::null());
            if progman.is_null() {
                return;
            }
            let mut res = 0usize;
            SendMessageTimeoutW(progman, 0x052C, 0xD, 1, SMTO_NORMAL, 1000, &mut res); // spawn the wallpaper WorkerW
            let icons = FindWindowExW(progman, std::ptr::null_mut(), wide("SHELLDLL_DefView").as_ptr(), std::ptr::null());
            if GetParent(hwnd) != progman {
                let style = GetWindowLongPtrW(hwnd, GWL_STYLE) as u32;
                SetWindowLongPtrW(hwnd, GWL_STYLE, ((style & !WS_POPUP) | WS_CHILD | WS_VISIBLE) as isize);
                SetParent(hwnd, progman);
            }
            let mut p = POINT { x, y };
            ScreenToClient(progman, &mut p);
            SetWindowPos(hwnd, icons, p.x, p.y, cx, cy, SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW);
        }
    }
}

fn settings_path(app: &AppHandle) -> std::path::PathBuf {
    app.path().app_config_dir().unwrap_or_default().join("settings.json")
}

fn load(app: &AppHandle) -> Settings {
    fs::read_to_string(settings_path(app)).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

/// Places the widget window from the saved anchor + nudge. The window itself is click-through, so it can't be dragged.
fn apply(app: &AppHandle, s: &Settings) {
    let Some(w) = app.get_webview_window(WIDGET) else { return };
    if !s.enabled {
        let _ = w.hide();
        return;
    }
    let mons = w.available_monitors().unwrap_or_default();
    let Some(m) = mons.get(s.monitor).or(mons.first()) else { return };
    let sf = m.scale_factor();
    let (ww, wh) = ((WIDGET_SIZE.0 * sf) as i32, (WIDGET_SIZE.1 * sf) as i32);
    let area = m.work_area();
    let (ax, ay, aw, ah) = (area.position.x, area.position.y, area.size.width as i32, area.size.height as i32);
    let edge = (EDGE * sf) as i32;
    let x = match s.h.as_str() {
        "left" => ax + edge,
        "center" => ax + (aw - ww) / 2,
        _ => ax + aw - ww - edge,
    } + (s.dx as f64 * sf) as i32;
    let y = match s.v.as_str() {
        "top" => ay + edge,
        "middle" => ay + (ah - wh) / 2,
        _ => ay + ah - wh - edge,
    } + (s.dy as f64 * sf) as i32;

    #[cfg(windows)]
    if let Ok(h) = w.hwnd() {
        desktop::embed(h.0 as isize, x, y, ww, wh);
    }
    #[cfg(not(windows))]
    {
        let _ = w.set_size(tauri::LogicalSize::new(WIDGET_SIZE.0, WIDGET_SIZE.1));
        let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    }
    let _ = w.set_ignore_cursor_events(true);
    let _ = w.show();
    let _ = app.emit("layout-changed", ());
}

#[tauri::command]
fn get_settings(app: AppHandle) -> Settings {
    load(&app)
}

#[tauri::command]
fn save_settings(app: AppHandle, settings: Settings) -> Result<(), String> {
    let p = settings_path(&app);
    fs::create_dir_all(p.parent().unwrap()).map_err(|e| e.to_string())?;
    fs::write(p, serde_json::to_string_pretty(&settings).unwrap()).map_err(|e| e.to_string())?;
    apply(&app, &settings);
    Ok(())
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn monitors(app: AppHandle) -> Vec<String> {
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .enumerate()
        .map(|(i, m)| format!("Display {} · {}×{}", i + 1, m.size().width, m.size().height))
        .collect()
}

/// Reads Claude Code's own login token (read-only) and asks Anthropic for the 5-hour and weekly usage.
#[tauri::command]
async fn get_usage(app: AppHandle) -> Result<serde_json::Value, String> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    let raw = fs::read_to_string(home.join(".claude").join(".credentials.json"))
        .map_err(|_| "Claude Code login not found".to_string())?;
    let creds: serde_json::Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    let oauth = &creds["claudeAiOauth"];
    let token = oauth["accessToken"].as_str().ok_or("No Claude login token")?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
    if oauth["expiresAt"].as_i64().unwrap_or(i64::MAX) < now {
        return Err("Login expired. Open Claude Code once to refresh it".into());
    }
    let v: serde_json::Value = ureq::get("https://api.anthropic.com/api/oauth/usage")
        .set("Authorization", &format!("Bearer {token}"))
        .set("anthropic-beta", "oauth-2025-04-20")
        .set("User-Agent", "liams-widgets")
        .timeout(Duration::from_secs(15))
        .call()
        .map_err(|e| e.to_string())?
        .into_json()
        .map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "five_hour": v["five_hour"], "seven_day": v["seven_day"] }))
}

#[derive(Serialize)]
struct Wall {
    data: String,
    mw: u32,
    mh: u32,
    x: i32,
    y: i32,
    sf: f64,
}

/// The current desktop wallpaper plus where the widget sits on it, so the widget can blur the exact patch behind it.
#[tauri::command]
fn wallpaper(app: AppHandle) -> Option<Wall> {
    let w = app.get_webview_window(WIDGET)?;
    let m = w.current_monitor().ok()??;
    let (p, mp) = (w.outer_position().ok()?, m.position());
    let file = std::path::PathBuf::from(std::env::var_os("APPDATA")?).join("Microsoft/Windows/Themes/TranscodedWallpaper");
    Some(Wall {
        data: STANDARD.encode(fs::read(file).ok()?),
        mw: m.size().width,
        mh: m.size().height,
        x: p.x - mp.x,
        y: p.y - mp.y,
        sf: m.scale_factor(),
    })
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_main(app)))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .invoke_handler(tauri::generate_handler![get_settings, save_settings, monitors, quit, get_usage, wallpaper])
        .on_window_event(|w, e| {
            if let (WindowEvent::CloseRequested { api, .. }, "main") = (e, w.label()) {
                api.prevent_close(); // keep widgets alive in the tray
                let _ = w.hide();
            }
        })
        .setup(|app| {
            let menu = Menu::with_items(
                app,
                &[
                    &MenuItem::with_id(app, "open", "Open Liam's Widgets", true, None::<&str>)?,
                    &MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?,
                ],
            )?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Liam's Widgets")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "open" => show_main(app),
                    _ => app.exit(0),
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;
            apply(app.handle(), &load(app.handle()));
            if std::env::args().any(|a| a == "--hidden") {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Liam's Widgets");
}
