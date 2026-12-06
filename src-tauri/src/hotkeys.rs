//! System-wide Global Media Hotkeys manager (0% idle CPU, zero extra crates).
//!
//! On Windows, registers system-wide `Ctrl + Alt + ...` shortcuts via Win32 `RegisterHotKey`
//! on a dedicated message-loop thread that sleeps cleanly on `GetMessageW` until pressed or stopped:
//! - `Ctrl + Alt + Space` : Play / Pause (`toggle-play`)
//! - `Ctrl + Alt + Right` : Next track (`next`)
//! - `Ctrl + Alt + Left`  : Previous track (`prev`)
//! - `Ctrl + Alt + L`     : Like / Unlike current track (`toggle-like`)
//! - `Ctrl + Alt + M`     : Toggle Floating Mini Player (`toggle-mini-player`)

use std::sync::{Arc, Mutex};
use tauri::AppHandle;

#[cfg(target_os = "windows")]
mod imp {
    use super::*;
    use std::ffi::c_void;
    use std::sync::mpsc;
    use std::thread::JoinHandle;
    use tauri::Emitter;
    use tracing::{info, warn};

    const MOD_ALT: u32 = 0x0001;
    const MOD_CONTROL: u32 = 0x0002;
    const MOD_NOREPEAT: u32 = 0x4000;
    const WM_HOTKEY: u32 = 0x0312;
    const WM_QUIT: u32 = 0x0012;

    const VK_SPACE: u32 = 0x20;
    const VK_LEFT: u32 = 0x25;
    const VK_RIGHT: u32 = 0x27;
    const VK_L: u32 = 0x4C;
    const VK_M: u32 = 0x4D;

    const HOTKEYS: &[(i32, u32, u32, &str)] = &[
        (1, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_SPACE, "toggle-play"),
        (2, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_RIGHT, "next"),
        (3, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_LEFT, "prev"),
        (4, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_L, "toggle-like"),
        (5, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_M, "toggle-mini-player"),
    ];

    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    struct Msg {
        hwnd: *mut c_void,
        message: u32,
        wparam: usize,
        lparam: isize,
        time: u32,
        pt: Point,
        lprivate: u32,
    }

    extern "system" {
        fn RegisterHotKey(hwnd: *mut c_void, id: i32, fs_modifiers: u32, vk: u32) -> i32;
        fn UnregisterHotKey(hwnd: *mut c_void, id: i32) -> i32;
        fn GetMessageW(
            lp_msg: *mut Msg,
            hwnd: *mut c_void,
            msg_filter_min: u32,
            msg_filter_max: u32,
        ) -> i32;
        fn PostThreadMessageW(id_thread: u32, msg: u32, wparam: usize, lparam: isize) -> i32;
        fn GetCurrentThreadId() -> u32;
    }

    pub struct Worker {
        thread_id: u32,
        join: Option<JoinHandle<()>>,
    }

    impl Worker {
        pub fn start(app: AppHandle) -> Self {
            let (tx, rx) = mpsc::channel::<u32>();
            let join = std::thread::spawn(move || unsafe {
                let tid = GetCurrentThreadId();
                let mut registered_ids = Vec::new();
                for &(id, mods, vk, name) in HOTKEYS {
                    if RegisterHotKey(std::ptr::null_mut(), id, mods, vk) != 0 {
                        registered_ids.push(id);
                    } else {
                        warn!("Could not register global hotkey '{name}' (already in use)");
                    }
                }
                let _ = tx.send(tid);
                info!("Global hotkeys thread active ({} shortcuts registered)", registered_ids.len());

                let mut msg: Msg = std::mem::zeroed();
                while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                    if msg.message == WM_HOTKEY {
                        let id = msg.wparam as i32;
                        if let Some(&(_, _, _, action)) = HOTKEYS.iter().find(|h| h.0 == id) {
                            let _ = app.emit("global-hotkey", action);
                        }
                    }
                }

                for id in registered_ids {
                    UnregisterHotKey(std::ptr::null_mut(), id);
                }
                info!("Global hotkeys thread stopped cleanly");
            });

            let thread_id = rx.recv().unwrap_or(0);
            Self {
                thread_id,
                join: Some(join),
            }
        }

        pub fn stop(&mut self) {
            if self.thread_id != 0 {
                unsafe {
                    PostThreadMessageW(self.thread_id, WM_QUIT, 0, 0);
                }
                self.thread_id = 0;
            }
            if let Some(j) = self.join.take() {
                let _ = j.join();
            }
        }
    }

    impl Drop for Worker {
        fn drop(&mut self) {
            self.stop();
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use super::*;

    pub struct Worker;

    impl Worker {
        pub fn start(_app: AppHandle) -> Self {
            Self
        }
        pub fn stop(&mut self) {}
    }
}

#[derive(Clone)]
pub struct GlobalHotkeyManager {
    worker: Arc<Mutex<Option<imp::Worker>>>,
}

impl GlobalHotkeyManager {
    pub fn new() -> Self {
        Self {
            worker: Arc::new(Mutex::new(None)),
        }
    }

    pub fn set_enabled(&self, app: &AppHandle, enabled: bool) {
        let mut guard = match self.worker.lock() {
            Ok(g) => g,
            Err(_) => return,
        };
        if enabled {
            if guard.is_none() {
                *guard = Some(imp::Worker::start(app.clone()));
            }
        } else if let Some(mut w) = guard.take() {
            w.stop();
        }
    }

    pub fn shutdown(&self) {
        if let Ok(mut guard) = self.worker.lock() {
            if let Some(mut w) = guard.take() {
                w.stop();
            }
        }
    }
}
