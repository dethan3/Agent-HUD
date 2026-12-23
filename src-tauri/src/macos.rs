use block2::RcBlock;
use core_graphics::{
    event::{CGEvent, CGEventFlags, CGEventTapLocation, KeyCode},
    event_source::{CGEventSource, CGEventSourceStateID},
};
use objc2::{rc::Retained, MainThreadMarker};
use objc2_app_kit::{
    NSApplication, NSApplicationActivationOptions, NSRunningApplication, NSWorkspace,
    NSWorkspaceApplicationKey, NSWorkspaceDidDeactivateApplicationNotification,
};
use objc2_foundation::{NSNotification, NSOperationQueue};
use std::{
    ptr::NonNull,
    sync::{mpsc, Arc, Mutex},
    thread,
    time::Duration,
};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_clipboard_manager::ClipboardExt;

use super::PasteOutcome;

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> bool;
}

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGPreflightPostEventAccess() -> bool;
}

fn on_main<T: Send + 'static>(
    app: &AppHandle,
    work: impl FnOnce(MainThreadMarker) -> T + Send + 'static,
) -> Option<T> {
    let (send, receive) = mpsc::sync_channel(1);
    app.run_on_main_thread(move || {
        if let Some(main_thread) = MainThreadMarker::new() {
            let _ = send.send(work(main_thread));
        }
    })
    .ok()?;
    receive.recv().ok()
}

type LastApplication = Arc<Mutex<Option<Retained<NSRunningApplication>>>>;

fn is_external(app: &NSRunningApplication) -> bool {
    let pid = app.processIdentifier();
    pid > 0 && pid != std::process::id() as i32 && !app.isTerminated()
}

pub(crate) fn track_previous_application(app: &AppHandle) {
    let workspace = NSWorkspace::sharedWorkspace();
    let last: LastApplication = Arc::new(Mutex::new(
        workspace
            .frontmostApplication()
            .filter(|app| is_external(app)),
    ));
    let previous = Arc::clone(&last);
    let observer = RcBlock::new(move |notification: NonNull<NSNotification>| {
        // The notification center keeps the notification alive for this callback.
        let notification = unsafe { notification.as_ref() };
        let running = notification
            .userInfo()
            .and_then(|info| info.objectForKey(unsafe { NSWorkspaceApplicationKey }))
            .and_then(|object| object.downcast::<NSRunningApplication>().ok());
        if let Some(running) = running.filter(|app| is_external(app)) {
            if let Ok(mut last) = previous.lock() {
                *last = Some(running);
            }
        }
    });
    // The workspace notification center retains the observer for the process lifetime.
    unsafe {
        workspace
            .notificationCenter()
            .addObserverForName_object_queue_usingBlock(
                Some(NSWorkspaceDidDeactivateApplicationNotification),
                None,
                Some(&NSOperationQueue::mainQueue()),
                &observer,
            );
    }
    app.manage(last);
}

fn is_frontmost(pid: i32) -> bool {
    NSWorkspace::sharedWorkspace()
        .frontmostApplication()
        .is_some_and(|app| app.processIdentifier() == pid)
}

fn post_key(keycode: u16, flags: CGEventFlags) -> Option<()> {
    let source = CGEventSource::new(CGEventSourceStateID::CombinedSessionState).ok()?;
    let key_down = CGEvent::new_keyboard_event(source.clone(), keycode, true).ok()?;
    let key_up = CGEvent::new_keyboard_event(source, keycode, false).ok()?;
    for event in [key_down, key_up] {
        event.set_flags(flags);
        event.post(CGEventTapLocation::HID);
    }
    Some(())
}

pub(crate) fn paste(
    app: &AppHandle,
    window: WebviewWindow,
    cmd: String,
    auto_enter: bool,
) -> PasteOutcome {
    let source = window.clone();
    let last = Arc::clone(&app.state::<LastApplication>());
    let Some(prepared) = on_main(app, move |main_thread| {
        if !unsafe { AXIsProcessTrusted() }
            || (objc2::available!(macos = 10.15) && !unsafe { CGPreflightPostEventAccess() })
        {
            return Err(PasteOutcome::CopiedNeedsAccessibility);
        }
        let target = NSWorkspace::sharedWorkspace()
            .frontmostApplication()
            .filter(|app| is_external(app))
            .or_else(|| last.lock().ok()?.clone().filter(|app| is_external(app)))
            .ok_or(PasteOutcome::CopiedNoTarget)?;

        let application = NSApplication::sharedApplication(main_thread);
        if application.isActive() {
            if objc2::available!(macos = 14.0) {
                application.yieldActivationToApplication(&target);
                target.activateFromApplication_options(
                    &NSRunningApplication::currentApplication(),
                    NSApplicationActivationOptions::empty(),
                );
            } else {
                #[allow(deprecated)]
                target
                    .activateWithOptions(NSApplicationActivationOptions::ActivateIgnoringOtherApps);
            }
        }
        source.hide().map_err(|_| PasteOutcome::CopiedNoTarget)?;
        Ok(target.processIdentifier())
    }) else {
        return PasteOutcome::CopiedNoTarget;
    };
    let pid = match prepared {
        Ok(pid) => pid,
        Err(outcome) => return outcome,
    };

    let target_ready = (0..25).any(|_| {
        thread::sleep(Duration::from_millis(20));
        on_main(app, move |_| is_frontmost(pid)).unwrap_or(false)
    });

    let handle = app.clone();
    let sent = target_ready
        && on_main(app, move |_| {
            if !is_frontmost(pid)
                || handle.clipboard().read_text().ok().as_deref() != Some(cmd.as_str())
            {
                return false;
            }
            post_key(KeyCode::ANSI_V, CGEventFlags::CGEventFlagCommand).is_some()
        })
        .unwrap_or(false);

    if sent && auto_enter {
        thread::sleep(Duration::from_millis(35));
        on_main(app, move |_| {
            if is_frontmost(pid) {
                let _ = post_key(KeyCode::RETURN, CGEventFlags::empty());
            }
        });
    }

    if sent {
        PasteOutcome::ShortcutSent
    } else {
        if window.label() == "main" {
            on_main(app, move |_| {
                let _ = window.show();
            });
        }
        PasteOutcome::CopiedNoTarget
    }
}
