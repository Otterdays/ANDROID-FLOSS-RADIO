#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod audio;
mod directory;
mod library;
mod server;
mod stations;

use std::sync::Arc;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri_plugin_window_state::StateFlags;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

const NAME: &str = "FLOSS Radio";

fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Tray commands are handled by the page, which owns playback.
fn send(app: &AppHandle, command: &str) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval(format!("window.dispatchEvent(new CustomEvent('tray',{{detail:'{command}'}}))"));
    }
}

pub fn show_now_playing(app: &AppHandle, title: &str, playing: bool) {
    let text = match (title, playing) {
        ("", _) | (_, false) => NAME.to_string(),
        (t, true) => format!("{} – {NAME}", t.chars().take(100).collect::<String>()),
    };
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_title(&text);
    }
    if let Some(t) = app.tray_by_id("main") {
        let _ = t.set_tooltip(Some(&text));
    }
}

async fn listen(app: Arc<server::App>) -> std::io::Result<(String, tokio::task::JoinHandle<()>)> {
    // Development only: a fixed address, so a browser can open the interface.
    let dev = cfg!(debug_assertions).then(|| std::env::var("FLOSS_RADIO_PORT").ok()).flatten();
    let token = if dev.is_some() { "dev".to_string() } else { format!("{:032x}", rand::random::<u128>()) };
    let port: u16 = dev.and_then(|p| p.parse().ok()).unwrap_or(0);
    let tcp = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    let url = format!("http://{}/{token}/", tcp.local_addr()?);
    let router = server::router(app, &token);
    Ok((url, tokio::spawn(async move {
        let _ = axum::serve(tcp, router).await;
    })))
}

fn main() {
    let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().expect("async runtime");
    if cfg!(debug_assertions) && std::env::args().any(|a| a == "--serve") {
        rt.block_on(async {
            let (url, task) = listen(server::App::new()).await.expect("listen");
            println!("{url}");
            let _ = task.await;
        });
        return;
    }
    let handle = rt.handle().clone();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(
            // Not visibility: quitting from the tray must not start the next run hidden.
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .build(),
        )
        .setup(move |tauri| {
            let state = server::App::new();
            let _ = state.window.set(tauri.handle().clone());
            let (url, _) = handle.block_on(listen(state.clone()))?;
            // First run only; after that the window opens where it was. Generous, because Windows text
            // scaling shrinks the layout without changing the monitor's scale factor.
            let (width, height) = tauri.primary_monitor()?.map_or((1280.0, 800.0), |m| {
                let s = m.size().to_logical::<f64>(m.scale_factor());
                ((s.width * 0.85).min(1640.0), (s.height * 0.85).min(960.0))
            });
            let window = WebviewWindowBuilder::new(tauri, "main", WebviewUrl::External(url.parse()?))
                .title(NAME)
                .inner_size(width, height)
                .min_inner_size(760.0, 480.0)
                .center()
                // keep the sleep timer and alarm on time while the window is hidden
                .additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required --disable-background-timer-throttling")
                .on_navigation(move |u| u.as_str().starts_with(&url))
                .build()?;
            let app = tauri.handle().clone();
            window.on_window_event(move |e| {
                if let WindowEvent::CloseRequested { api, .. } = e {
                    if state.close_to_tray() {
                        api.prevent_close();
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.hide();
                        }
                    } else {
                        state.live.lock().unwrap().stop_recording();
                        app.exit(0);
                    }
                }
            });
            let item = |id: &str, text: &str| MenuItem::with_id(tauri, id, text, true, None::<&str>);
            let menu = Menu::with_items(
                tauri,
                &[
                    &item("show", "Open FLOSS Radio")?,
                    &item("toggle", "Play or stop")?,
                    &item("next", "Next station")?,
                    &item("surprise", "Surprise me")?,
                    &PredefinedMenuItem::separator(tauri)?,
                    &item("quit", "Quit")?,
                ],
            )?;
            TrayIconBuilder::with_id("main")
                .icon(tauri.default_window_icon().ok_or("no icon")?.clone())
                .tooltip(NAME)
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id().as_ref() {
                    "show" => show(app),
                    "quit" => app.exit(0),
                    command => send(app, command),
                })
                .on_tray_icon_event(|t, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        show(t.app_handle());
                    }
                })
                .build(tauri)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running FLOSS Radio");
}
