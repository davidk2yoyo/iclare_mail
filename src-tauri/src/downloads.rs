// SPDX-License-Identifier: Apache-2.0
// Observe only. WebView2 keeps its own UI, destination, collision and safety handling.
use tauri::{Manager, WebviewWindow};
use webview2_com::{
    take_pwstr, DownloadStartingEventHandler, StateChangedEventHandler,
    Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_4, COREWEBVIEW2_DOWNLOAD_STATE, COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED,
        COREWEBVIEW2_DOWNLOAD_STATE_IN_PROGRESS,
    },
};
use windows::core::{Interface, PWSTR};

pub fn observe(window: &WebviewWindow) {
    let app = window.app_handle().clone();
    let _ = window.with_webview(move |view| {
        // These COM objects belong to the webview thread. Do not hold a reference
        // to the window or operation in their own callbacks.
        unsafe {
            let Ok(core) = view.controller().CoreWebView2() else { return };
            let Ok(core) = core.cast::<ICoreWebView2_4>() else { return };
            let handler = DownloadStartingEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let operation = args.DownloadOperation()?;
                let mut raw = PWSTR::null();
                operation.Uri(&mut raw)?;
                let url = take_pwstr(raw);
                if !url.starts_with("blob:http://127.0.0.1:4198/") {
                    return Ok(());
                }
                let app = app.clone();
                let changed = StateChangedEventHandler::create(Box::new(move |op, _| {
                    let Some(op) = op else { return Ok(()) };
                    let mut state = COREWEBVIEW2_DOWNLOAD_STATE::default();
                    op.State(&mut state)?;
                    if state == COREWEBVIEW2_DOWNLOAD_STATE_IN_PROGRESS {
                        return Ok(());
                    }
                    let saved = state == COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED;
                    let mut path = PWSTR::null();
                    let path = if saved && op.ResultFilePath(&mut path).is_ok() {
                        take_pwstr(path)
                    } else {
                        String::new()
                    };
                    if let Some(main) = app.get_webview_window("main") {
                        let data = serde_json::json!({"url": &url, "saved": saved, "path": path});
                        let _ = main.eval(format!(
                            "if(location.origin==='http://127.0.0.1:4198')window.dispatchEvent(new CustomEvent('iclare-download',{{detail:{data}}}))"
                        ));
                    }
                    Ok(())
                }));
                operation.add_StateChanged(&changed, &mut 0)?;
                Ok(())
            }));
            let _ = core.add_DownloadStarting(&handler, &mut 0);
        }
    });
}
