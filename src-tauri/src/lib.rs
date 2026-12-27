use serde::Serialize;
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder,
    WindowEvent,
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MonitorDto {
    index: usize,
    name: String,
    width: u32,
    height: u32,
    x: i32,
    y: i32,
    is_primary: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopStatusDto {
    port: u16,
    public_url: Option<String>,
    tunnel_status: String,
    screen_open: bool,
    screen_fullscreen: bool,
    audio_proxy_ready: bool,
    monitors: Vec<MonitorDto>,
}

fn list_monitors(app: &AppHandle) -> Vec<MonitorDto> {
    let primary = app.primary_monitor().ok().flatten();
    let primary_pos = primary.as_ref().map(|m| (m.position().x, m.position().y));

    app.available_monitors()
        .unwrap_or_default()
        .into_iter()
        .enumerate()
        .map(|(index, m)| {
            let pos = m.position();
            let size = m.size();
            let is_primary = primary_pos
                .map(|(px, py)| px == pos.x && py == pos.y)
                .unwrap_or(index == 0);
            let name = m
                .name()
                .cloned()
                .filter(|n| !n.trim().is_empty())
                .unwrap_or_else(|| {
                    if is_primary {
                        format!("Экран {} (основной)", index + 1)
                    } else {
                        format!("Экран {} (ТВ / внешний)", index + 1)
                    }
                });
            MonitorDto {
                index,
                name,
                width: size.width,
                height: size.height,
                x: pos.x,
                y: pos.y,
                is_primary,
            }
        })
        .collect()
}

#[tauri::command]
fn get_desktop_status(app: AppHandle) -> DesktopStatusDto {
    let screen_win = app.get_webview_window("screen");
    let screen_open = screen_win.is_some();
    let screen_fullscreen = screen_win
        .as_ref()
        .and_then(|w| w.is_fullscreen().ok())
        .unwrap_or(false);

    DesktopStatusDto {
        port: 0,
        public_url: None,
        tunnel_status: "cloud".to_string(),
        screen_open,
        screen_fullscreen,
        audio_proxy_ready: false,
        monitors: list_monitors(&app),
    }
}

#[tauri::command]
async fn open_screen_window(
    app: AppHandle,
    url: String,
    monitor_index: Option<usize>,
    fullscreen: Option<bool>,
) -> Result<(), String> {
    let parsed: tauri::Url = url
        .parse()
        .map_err(|e| format!("Invalid screen URL: {e}"))?;

    let monitors = app.available_monitors().unwrap_or_default();
    let target_monitor = if let Some(idx) = monitor_index {
        monitors.get(idx).cloned()
    } else if monitors.len() > 1 {
        let primary = app.primary_monitor().ok().flatten();
        let primary_pos = primary.as_ref().map(|m| (m.position().x, m.position().y));
        monitors
            .iter()
            .find(|m| primary_pos != Some((m.position().x, m.position().y)))
            .cloned()
            .or_else(|| monitors.get(1).cloned())
    } else {
        monitors.first().cloned()
    };

    let want_fullscreen = fullscreen.unwrap_or(monitors.len() > 1);

    if let Some(existing) = app.get_webview_window("screen") {
        let _ = existing.navigate(parsed);
        if let Some(mon) = target_monitor {
            let pos = mon.position();
            let _ = existing.set_fullscreen(false);
            let _ = existing.set_position(PhysicalPosition::new(pos.x + 20, pos.y + 20));
            if want_fullscreen {
                let _ = existing.set_fullscreen(true);
            }
        }
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let mut builder = WebviewWindowBuilder::new(&app, "screen", WebviewUrl::External(parsed))
        .title("Эфир — Второй экран (ТВ)")
        .inner_size(1280.0, 720.0)
        .min_inner_size(800.0, 500.0)
        .resizable(true)
        .focused(true)
        .additional_browser_args("--autoplay-policy=no-user-gesture-required");

    if let Some(ref mon) = target_monitor {
        let pos = mon.position();
        let size = mon.size();
        builder = builder.position(pos.x as f64 + 40.0, pos.y as f64 + 40.0);
        if !want_fullscreen {
            let w = (size.width as f64 * 0.85).clamp(960.0, 1440.0);
            let h = (size.height as f64 * 0.85).clamp(540.0, 900.0);
            builder = builder.inner_size(w, h);
        }
    }

    let win = builder
        .build()
        .map_err(|e| format!("Не удалось открыть окно Второго экрана: {e}"))?;

    if let Some(mon) = target_monitor {
        let pos = mon.position();
        let size = mon.size();
        if want_fullscreen {
            let _ = win.set_position(PhysicalPosition::new(pos.x, pos.y));
            let _ = win.set_size(PhysicalSize::new(size.width, size.height));
            let _ = win.set_fullscreen(true);
        }
    }

    Ok(())
}

#[tauri::command]
async fn close_screen_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("screen") {
        win.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn toggle_screen_fullscreen(app: AppHandle) -> Result<bool, String> {
    let win = app
        .get_webview_window("screen")
        .ok_or_else(|| "Окно Второго экрана не открыто".to_string())?;
    let next = !win.is_fullscreen().unwrap_or(false);
    win.set_fullscreen(next).map_err(|e| e.to_string())?;
    Ok(next)
}

#[tauri::command]
async fn move_screen_to_monitor(app: AppHandle, monitor_index: usize) -> Result<(), String> {
    let win = app
        .get_webview_window("screen")
        .ok_or_else(|| "Окно Второго экрана не открыто".to_string())?;
    let monitors = app.available_monitors().unwrap_or_default();
    let mon = monitors
        .get(monitor_index)
        .ok_or_else(|| "Монитор не найден".to_string())?;
    let was_fs = win.is_fullscreen().unwrap_or(false);
    if was_fs {
        let _ = win.set_fullscreen(false);
    }
    let pos = mon.position();
    let _ = win.set_position(PhysicalPosition::new(pos.x + 24, pos.y + 24));
    if was_fs {
        let _ = win.set_fullscreen(true);
    }
    Ok(())
}

#[tauri::command]
fn restart_tunnel() -> Result<(), String> {
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { .. } = event {
                    if let Some(screen) = window.app_handle().get_webview_window("screen") {
                        let _ = screen.close();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_desktop_status,
            open_screen_window,
            close_screen_window,
            toggle_screen_fullscreen,
            move_screen_to_monitor,
            restart_tunnel,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Efir Desktop");
}
