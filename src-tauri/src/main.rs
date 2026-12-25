#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::{
    io::{BufRead, BufReader},
    process::{Child, Command, Stdio},
    sync::Mutex,
};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
#[cfg(windows)]
mod vault;

struct Backend(Child);
impl Drop for Backend {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
fn main() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let dir = std::env::current_exe()?.parent().ok_or("Missing directory")?.join("runtime");
            #[cfg(windows)]
            let mut cmd = Command::new(dir.join("node.exe"));
            #[cfg(not(windows))]
            let mut cmd = Command::new("node");
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000);
            }
            cmd.env_remove("ICLARE_WINDOWS_SESSIONS");
            #[cfg(windows)]
            let vault_key = app.path().app_local_data_dir().ok().and_then(|dir| {
                let key = vault::open(&dir).ok()?;
                cmd.env("ICLARE_WINDOWS_SESSIONS", dir.join("mail-sessions.sqlite"));
                Some(key)
            });
            let mut backend = Backend(cmd.current_dir(dir).arg("server/local.mjs")
                .env("ICLARE_DESKTOP", "1")
                .env_remove("NODE_OPTIONS")
                .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn()?);
            #[cfg(windows)]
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
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(origin.parse()?))
                .initialization_script(format!("if (location.origin === '{origin}' && window === window.top) window.__iclareLaunch = '{token}';"))
                .title("iClare Mail").inner_size(1260.0, 820.0).min_inner_size(390.0, 540.0)
                .on_navigation(|url| url.origin().ascii_serialization() == "http://127.0.0.1:4198")
                .build()?;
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
