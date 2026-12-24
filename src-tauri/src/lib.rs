#[cfg(target_os = "macos")]
mod macos;
mod orb;

#[cfg(not(target_os = "macos"))]
use enigo::{Direction, Enigo, Key, Keyboard, Settings};
use orb::{drag_orb, OrbLayout, OrbState, OrbView};
use std::{sync::Mutex, thread, time::Duration};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent,
};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
#[cfg(windows)]
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    UI::{
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{
            GetForegroundWindow, GetWindowThreadProcessId, SetForegroundWindow, MA_NOACTIVATE,
            WM_MOUSEACTIVATE, WM_NCDESTROY,
        },
    },
};

#[derive(Default)]
struct PasteState {
    transaction: Mutex<()>,
    #[cfg(windows)]
    orb_target: Mutex<Option<usize>>,
    #[cfg(windows)]
    main_target: Mutex<Option<usize>>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "snake_case")]
enum PasteOutcome {
    ShortcutSent,
    #[cfg(not(target_os = "macos"))]
    Copied,
    #[cfg(target_os = "macos")]
    CopiedNeedsAccessibility,
    #[cfg(target_os = "macos")]
    CopiedNoTarget,
}

#[cfg(windows)]
unsafe extern "system" fn orb_window_proc(
    window: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    subclass_id: usize,
    _: usize,
) -> LRESULT {
    if message == WM_MOUSEACTIVATE {
        // Deliver the click while leaving keyboard focus in the target application.
        return MA_NOACTIVATE as LRESULT;
    }
    if message == WM_NCDESTROY {
        unsafe { RemoveWindowSubclass(window, Some(orb_window_proc), subclass_id) };
    }
    unsafe { DefSubclassProc(window, message, wparam, lparam) }
}

#[cfg(windows)]
fn external_foreground_window() -> Option<usize> {
    let window = unsafe { GetForegroundWindow() };
    if window.is_null() {
        return None;
    }
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(window, &mut pid) };
    (pid != 0 && pid != std::process::id()).then_some(window as usize)
}

#[cfg(windows)]
fn remember_main_target(app: &AppHandle) {
    if let Some(window) = external_foreground_window() {
        if let Ok(mut target) = app.state::<PasteState>().main_target.lock() {
            *target = Some(window);
        }
    }
}

#[cfg(windows)]
fn wait_for_paste_target(preferred: Option<usize>) -> Option<usize> {
    for _ in 0..20 {
        if let Some(window) = external_foreground_window() {
            if preferred.is_none() || preferred == Some(window) {
                return Some(window);
            }
        }
        thread::sleep(Duration::from_millis(15));
    }
    None
}

struct TrayItems {
    show: MenuItem<tauri::Wry>,
    orb: CheckMenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

fn tray_labels(lang: &str) -> (&'static str, &'static str, &'static str) {
    if lang == "en" {
        ("Show Main Window", "Show Floating Orb", "Quit Agent HUD")
    } else {
        ("显示主窗口", "显示悬浮球", "退出 Agent HUD")
    }
}

#[tauri::command]
fn show_main_window(app: AppHandle) {
    #[cfg(windows)]
    remember_main_target(&app);
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[tauri::command]
fn set_orb_view(app: AppHandle, view: OrbView) -> Result<OrbLayout, String> {
    #[cfg(windows)]
    if let Ok(mut target) = app.state::<PasteState>().orb_target.lock() {
        match view {
            OrbView::Collapsed => *target = None,
            OrbView::Wheel => {
                if let Some(window) = external_foreground_window() {
                    *target = Some(window);
                }
            }
            OrbView::Commands => {}
        }
    }
    orb::position(&app, view)
}

#[tauri::command]
fn set_orb_visible(app: AppHandle, visible: bool) {
    apply_orb_visibility(&app, visible);
}

fn apply_orb_visibility(app: &AppHandle, visible: bool) {
    orb::set_enabled(app, visible);
    if let Some(items) = app.try_state::<TrayItems>() {
        let _ = items.orb.set_checked(visible);
    }
    if let Some(window) = app.get_webview_window("orb") {
        if visible {
            let _ = orb::position(app, OrbView::Collapsed);
            let _ = window.show();
        } else {
            let _ = window.hide();
        }
    }
    let _ = app.emit("orb-toggled", visible);
}

#[tauri::command]
fn update_tray_language(app: AppHandle, lang: String) {
    if let Some(items) = app.try_state::<TrayItems>() {
        let (show, orb, quit) = tray_labels(&lang);
        let _ = items.show.set_text(show);
        let _ = items.orb.set_text(orb);
        let _ = items.quit.set_text(quit);
    }
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[cfg(not(target_os = "macos"))]
fn send_paste_shortcut(enigo: &mut Enigo, paste_mode: &str) -> bool {
    let (modifiers, key): (&[Key], Key) = match paste_mode {
        "shift_insert" => (&[Key::Shift], Key::Insert),
        "ctrl_shift_v" => (&[Key::Control, Key::Shift], Key::Unicode('v')),
        _ => (&[Key::Control], Key::Unicode('v')),
    };

    let mut pressed = 0;
    for &modifier in modifiers {
        if enigo.key(modifier, Direction::Press).is_err() {
            break;
        }
        pressed += 1;
    }

    let mut sent = pressed == modifiers.len() && enigo.key(key, Direction::Click).is_ok();
    for &modifier in modifiers[..pressed].iter().rev() {
        if enigo.key(modifier, Direction::Release).is_err() {
            sent = false;
        }
    }
    sent
}

#[tauri::command]
async fn copy_command(app: AppHandle, cmd: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<PasteState>();
        let _transaction = state.transaction.lock().map_err(|err| err.to_string())?;
        app.clipboard()
            .write_text(cmd)
            .map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
async fn paste_command(
    app: AppHandle,
    window: tauri::WebviewWindow,
    cmd: String,
    auto_enter: bool,
    #[allow(unused_variables)] paste_mode: String,
) -> Result<PasteOutcome, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<PasteState>();
        let _transaction = state.transaction.lock().map_err(|err| err.to_string())?;
        let clipboard = app.clipboard();
        let previous = clipboard.read_text().ok();
        clipboard
            .write_text(cmd.as_str())
            .map_err(|err| err.to_string())?;

        let from_orb = window.label() == "orb";
        #[cfg(windows)]
        let preferred_target = {
            let remembered = if from_orb {
                state
                    .orb_target
                    .lock()
                    .ok()
                    .and_then(|mut target| target.take())
            } else {
                state
                    .main_target
                    .lock()
                    .ok()
                    .and_then(|mut target| target.take())
            };
            let current = external_foreground_window();
            let mut preferred = current.or(remembered);
            if current.is_none() {
                if let Some(window) = remembered {
                    // Request activation while the HUD still owns the foreground.
                    if unsafe { SetForegroundWindow(window as _) } == 0 {
                        preferred = None;
                    }
                }
            }
            preferred
        };

        let clipboard_has_command = || clipboard.read_text().ok().as_deref() == Some(cmd.as_str());

        #[cfg(target_os = "macos")]
        let outcome = macos::paste(&app, window, cmd.clone(), auto_enter);

        #[cfg(not(target_os = "macos"))]
        let outcome = {
            let _ = window.hide();
            #[cfg(windows)]
            let target = wait_for_paste_target(preferred_target);
            #[cfg(not(windows))]
            thread::sleep(Duration::from_millis(90));
            let target_ready = || {
                #[cfg(windows)]
                return target.is_some() && external_foreground_window() == target;
                #[cfg(not(windows))]
                true
            };

            let mut shortcut_sent = false;
            if target_ready() && clipboard_has_command() {
                if let Ok(mut enigo) = Enigo::new(&Settings::default()) {
                    shortcut_sent = send_paste_shortcut(&mut enigo, &paste_mode);
                    if auto_enter && shortcut_sent {
                        thread::sleep(Duration::from_millis(35));
                        if target_ready() {
                            let _ = enigo.key(Key::Return, Direction::Click);
                        }
                    }
                }
            }
            if shortcut_sent {
                PasteOutcome::ShortcutSent
            } else {
                PasteOutcome::Copied
            }
        };

        let shortcut_sent = matches!(outcome, PasteOutcome::ShortcutSent);
        if shortcut_sent {
            #[cfg(target_os = "macos")]
            thread::sleep(Duration::from_millis(750));
            #[cfg(not(target_os = "macos"))]
            thread::sleep(Duration::from_millis(250));
            if let Some(text) = previous {
                if clipboard_has_command() {
                    let _ = clipboard.write_text(text);
                }
            }
        }

        if from_orb {
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || {
                if orb::enabled(&handle) {
                    let _ = orb::position(&handle, OrbView::Collapsed);
                    if let Some(window) = handle.get_webview_window("orb") {
                        let _ = window.show();
                    }
                }
            });
        }

        if shortcut_sent || clipboard_has_command() {
            Ok(outcome)
        } else {
            Err("Clipboard changed before paste".to_string())
        }
    })
    .await
    .map_err(|err| err.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(PasteState::default())
        .manage(OrbState::default())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let handle = app.handle().clone();

            #[cfg(target_os = "macos")]
            macos::track_previous_application(&handle);
            orb::load_position(&handle);
            let _ = orb::position(&handle, OrbView::Collapsed);
            #[cfg(target_os = "macos")]
            if let Some(main) = app.get_webview_window("main") {
                main.set_shadow(false)?;
            }
            #[cfg(windows)]
            if let Some(orb) = app.get_webview_window("orb") {
                let hwnd = orb.hwnd()?;
                if unsafe { SetWindowSubclass(hwnd.0, Some(orb_window_proc), 1, 0) } == 0 {
                    eprintln!("Could not disable mouse activation for the floating orb");
                }
            }

            // Intercept main window close -> hide to tray instead of quitting
            if let Some(main_win) = app.get_webview_window("main") {
                let win_clone = main_win.clone();
                #[cfg(windows)]
                let focus_handle = handle.clone();
                main_win.on_window_event(move |event| match event {
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        let _ = win_clone.hide();
                    }
                    #[cfg(windows)]
                    WindowEvent::Focused(false) => {
                        if let Ok(mut target) =
                            focus_handle.state::<PasteState>().main_target.lock()
                        {
                            *target = None;
                        }
                    }
                    _ => {}
                });
            }

            // Build System Tray
            let (show, orb, quit) = tray_labels("zh");
            let items = TrayItems {
                show: MenuItem::with_id(app, "show", show, true, None::<&str>)?,
                orb: CheckMenuItem::with_id(
                    app,
                    "toggle_orb",
                    orb,
                    true,
                    orb::enabled(&handle),
                    None::<&str>,
                )?,
                quit: MenuItem::with_id(app, "quit", quit, true, None::<&str>)?,
            };
            let sep = PredefinedMenuItem::separator(app)?;
            let menu = Menu::with_items(app, &[&items.show, &items.orb, &sep, &items.quit])?;
            app.manage(items);
            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .menu(&menu)
                .tooltip("Agent HUD")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        #[cfg(windows)]
                        remember_main_target(app);
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "toggle_orb" => {
                        apply_orb_visibility(app, !orb::enabled(app));
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        #[cfg(windows)]
                        remember_main_target(app);
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            tray_builder.build(app)?;

            // Global shortcut: Alt + Shift + Space (avoids Alt+Space conflict with Windows/PowerToys)
            let shortcut = Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::Space);
            let sc_handle = handle.clone();
            let _ = app
                .global_shortcut()
                .on_shortcut(shortcut, move |_app, _sc, event| {
                    if event.state() == ShortcutState::Pressed {
                        if let Some(win) = sc_handle.get_webview_window("main") {
                            if win.is_visible().unwrap_or(false) {
                                let _ = win.hide();
                            } else {
                                #[cfg(windows)]
                                remember_main_target(&sc_handle);
                                let _ = win.show();
                                let _ = win.set_focus();
                            }
                        }
                    }
                });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            copy_command,
            paste_command,
            show_main_window,
            drag_orb,
            set_orb_view,
            set_orb_visible,
            update_tray_language,
            quit_app
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
