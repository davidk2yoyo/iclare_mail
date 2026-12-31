#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::{
    io::{BufRead, BufReader},
    process::{Child, Command, Stdio},
    sync::Mutex,
};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
#[cfg(windows)]
mod vault;
#[cfg(not(windows))]
#[path = "vault_unix.rs"]
mod vault;
#[cfg(windows)]
mod tray;
#[cfg(windows)]
mod downloads;

struct Backend(Child);
impl Drop for Backend {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
// Fixed window actions. No IPC capability or arbitrary URL is exposed.
fn frame(handle: &tauri::AppHandle, label: &str, url: &str) -> bool {
    let action = match url {
        "http://127.0.0.1:4198/?frame=drag" => "drag",
        "http://127.0.0.1:4198/?frame=minimize" => "minimize",
        "http://127.0.0.1:4198/?frame=maximize" => "maximize",
        "http://127.0.0.1:4198/?frame=close" => "close",
        "http://127.0.0.1:4198/?frame=hide" if label == "main" && cfg!(windows) => "hide",
        "http://127.0.0.1:4198/?frame=show" if label == "main" && cfg!(windows) => "show",
        "http://127.0.0.1:4198/?frame=attention" => "attention",
        _ => return false,
    };
    if let Some(window) = handle.get_webview_window(label) {
        // WebView2 cannot block its navigation callback on the window event loop.
        std::thread::spawn(move || {
            let _ = match action {
                "drag" => window.start_dragging(),
                "minimize" => window.minimize(),
                "maximize" if window.is_maximized().unwrap_or(false) => window.unmaximize(),
                "maximize" => window.maximize(),
                "hide" => window.hide(),
                "show" => window
                    .show()
                    .and_then(|_| window.unminimize())
                    .and_then(|_| window.set_focus()),
                "attention" => {
                    let _ = window.show();
                    let _ = window.unminimize();
                    window.request_user_attention(Some(tauri::UserAttentionType::Informational))
                }
                _ => window.close(),
            };
        });
    }
    true
}
fn main() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let exe = std::env::current_exe()?;
            let base = exe.parent().ok_or("Missing directory")?;
            #[cfg(target_os = "macos")]
            let base = if base.ends_with("Contents/MacOS") {
                base.parent().ok_or("Missing bundle")?.join("Resources")
            } else {
                base.to_path_buf()
            };
            let dir = base.join("runtime");
            #[cfg(windows)]
            let mut cmd = Command::new(dir.join("node.exe"));
            #[cfg(target_os = "macos")]
            let mut cmd = Command::new(dir.join("node"));
            #[cfg(not(any(windows, target_os = "macos")))]
            let mut cmd = Command::new("node");
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000);
            }
            cmd.env_remove("ICLARE_SESSIONS");
            cmd.env_remove("ICLARE_DOWNLOAD_DIR");
            if let Ok(downloads) = app.path().download_dir() {
                cmd.env("ICLARE_DOWNLOAD_DIR", downloads);
            }
            // Without the system store the app still opens and says that
            // accounts last only until it closes.
            let vault_key = app.path().app_local_data_dir().ok().and_then(|dir| {
                let key = vault::open(&dir)
                    .inspect_err(|error| eprintln!("Protected storage: {error}"))
                    .ok()?;
                cmd.env("ICLARE_SESSIONS", dir.join("mail-sessions.sqlite"));
                Some(key)
            });
            let mut backend = Backend(cmd.current_dir(dir).arg("server/local.mjs")
                .env("ICLARE_DESKTOP", "1")
                .env_remove("NODE_OPTIONS")
                .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn()?);
            if let Some(mut key) = vault_key {
                use std::io::Write;
                backend.0.stdin.as_mut().ok_or("Missing private pipe")?.write_all(&key)?;
                key.fill(0);
            }
            // Do not navigate to another process if the port was already in use.
            let mut ready = String::new();
            BufReader::new(backend.0.stdout.take().ok_or("Missing pipe")?).read_line(&mut ready)?;
            let (origin, token) = ready.trim().split_once(' ').ok_or("Missing launch token")?;
            if origin != "http://127.0.0.1:4198" || token.len() != 64 || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err("Local mail service failed to start".into());
            }
            app.manage(Mutex::new(Some(backend)));
            let init = format!("if (location.origin === '{origin}' && window === window.top) {{ window.__iclareLaunch = '{token}'; window.__iclareWindows = true; window.__iclareDownloadEvents = {}; window.__iclareFrame = window.__iclareDownloadEvents; }}", cfg!(windows));
            let handle = app.handle().clone();
            let _main = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(origin.parse()?))
                .decorations(!cfg!(windows))
                .initialization_script(init.clone())
                .title("iClare Mail").inner_size(1260.0, 820.0).min_inner_size(390.0, 540.0)
                .on_navigation(move |url| {
                    if frame(&handle, "main", url.as_str()) { return false; }
                    if let Some(id) = url.as_str().strip_prefix("http://127.0.0.1:4198/?draft=") {
                        if id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit()) {
                            let label = format!("draft-{id}");
                            let close_url = format!("http://127.0.0.1:4198/?close={id}");
                            let (app, target, script) = (handle.clone(), url.clone(), init.clone());
                            // WebView2 creation must not block its own event loop.
                            std::thread::spawn(move || {
                                let (owner, name) = (app.clone(), label.clone());
                                let draft = WebviewWindowBuilder::new(&app, label, WebviewUrl::External(target.clone()))
                                    .decorations(!cfg!(windows))
                                    .initialization_script(script)
                                    .title("iClare Mail").inner_size(860.0, 730.0).min_inner_size(390.0, 480.0)
                                    .on_navigation(move |next| {
                                        if frame(&owner, &name, next.as_str()) { return false; }
                                        if next.as_str() == close_url {
                                            let (owner, name) = (owner.clone(), name.clone());
                                            std::thread::spawn(move || {
                                                if let Some(window) = owner.get_webview_window(&name) {
                                                    let _ = window.destroy();
                                                }
                                            });
                                        }
                                        next == &target
                                    })
                                    .build();
                                if let Ok(window) = draft {
                                    let view = window.clone();
                                    window.on_window_event(move |event| {
                                        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                                            api.prevent_close();
                                            let _ = view.eval("window.dispatchEvent(new Event('iclare-close'))");
                                        }
                                    });
                                }
                            });
                        }
                        return false;
                    }
                    url.origin().ascii_serialization() == "http://127.0.0.1:4198"
                })
                .build()?;
            #[cfg(windows)]
            downloads::observe(&_main);
            #[cfg(windows)]
            tray::setup(app)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("iClare Mail could not start its backend. Check the runtime and TCP port 4198.");
    app.run(|app, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(state) = app.try_state::<Mutex<Option<Backend>>>() {
                state.lock().unwrap().take();
            }
        }
    });
}
