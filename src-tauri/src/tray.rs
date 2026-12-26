// SPDX-License-Identifier: Apache-2.0
use std::{os::windows::process::CommandExt, process::Command};
use tauri::{menu::{CheckMenuItem,Menu,MenuItem},tray::TrayIconBuilder,Manager};

// Only change the current user's startup preference on a click in the native menu.
fn startup(action: &str) -> bool {
    let Ok(root) = std::env::var("SystemRoot") else {return false};
    let mut reg = Command::new(std::path::Path::new(&root).join("System32").join("reg.exe"));
    reg.creation_flags(0x08000000).args([action, r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run", "/v", "iClareMail"]);
    if action == "add" {
        let Ok(path) = std::env::current_exe() else {return false};
        reg.args(["/t", "REG_SZ", "/d", &format!("\"{}\"",path.display()), "/f"]);
    } else if action == "delete" {
        reg.arg("/f");
    }
    reg.output().is_ok_and(|result|result.status.success())
}
pub fn setup(app: &tauri::App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app,"open","Abrir / Open iClare Mail",true,None::<&str>)?;
    let hide = MenuItem::with_id(app,"hide","Ocultar / Hide",true,None::<&str>)?;
    let login = CheckMenuItem::with_id(app,"login","Iniciar con Windows / Start at login",true,startup("query"),None::<&str>)?;
    let exit = MenuItem::with_id(app,"exit","Salir / Quit",true,None::<&str>)?;
    let menu = Menu::with_items(app, &[&show,&hide,&login,&exit])?;
    let mut tray=TrayIconBuilder::new().tooltip("iClare Mail").menu(&menu);
    if let Some(icon)=app.default_window_icon(){tray=tray.icon(icon.clone());}
    tray.on_menu_event(move |handle,event| {
        if let Some(view)=handle.get_webview_window("main"){
            match event.id.as_ref(){
                "open"=>{let _=view.show();let _=view.unminimize();let _=view.set_focus();},
                "hide"=>{let _=view.hide();},
                "login"=>{if let Ok(on)=login.is_checked(){startup(if on {"add"}else{"delete"});let _=login.set_checked(startup("query"));}},
                "exit"=>{let _=view.close();},
                _=>{}
            }
        }
    }).build(app)?;
    Ok(())
}
