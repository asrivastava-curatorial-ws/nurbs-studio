//! The desktop shell of NURBS Studio.
//!
//! The app itself is a web page (see `src/` one folder up).  This side does the few things a
//! page cannot: saving through the system's "Save as" dialog, opening links in the web
//! browser, showing the manual in a window of its own, opening a model named on the command
//! line, handing scenes to the render engine (see `render.rs`), reading and writing AutoCAD's
//! drawings (see `dwg.rs`), fetching packages for Python (see `python.rs`), and letting the app be driven from outside its window: by steps on
//! the command line, or over HTTP (see `automation.rs`).

mod answers;
mod automation;
mod dwg;
mod python;
mod render;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

use percent_encoding::percent_decode_str;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, State, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;

/// The app's own pages, the only ones a window may show.  Anything else (a link, a stray
/// redirect) is refused, so the app can never turn into a general web browser.
fn is_own_page(url: &Url) -> bool {
    match url.scheme() {
        // The bundled app on Linux and macOS, and blank or inline documents used by previews.
        "tauri" => url.host_str() == Some("localhost"),
        "about" => matches!(url.path(), "blank" | "srcdoc"),
        // A page the app made for itself (the sheet handed to the printer): a blob of its own origin.
        "blob" => Url::parse(url.path())
            .is_ok_and(|inner| inner.scheme() != "blob" && is_own_page(&inner)),
        // The bundled app on Windows is served from http://tauri.localhost.
        "http" | "https" if url.host_str() == Some("tauri.localhost") => true,
        // The Vite dev server, only in debug builds.
        "http" if cfg!(debug_assertions) => {
            matches!(url.host_str(), Some("localhost") | Some("127.0.0.1"))
        }
        _ => false,
    }
}

/// Keeps only the final component of a suggested file name.
pub(crate) fn safe_file_name(raw: &str) -> String {
    // Split on both separators so a Windows path is handled on every platform.
    let last = raw.rsplit(['/', '\\']).next().unwrap_or_default();
    let cleaned: String = last
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "download".to_string()
    } else {
        trimmed.chars().take(200).collect()
    }
}

/// The file name sent in the `X-File-Name` header of a raw request.
pub(crate) fn name_header(request: &Request<'_>) -> String {
    request
        .headers()
        .get("x-file-name")
        .and_then(|value| value.to_str().ok())
        .map(|value| percent_decode_str(value).decode_utf8_lossy().into_owned())
        .unwrap_or_default()
}

/// Shows a native "Save as" dialog and writes the bytes sent by the web view.
/// The body is the raw file content; the suggested name travels in a header.
/// Returns the chosen path, or `None` when the dialog was cancelled.
#[tauri::command]
async fn save_file(app: AppHandle, request: Request<'_>) -> Result<Option<String>, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The file contents were not sent as raw bytes.".into());
    };
    let name = safe_file_name(&name_header(&request));
    let bytes = bytes.clone();

    let mut dialog = app.dialog().file().set_file_name(&name);
    if let Some(extension) = Path::new(&name).extension().and_then(|ext| ext.to_str()) {
        dialog = dialog.add_filter(extension.to_uppercase(), &[extension]);
    }
    // The working folder, when one was chosen and is still there; else the documents folder.
    let folder = folder_header(&request);
    if let Some(folder) = folder.filter(|path| path.is_dir()) {
        dialog = dialog.set_directory(folder);
    } else if let Ok(documents) = app.path().document_dir() {
        dialog = dialog.set_directory(documents);
    }
    // The blocking variant is fine here: async commands run off the main thread.
    let Some(choice) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let path: PathBuf = choice
        .into_path()
        .map_err(|error| format!("That location cannot be used: {error}"))?;
    std::fs::write(&path, &bytes)
        .map_err(|error| format!("Could not write {}: {error}", path.display()))?;
    Ok(Some(path.display().to_string()))
}

/// The folder sent in the `X-Folder` header of a raw request, if one was.
fn folder_header(request: &Request<'_>) -> Option<PathBuf> {
    let text = request
        .headers()
        .get("x-folder")
        .and_then(|value| value.to_str().ok())
        .map(|value| percent_decode_str(value).decode_utf8_lossy().into_owned())?;
    checked_folder(&text)
}

/// A folder named by the page: an absolute path without control characters, or nothing.
pub(crate) fn checked_folder(raw: &str) -> Option<PathBuf> {
    let text = raw.trim();
    if text.is_empty() || text.len() > 4096 || text.chars().any(char::is_control) {
        return None;
    }
    let path = PathBuf::from(text);
    path.is_absolute().then_some(path)
}

/// The folders the person has chosen in the system's own window.  Only these, and what lies
/// inside them, can be looked into from the page; they are kept between runs, so that the
/// folders kept as libraries open again.
#[derive(Default)]
struct Folders {
    kept: Mutex<Vec<PathBuf>>,
    /// The file they are kept in.
    book: Mutex<Option<PathBuf>>,
}

/// One thing in a folder, as the page is told of it.
#[derive(serde::Serialize, Debug, PartialEq)]
struct FolderEntry {
    name: String,
    folder: bool,
    size: u64,
}

impl Folders {
    /// Takes up those kept from earlier runs.
    fn open(&self, book: PathBuf) {
        let read: Vec<PathBuf> = std::fs::read(&book)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        if let Ok(mut kept) = self.kept.lock() {
            kept.extend(read.into_iter().filter(|path| path.is_absolute()));
        }
        if let Ok(mut place) = self.book.lock() {
            *place = Some(book);
        }
    }

    /// Keeps a folder the person has just chosen.
    fn allow(&self, folder: &Path) {
        let Ok(real) = folder.canonicalize() else {
            return;
        };
        let Ok(mut kept) = self.kept.lock() else {
            return;
        };
        if kept.contains(&real) {
            return;
        }
        kept.push(real);
        // The oldest go when there are very many.
        let extra = kept.len().saturating_sub(200);
        kept.drain(..extra);
        if let Ok(place) = self.book.lock() {
            if let Some(book) = place.as_ref() {
                if let Some(folder) = book.parent() {
                    let _ = std::fs::create_dir_all(folder);
                }
                if let Ok(text) = serde_json::to_vec(&*kept) {
                    let _ = std::fs::write(book, text);
                }
            }
        }
    }

    /// The real place of a path that lies inside a chosen folder; links that lead out of it are refused.
    fn inside(&self, raw: &str) -> Result<PathBuf, String> {
        let path = checked_folder(raw)
            .ok_or_else(|| "That is not a path on this computer.".to_string())?;
        let real = path
            .canonicalize()
            .map_err(|error| format!("{} cannot be read: {error}", path.display()))?;
        let kept = self
            .kept
            .lock()
            .map_err(|_| "The folders cannot be read just now.".to_string())?;
        if kept.iter().any(|root| real.starts_with(root)) {
            Ok(real)
        } else {
            Err(format!(
                "{} was not chosen: choose the folder first.",
                path.display()
            ))
        }
    }

    fn list(&self, raw: &str) -> Result<Vec<FolderEntry>, String> {
        let folder = self.inside(raw)?;
        let read = std::fs::read_dir(&folder)
            .map_err(|error| format!("{} cannot be read: {error}", folder.display()))?;
        Ok(read
            .flatten()
            .filter_map(|entry| {
                let name = entry.file_name().to_string_lossy().into_owned();
                if name.starts_with('.') {
                    return None;
                }
                let about = std::fs::metadata(entry.path()).ok()?;
                Some(FolderEntry {
                    name,
                    folder: about.is_dir(),
                    size: if about.is_file() { about.len() } else { 0 },
                })
            })
            .take(20_000)
            .collect())
    }

    fn read(&self, raw: &str) -> Result<Vec<u8>, String> {
        let path = self.inside(raw)?;
        let known = path
            .extension()
            .and_then(|ending| ending.to_str())
            .is_some_and(|ending| {
                let ending = ending.to_ascii_lowercase();
                MODEL_ENDINGS.contains(&ending.as_str()) || PANEL_ENDINGS.contains(&ending.as_str())
            });
        if !known {
            return Err(format!("{} is of no kind used here.", path.display()));
        }
        let about = std::fs::metadata(&path)
            .map_err(|error| format!("Could not read {}: {error}", path.display()))?;
        if !about.is_file() || about.len() > LARGEST_MODEL {
            return Err(format!("{} is too large to open.", path.display()));
        }
        std::fs::read(&path).map_err(|error| format!("Could not read {}: {error}", path.display()))
    }
}

/// What lies in a folder the person has chosen.
#[tauri::command]
async fn list_folder(
    folders: State<'_, Folders>,
    path: String,
) -> Result<Vec<FolderEntry>, String> {
    folders.list(&path)
}

/// The bytes of a file in a folder the person has chosen.
#[tauri::command]
async fn folder_file(folders: State<'_, Folders>, path: String) -> Result<Response, String> {
    folders.read(&path).map(Response::new)
}

/// Shows a native folder dialog, starting in the folder given when it is there.
/// Returns the chosen folder, or `None` when the dialog was cancelled.
#[tauri::command]
async fn choose_folder(
    app: AppHandle,
    folders: State<'_, Folders>,
    start: String,
) -> Result<Option<String>, String> {
    let mut dialog = app.dialog().file();
    if let Some(folder) = checked_folder(&start).filter(|path| path.is_dir()) {
        dialog = dialog.set_directory(folder);
    } else if let Ok(documents) = app.path().document_dir() {
        dialog = dialog.set_directory(documents);
    }
    let Some(choice) = dialog.blocking_pick_folder() else {
        return Ok(None);
    };
    let path: PathBuf = choice
        .into_path()
        .map_err(|error| format!("That folder cannot be used: {error}"))?;
    folders.allow(&path);
    Ok(Some(path.display().to_string()))
}

/// The folder the program itself is in.
#[tauri::command]
fn program_folder() -> Option<String> {
    let program = std::env::current_exe().ok()?;
    Some(program.parent()?.display().to_string())
}

/// Makes the main window fill the screen, puts it away, or brings it back.
#[tauri::command]
fn window_state(app: AppHandle, what: String) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "The window is not there.".to_string())?;
    let done = match what.as_str() {
        "maximize" => window.unminimize().and_then(|()| window.maximize()),
        "minimize" => window.minimize(),
        "restore" => window.unminimize().and_then(|()| window.unmaximize()),
        _ => return Err("Only maximize, minimize and restore are known.".into()),
    };
    done.map_err(|error| format!("The window could not be changed: {error}"))
}

/// A web or e-mail link, checked: nothing else is ever handed to the system to open.
fn checked_link(raw: &str) -> Result<String, String> {
    let text = raw.trim();
    if text.len() > 4096 || text.chars().any(char::is_control) {
        return Err("That link cannot be opened.".into());
    }
    let url = Url::parse(text).map_err(|_| "That is not a link.".to_string())?;
    match url.scheme() {
        "http" | "https" if url.host_str().is_some() => Ok(url.to_string()),
        "mailto" => Ok(url.to_string()),
        _ => Err("Only web (http, https) and e-mail links can be opened.".into()),
    }
}

/// Opens a web or e-mail link in the system's browser or mail program.
#[tauri::command]
fn open_link(url: String) -> Result<(), String> {
    let url = checked_link(&url)?;
    let program = if cfg!(target_os = "macos") {
        "open"
    } else if cfg!(target_os = "windows") {
        "explorer"
    } else {
        "xdg-open"
    };
    let mut child = Command::new(program)
        .arg(&url)
        .spawn()
        .map_err(|error| format!("Could not open the web browser: {error}"))?;
    // Collect the launcher's exit status so it does not linger as a zombie process.
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

/// Shows the manual (the `manual.html` shipped beside the app) in a window of its own.
/// Async, because building a window inside a synchronous command can hang on Windows.
#[tauri::command]
async fn show_manual(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("manual") {
        let _ = window.unminimize();
        return window
            .set_focus()
            .map_err(|error| format!("Could not show the manual: {error}"));
    }
    WebviewWindowBuilder::new(&app, "manual", WebviewUrl::App("manual.html".into()))
        .title("NURBS Studio Manual")
        .inner_size(1040.0, 820.0)
        .min_inner_size(480.0, 360.0)
        .zoom_hotkeys_enabled(true)
        .on_navigation(is_own_page)
        .build()
        .map(|_| ())
        .map_err(|error| format!("Could not show the manual: {error}"))
}

/// Kinds of file the app opens, by the ending of the name.
const MODEL_ENDINGS: [&str; 63] = [
    "json", "3dm", "gh", "ghx", "step", "stp", "igs", "iges", "dwg", "dxf", "skp", "sldprt", "x_t",
    "x_b", "xmt_txt", "xmt_bin", "sat", "sab", "smt", "smb", "ipt", "iam", "f3d", "f3z", "catpart",
    "prt", "fcstd", "pdf", "ai", "stl", "3mf", "obj", "ply", "glb", "gltf", "off", "xyz", "pts",
    "asc", "csv", "txt", "svg", "amf", "x3d", "gts", "raw", "slc", "e57", "fbx", "3ds", "dae",
    "kmz", "lwo", "wrl", "vrml", "usdz", "usda", "usdc", "usd", "vtk", "vtp", "pcd", "vox",
];

/// Kinds of file the files panel hands over besides models: pictures, scripts, toolbars, tool paths.
const PANEL_ENDINGS: [&str; 13] = [
    "png", "jpg", "jpeg", "webp", "gif", "bmp", "avif", "py", "rvb", "vbs", "rui", "gcode", "js",
];

/// The largest model the app takes from the command line (1 GiB).
const LARGEST_MODEL: u64 = 1 << 30;

fn is_model_name(path: &Path) -> bool {
    path.extension()
        .and_then(|ending| ending.to_str())
        .is_some_and(|ending| MODEL_ENDINGS.contains(&ending.to_ascii_lowercase().as_str()))
}

/// Model files named when the app was started ("Open with" in a file manager, or a command line).
struct StartupFiles(Vec<PathBuf>);

fn startup_paths(args: impl Iterator<Item = String>) -> Vec<PathBuf> {
    args.skip(1)
        .filter(|arg| !arg.starts_with('-'))
        .map(PathBuf::from)
        .filter(|path| is_model_name(path) && path.is_file())
        .take(8)
        .collect()
}

/// The names of the files the app was started with.
#[tauri::command]
fn startup_files(files: State<'_, StartupFiles>) -> Vec<String> {
    files
        .0
        .iter()
        .map(|path| {
            path.file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default()
        })
        .collect()
}

/// The bytes of one of the files the app was started with (and of no other file).
#[tauri::command]
fn startup_file(files: State<'_, StartupFiles>, index: usize) -> Result<Response, String> {
    let path = files
        .0
        .get(index)
        .ok_or_else(|| "There is no such file.".to_string())?;
    let size = std::fs::metadata(path)
        .map_err(|error| format!("Could not read {}: {error}", path.display()))?
        .len();
    if size > LARGEST_MODEL {
        return Err(format!("{} is too large to open.", path.display()));
    }
    std::fs::read(path)
        .map(Response::new)
        .map_err(|error| format!("Could not read {}: {error}", path.display()))
}

/// On Windows a program with a window has no console of its own: started from one with
/// something to say, it borrows that one, so that what it prints is seen.
#[cfg(windows)]
fn borrow_console() {
    #[link(name = "kernel32")]
    extern "system" {
        fn AttachConsole(process: u32) -> i32;
    }
    // SAFETY: AttachConsole takes a process id and touches nothing of ours; the id asks
    // for the console of the process that started this one, and failing is harmless.
    unsafe {
        AttachConsole(u32::MAX);
    }
}
#[cfg(not(windows))]
fn borrow_console() {}

/// On Linux a window needs a display even when it is never shown.
fn has_display() -> bool {
    !cfg!(target_os = "linux")
        || std::env::var_os("DISPLAY").is_some_and(|v| !v.is_empty())
        || std::env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    // Started by itself for one drawing: no window, and nothing else is read from the line.
    if args.get(1).is_some_and(|arg| arg == dwg::JOB) {
        std::process::exit(dwg::job(&args[2..]));
    }
    let start = match automation::parse(&args) {
        Ok(start) => start,
        Err(why) => {
            borrow_console();
            eprintln!("nurbs-studio: {why}\n\"nurbs-studio help\" says what can be given.");
            std::process::exit(2);
        }
    };
    match &start {
        automation::Start::Window => {}
        automation::Start::Help => {
            borrow_console();
            println!("{}", automation::HELP);
            return;
        }
        automation::Start::Version => {
            borrow_console();
            println!("NURBS Studio {}", automation::VERSION);
            return;
        }
        _ => {
            borrow_console();
            if !has_display() {
                eprintln!(
                    "nurbs-studio: there is no display here, and one is needed even with no window.\nStart it as: xvfb-run -a nurbs-studio {}",
                    args[1..].join(" ")
                );
                std::process::exit(2);
            }
        }
    }
    let unseen = matches!(start, automation::Start::Unseen { .. });
    // A run is worth watching over only when it is to end by itself.
    let ends = matches!(&start, automation::Start::Unseen { listen: None, .. });
    let listen = match &start {
        automation::Start::Unseen { listen, .. } => listen.clone(),
        automation::Start::Serve { listen, .. } => Some(listen.clone()),
        _ => None,
    };
    let started_with = match &start {
        automation::Start::Window => startup_paths(args.into_iter()),
        automation::Start::Serve {
            open: Some(path), ..
        } if is_model_name(path) && path.is_file() => vec![path.clone()],
        _ => Vec::new(),
    };
    let driven = Arc::new(automation::Automation::new(&start));
    let mut builder = tauri::Builder::default();
    // With no window there is no place or size of one to keep, and none to bring back.
    if !unseen {
        builder = builder.plugin(tauri_plugin_window_state::Builder::default().build());
    }
    builder
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(StartupFiles(started_with))
        .manage(Folders::default())
        .manage(render::RenderState::default())
        .manage(answers::Answers::default())
        .register_asynchronous_uri_scheme_protocol("nsask", |context, request, responder| {
            context
                .app_handle()
                .state::<answers::Answers>()
                .wait(&request, responder);
        })
        .manage(driven.clone())
        .invoke_handler(tauri::generate_handler![
            answers::answer_script,
            answers::forget_script,
            automation::automation_plan,
            automation::automation_input,
            automation::automation_output,
            automation::automation_print,
            automation::automation_exit,
            automation::api_next,
            automation::api_respond,
            automation::api_status,
            automation::api_start,
            automation::api_stop,
            dwg::dwg_read,
            dwg::dwg_write,
            python::python_project,
            python::python_fetch,
            python::python_get,
            python::python_put,
            python::python_drop,
            save_file,
            choose_folder,
            list_folder,
            folder_file,
            window_state,
            program_folder,
            open_link,
            show_manual,
            startup_files,
            startup_file,
            render::render_engines,
            render::render_put,
            render::render_run,
            render::render_cancel,
        ])
        .setup(move |app| {
            if let Ok(place) = app.path().app_config_dir() {
                app.state::<Folders>().open(place.join("folders.json"));
            }
            // Started to serve, it listens before the page is there: requests wait for it.
            if let Some(listen) = &listen {
                match automation::start(
                    app.handle(),
                    &driven,
                    listen.port,
                    listen.token.clone(),
                    true,
                ) {
                    Ok(at) if listen.json => driven.say(
                        &format!("{{\"url\":\"{}\",\"token\":\"{}\"}}", at.url, at.token),
                        false,
                    ),
                    Ok(at) => {
                        driven.say(
                            &format!(
                                "NURBS Studio {} listens at {} for programs on this computer only.",
                                automation::VERSION,
                                at.url
                            ),
                            false,
                        );
                        driven.say(&format!("Token: {}", at.token), false);
                        driven.say(
                            &format!(
                                "Try:   curl -H \"Authorization: Bearer {}\" {}/v1",
                                at.token, at.url
                            ),
                            false,
                        );
                    }
                    Err(why) => {
                        driven.say(&format!("nurbs-studio: {why}"), true);
                        std::process::exit(1);
                    }
                }
            }
            if ends {
                automation::watch(app.handle(), &driven);
            }
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("NURBS Studio")
                .inner_size(1440.0, 900.0)
                .min_inner_size(960.0, 620.0)
                .center()
                // Work with no window shows none, and keeps nothing of its own on this computer.
                .visible(!unseen)
                .incognito(unseen)
                // Files dropped on the window go to the page, not to the shell.
                .disable_drag_drop_handler()
                .zoom_hotkeys_enabled(true)
                .on_navigation(is_own_page)
                .on_page_load(|window, payload| {
                    if payload.event() == PageLoadEvent::Finished && !is_own_page(payload.url()) {
                        let _ = window.eval("location.replace('index.html')");
                    }
                })
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("NURBS Studio could not start")
        .run(|app, event| {
            // No render outlives the app.
            if let tauri::RunEvent::Exit = event {
                render::shutdown(app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_chosen_folders_are_looked_into() {
        let base =
            std::env::temp_dir().join(format!("nurbs-studio-folders-{}", std::process::id()));
        let (mine, other) = (base.join("mine"), base.join("other"));
        std::fs::create_dir_all(mine.join("parts")).unwrap();
        std::fs::create_dir_all(&other).unwrap();
        std::fs::write(mine.join("gear.3dm"), b"gear").unwrap();
        std::fs::write(mine.join(".hidden"), b"x").unwrap();
        std::fs::write(mine.join("notes.docx"), b"x").unwrap();
        std::fs::write(other.join("plan.dxf"), b"plan").unwrap();
        let folders = Folders::default();
        folders.open(base.join("settings").join("folders.json"));
        let path = |p: &Path| p.display().to_string();
        assert!(folders
            .list(&path(&mine))
            .unwrap_err()
            .contains("choose the folder first"));
        folders.allow(&mine);
        let mut found = folders.list(&path(&mine)).unwrap();
        found.sort_by(|a, b| a.name.cmp(&b.name));
        assert_eq!(
            found
                .iter()
                .map(|e| (e.name.as_str(), e.folder, e.size))
                .collect::<Vec<_>>(),
            vec![
                ("gear.3dm", false, 4),
                ("notes.docx", false, 1),
                ("parts", true, 0)
            ]
        );
        assert!(folders.list(&path(&mine.join("parts"))).unwrap().is_empty());
        assert_eq!(
            folders.read(&path(&mine.join("gear.3dm"))).unwrap(),
            b"gear"
        );
        assert!(folders.read(&path(&mine.join("notes.docx"))).is_err());
        // Neither a neighbour nor a way round through the folder above can be read.
        assert!(folders.read(&path(&other.join("plan.dxf"))).is_err());
        assert!(folders
            .read(&path(&mine.join("..").join("other").join("plan.dxf")))
            .is_err());
        assert!(folders.list("mine").is_err());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&other, mine.join("way-out")).unwrap();
            assert!(folders.list(&path(&mine.join("way-out"))).is_err());
        }
        // The next run knows the folder still.
        let later = Folders::default();
        later.open(base.join("settings").join("folders.json"));
        assert_eq!(later.read(&path(&mine.join("gear.3dm"))).unwrap(), b"gear");
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_working_folder_must_be_a_whole_path_without_tricks() {
        assert_eq!(checked_folder(""), None);
        assert_eq!(checked_folder("relative/folder"), None);
        assert_eq!(checked_folder("/tmp/a\u{0}b"), None);
        let long = format!("/{}", "a".repeat(5000));
        assert_eq!(checked_folder(&long), None);
        #[cfg(unix)]
        assert_eq!(
            checked_folder(" /home/me/models "),
            Some(PathBuf::from("/home/me/models"))
        );
        #[cfg(windows)]
        assert_eq!(
            checked_folder("C:\\models"),
            Some(PathBuf::from("C:\\models"))
        );
    }

    fn url(text: &str) -> Url {
        Url::parse(text).expect("valid test URL")
    }

    #[test]
    fn allows_only_the_app_itself() {
        assert!(is_own_page(&url("tauri://localhost/index.html")));
        assert!(is_own_page(&url("tauri://localhost/manual.html#printing")));
        assert!(is_own_page(&url("http://tauri.localhost/index.html")));
        assert!(is_own_page(&url("about:blank")));
        assert!(!is_own_page(&url("https://example.org/")));
        assert!(!is_own_page(&url("tauri://evil.example/")));
        assert!(!is_own_page(&url("file:///etc/passwd")));
        assert!(!is_own_page(&url("data:text/html,hi")));
        assert!(!is_own_page(&url("javascript:alert(1)")));
        assert!(is_own_page(&url("blob:tauri://localhost/3f6c1c0a-print")));
        assert!(is_own_page(&url(
            "blob:http://tauri.localhost/3f6c1c0a-print"
        )));
        assert!(!is_own_page(&url("blob:https://example.org/3f6c1c0a")));
        assert!(!is_own_page(&url("blob:blob:tauri://localhost/x")));
    }

    #[test]
    fn suggested_names_cannot_escape_the_chosen_folder() {
        assert_eq!(safe_file_name("../../etc/passwd"), "passwd");
        assert_eq!(safe_file_name("C:\\Windows\\evil.dll"), "evil.dll");
        assert_eq!(safe_file_name("gear.3mf"), "gear.3mf");
        assert_eq!(safe_file_name(""), "download");
        assert_eq!(safe_file_name("..."), "download");
        assert_eq!(safe_file_name("a\u{0}b.stl"), "ab.stl");
    }

    #[test]
    fn opens_only_web_and_mail_links() {
        assert_eq!(
            checked_link(" https://example.org/a?b=1 ").as_deref(),
            Ok("https://example.org/a?b=1")
        );
        assert!(checked_link("mailto:someone@example.org").is_ok());
        assert!(checked_link("file:///etc/passwd").is_err());
        assert!(checked_link("javascript:alert(1)").is_err());
        assert!(checked_link("tauri://localhost/manual.html").is_err());
        assert!(checked_link("https://").is_err());
        assert!(checked_link("not a link").is_err());
        assert!(checked_link("https://example.org/\n--flag").is_err());
    }

    #[test]
    fn takes_only_model_files_from_the_command_line() {
        let folder = std::env::temp_dir().join(format!("nurbs-studio-test-{}", std::process::id()));
        std::fs::create_dir_all(&folder).expect("a folder for the test");
        let model = folder.join("Gear.STL");
        let other = folder.join("notes.sh");
        std::fs::write(&model, b"solid gear").expect("a model for the test");
        std::fs::write(&other, b"echo").expect("a file for the test");
        let args = [
            "nurbs-studio".to_string(),
            "--flag".to_string(),
            model.display().to_string(),
            other.display().to_string(),
            folder.join("missing.3dm").display().to_string(),
        ];
        assert_eq!(startup_paths(args.into_iter()), vec![model.clone()]);
        assert!(is_model_name(Path::new("a.nurbs.json")));
        assert!(!is_model_name(Path::new("a.exe")));
        assert!(!is_model_name(Path::new("stl")));
        let _ = std::fs::remove_file(&model);
        let _ = std::fs::remove_file(&other);
        let _ = std::fs::remove_dir(&folder);
    }
}
