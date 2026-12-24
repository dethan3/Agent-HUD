use std::{
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{AppHandle, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewWindow};
#[cfg(windows)]
use windows_sys::Win32::UI::{
    Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON},
    WindowsAndMessaging::{GetSystemMetrics, SM_SWAPBUTTON},
};

const COLLAPSED_SIZE: u32 = 56;
const SNAP_DISTANCE: f64 = 8.0;
const EXPANDED_ANCHOR: u32 = 30;

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum OrbView {
    Collapsed,
    Wheel,
    Commands,
}

#[derive(Clone, Copy, Default, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
enum Dock {
    #[default]
    Floating,
    Left,
    Right,
}

#[derive(Clone, Copy, serde::Deserialize, serde::Serialize)]
struct Placement {
    x: i32,
    y: i32,
    dock: Dock,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OrbLayout {
    dock: Dock,
    opens_left: bool,
}

#[derive(serde::Serialize)]
pub(crate) struct OrbDragUpdate {
    #[serde(flatten)]
    layout: OrbLayout,
    finished: bool,
}

pub(crate) struct OrbState {
    placement: Mutex<Option<Placement>>,
    enabled: AtomicBool,
}

impl Default for OrbState {
    fn default() -> Self {
        Self {
            placement: Mutex::new(None),
            enabled: AtomicBool::new(true),
        }
    }
}

fn saved_position(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("orb-position.json"))
}

pub(crate) fn load_position(app: &AppHandle) {
    let Some(position) = saved_position(app)
        .and_then(|path| fs::read(path).ok())
        .and_then(|data| serde_json::from_slice(&data).ok())
    else {
        return;
    };
    if let Ok(mut placement) = app.state::<OrbState>().placement.lock() {
        *placement = Some(position);
    }
}

pub(crate) fn enabled(app: &AppHandle) -> bool {
    app.state::<OrbState>().enabled.load(Ordering::Relaxed)
}

pub(crate) fn set_enabled(app: &AppHandle, visible: bool) {
    app.state::<OrbState>()
        .enabled
        .store(visible, Ordering::Relaxed);
}

fn default_placement(monitor: &Monitor) -> Placement {
    let area = monitor.work_area();
    Placement {
        x: monitor.position().x + monitor.size().width as i32 - 1,
        y: area.position.y + area.size.height as i32 / 2,
        dock: Dock::Right,
    }
}

fn snap_side(x: f64, left: f64, right: f64, scale: f64) -> Dock {
    if x - left <= SNAP_DISTANCE * scale {
        Dock::Left
    } else if right - x <= SNAP_DISTANCE * scale {
        Dock::Right
    } else {
        Dock::Floating
    }
}

fn apply_geometry(
    orb: &WebviewWindow,
    monitor: &Monitor,
    placement: Placement,
    view: OrbView,
) -> tauri::Result<OrbLayout> {
    let left = monitor.position().x;
    let right = left + monitor.size().width as i32;
    let area = monitor.work_area();
    let top = area.position.y;
    let bottom = top + area.size.height as i32;
    let scale = monitor.scale_factor();
    let opens_left = match placement.dock {
        Dock::Left => false,
        Dock::Right => true,
        Dock::Floating => placement.x >= left + (right - left) / 2,
    };
    let (logical_w, logical_h) = match view {
        OrbView::Collapsed => (COLLAPSED_SIZE, COLLAPSED_SIZE),
        OrbView::Wheel => (228, 480),
        OrbView::Commands => (680, 480),
    };
    let w = ((f64::from(logical_w) * scale).round() as i32).min(right - left);
    let h = ((f64::from(logical_h) * scale).round() as i32).min(bottom - top);
    let anchor = (f64::from(EXPANDED_ANCHOR) * scale).round() as i32;

    let x = match placement.dock {
        Dock::Left => left,
        Dock::Right => right - w,
        Dock::Floating => {
            let offset = match view {
                OrbView::Collapsed => w / 2,
                _ if opens_left => w - anchor,
                _ => anchor,
            };
            (placement.x - offset).clamp(left, right - w)
        }
    };
    let y = (placement.y - h / 2).clamp(top, bottom - h);
    let size = PhysicalSize::new(w as u32, h as u32);
    if orb.inner_size()? != size {
        orb.set_size(size)?;
    }
    orb.set_position(PhysicalPosition::new(x, y))?;
    Ok(OrbLayout {
        dock: placement.dock,
        opens_left,
    })
}

pub(crate) fn position(app: &AppHandle, view: OrbView) -> Result<OrbLayout, String> {
    let state = app.state::<OrbState>();
    let saved = *state.placement.lock().map_err(|err| err.to_string())?;
    let orb = app.get_webview_window("orb").ok_or("Missing orb window")?;
    let located = saved.and_then(|placement| {
        app.monitor_from_point(f64::from(placement.x), f64::from(placement.y))
            .ok()
            .flatten()
            .map(|monitor| (monitor, placement))
    });
    let (monitor, placement) = if let Some(located) = located {
        located
    } else {
        let monitor = app
            .primary_monitor()
            .map_err(|err| err.to_string())?
            .ok_or("Missing primary monitor")?;
        let placement = default_placement(&monitor);
        (monitor, placement)
    };
    apply_geometry(&orb, &monitor, placement, view).map_err(|err| err.to_string())
}

#[cfg(windows)]
fn primary_mouse_button_down() -> bool {
    let button = if unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0 {
        VK_RBUTTON
    } else {
        VK_LBUTTON
    };
    (unsafe { GetAsyncKeyState(i32::from(button)) }) < 0
}

#[tauri::command]
pub(crate) fn drag_orb(
    app: AppHandle,
    finished: bool,
    watch_mouse: bool,
) -> Result<OrbDragUpdate, String> {
    if !enabled(&app) {
        return Err("Orb is disabled".into());
    }
    let orb = app.get_webview_window("orb").ok_or("Missing orb window")?;
    let cursor = app.cursor_position().map_err(|err| err.to_string())?;
    #[cfg(windows)]
    let finished = finished || (watch_mouse && !primary_mouse_button_down());
    #[cfg(not(windows))]
    let _ = watch_mouse;
    let monitor = app
        .monitor_from_point(cursor.x, cursor.y)
        .map_err(|err| err.to_string())?
        .ok_or("Cursor is outside all displays")?;
    let left = monitor.position().x;
    let right = left + monitor.size().width as i32;
    let top = monitor.position().y;
    let bottom = top + monitor.size().height as i32;
    let dock = if finished {
        snap_side(
            cursor.x,
            f64::from(left),
            f64::from(right),
            monitor.scale_factor(),
        )
    } else {
        Dock::Floating
    };
    let placement = Placement {
        x: match dock {
            Dock::Left => left,
            Dock::Right => right - 1,
            Dock::Floating => (cursor.x.round() as i32).clamp(left, right - 1),
        },
        y: (cursor.y.round() as i32).clamp(top, bottom - 1),
        dock,
    };
    let layout = apply_geometry(&orb, &monitor, placement, OrbView::Collapsed)
        .map_err(|err| err.to_string())?;
    *app.state::<OrbState>()
        .placement
        .lock()
        .map_err(|err| err.to_string())? = Some(placement);
    if finished {
        if let (Some(path), Ok(data)) = (saved_position(&app), serde_json::to_vec(&placement)) {
            std::thread::spawn(move || {
                if let Some(parent) = path.parent() {
                    if fs::create_dir_all(parent).is_ok() {
                        let _ = fs::write(path, data);
                    }
                }
            });
        }
    }
    Ok(OrbDragUpdate { layout, finished })
}
