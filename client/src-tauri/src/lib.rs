pub mod commands;
pub mod utils;

#[cfg(not(target_os = "android"))]
use std::collections::HashMap;
#[cfg(target_os = "android")]
use std::collections::HashMap;

use crate::utils::{CancelFlag, PauseFlag};
use tauri::plugin::Builder as PluginBuilder;
use tokio::sync::RwLock;

const LATEST_UPDATE_URL: &str = "https://mxanimev2.vercel.app/downloads";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "android")]
    tauri::Builder::default()
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_video::init())
        .plugin(
            // Prevent ADS redirects
            PluginBuilder::<_, ()>::new("navigation-interceptor")
                .js_init_script(
                    r#"
                    // Intercept window.open calls
                    window.open = (url) => {
                        return null;
                    };

                    // Intercept target="_blank" clicks
                    document.addEventListener('click', (e) => {
                        const link = e.target.closest('a[target="_blank"]');
                        if (link && link.href) {
                            e.preventDefault();
                        }
                    }, true);
                "#,
                )
                .on_navigation(|_, url| {
                    if url.as_str() == LATEST_UPDATE_URL
                        || url.scheme() == "tauri"
                        || url.host_str() == Some("tauri.localhost")
                        || url.host_str() == Some("localhost")
                    {
                        return true;
                    }
                    false
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            commands::save_json_file,
            commands::get_json_file,
            commands::dl_file,
            commands::cancel_dl,
            commands::save_to_downloads,
            commands::delete_file,
            commands::pause_dl,
        ])
        .manage(RwLock::new(HashMap::<String, CancelFlag>::new()))
        .manage(RwLock::new(HashMap::<String, PauseFlag>::new()))
        .run(tauri::generate_context!())
        .expect("error while running tauri application");

    #[cfg(not(target_os = "android"))]
    tauri::Builder::default()
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .plugin(
            // Prevent ADS redirects
            PluginBuilder::<_, ()>::new("navigation-interceptor")
                .js_init_script(
                    r#"
                    // Intercept window.open calls
                    window.open = (url) => {
                        return null;
                    };

                    // Intercept target="_blank" clicks
                    document.addEventListener('click', (e) => {
                        const link = e.target.closest('a[target="_blank"]');
                        if (link && link.href) {
                            e.preventDefault();
                        }
                    }, true);
                "#,
                )
                .on_navigation(|_, url| {
                    if url.as_str() == LATEST_UPDATE_URL
                        || url.scheme() == "tauri"
                        || url.host_str() == Some("tauri.localhost")
                        || url.host_str() == Some("localhost")
                    {
                        return true;
                    }
                    false
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            commands::save_json_file,
            commands::get_json_file,
            commands::dl_file,
            commands::cancel_dl,
            commands::save_to_downloads,
            commands::delete_file,
            commands::pause_dl,
        ])
        .manage(RwLock::new(HashMap::<String, CancelFlag>::new()))
        .manage(RwLock::new(HashMap::<String, PauseFlag>::new()))
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
