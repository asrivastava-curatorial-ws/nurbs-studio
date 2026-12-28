//! Ray-traced pictures by Blender's Cycles engine.
//!
//! The engine is packed with the app: a private Python and Blender's own engine module (`bpy`),
//! in the `cycles` folder of the app's resources (see `scripts/fetch-cycles.mjs`).  A copy of the
//! app built without it, or a person who prefers another Blender, renders with a Blender
//! installed on the computer instead.
//!
//! The page hands over two files, a scene (`scene.glb`) and the script that sets up the camera,
//! the sun and the floor (`render.py`).  They are written into the app's own cache folder, the
//! engine is run on them without a window, and the picture comes back as PNG bytes.  One render
//! at a time.

use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State};

/// The render that is running, and whether it was asked to stop.
#[derive(Default)]
pub struct RenderState {
    running: Arc<Mutex<Option<Child>>>,
    stopped: Arc<AtomicBool>,
}

/// Something that can render: the engine packed with the app, or a Blender on this computer.
#[derive(Debug, PartialEq, Serialize)]
pub struct Engine {
    /// "packed" or "blender".
    kind: &'static str,
    /// The Blender program; empty for the packed engine, whose place the page is never asked for.
    path: String,
    version: String,
}

/// The engine packed with the app: a private Python, the script that starts a render with
/// Blender's module, and which Blender the module is.
#[derive(Debug, PartialEq)]
struct Packed {
    python: PathBuf,
    launcher: PathBuf,
    version: String,
}

/// The packed engine in a folder, if all of it is there.
fn packed_in(root: &Path) -> Option<Packed> {
    let python = if cfg!(target_os = "windows") {
        root.join("python").join("python.exe")
    } else {
        root.join("python").join("bin").join("python3")
    };
    let launcher = root.join("engine.py");
    if !python.is_file() || !launcher.is_file() || !root.join("site").join("bpy").is_dir() {
        return None;
    }
    let version = std::fs::read_to_string(root.join("VERSION"))
        .ok()
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
        .unwrap_or_else(|| "Blender".to_string());
    Some(Packed {
        python,
        launcher,
        version,
    })
}

/// The packed engine: in the app's resources, or in the folder NURBS_STUDIO_CYCLES names
/// (for trying an engine out without building an installer).
fn packed(app: &AppHandle) -> Option<Packed> {
    std::env::var_os("NURBS_STUDIO_CYCLES")
        .map(PathBuf::from)
        .into_iter()
        .chain(
            app.path()
                .resource_dir()
                .ok()
                .map(|folder| folder.join("cycles")),
        )
        .find_map(|root| packed_in(&root))
}

/// A search path with the folders inside `bundle` taken out, or `None` when nothing is left.
fn without_bundle(paths: &std::ffi::OsStr, bundle: &Path) -> Option<std::ffi::OsString> {
    let kept: Vec<PathBuf> = std::env::split_paths(paths)
        .filter(|path| !path.starts_with(bundle))
        .collect();
    if kept.is_empty() {
        None
    } else {
        std::env::join_paths(kept).ok()
    }
}

/// Starts a program as the person's own desktop would, not as the app was started: inside an
/// AppImage the library path points into the image, which is wrong for any other program.
fn outside_the_bundle(command: &mut Command) {
    let Some(bundle) = std::env::var_os("APPDIR").map(PathBuf::from) else {
        return;
    };
    for name in [
        "LD_LIBRARY_PATH",
        "GST_PLUGIN_SYSTEM_PATH",
        "GST_PLUGIN_PATH",
        "GIO_MODULE_DIR",
    ] {
        let Some(paths) = std::env::var_os(name) else {
            continue;
        };
        match without_bundle(&paths, &bundle) {
            Some(kept) => command.env(name, kept),
            None => command.env_remove(name),
        };
    }
    for name in ["PYTHONHOME", "PYTHONPATH"] {
        command.env_remove(name);
    }
}

const PROGRAM: &str = if cfg!(target_os = "windows") {
    "blender.exe"
} else {
    "blender"
};

/// Keeps a helper program from flashing a console window on Windows.
pub(crate) fn quiet(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW
        command.creation_flags(0x0800_0000);
    }
    #[cfg(not(windows))]
    let _ = command;
}

/// Whether a program goes by Blender's name.  Nothing else is ever started from here.
fn is_blender_name(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| {
            let name = name.to_ascii_lowercase();
            name.starts_with("blender") || name == "org.blender.blender"
        })
}

/// What a person may have given as "where Blender is": the program, its folder, or the app on a Mac.
fn from_hint(hint: &str) -> Vec<PathBuf> {
    let hint = hint.trim().trim_matches('"');
    if hint.is_empty() {
        return Vec::new();
    }
    let given = PathBuf::from(hint);
    vec![
        given.clone(),
        given.join(PROGRAM),
        given.join("Contents/MacOS/Blender"),
    ]
}

/// The numbers in a folder's name, so that "Blender 4.10" sorts after "Blender 4.2".
fn numbers_in(name: &str) -> Vec<u32> {
    name.split(|c: char| !c.is_ascii_digit())
        .filter_map(|part| part.parse().ok())
        .collect()
}

/// Folders inside `parent` whose names start with "blender", newest version first, each with the program inside.
fn installs_in(parent: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(parent) else {
        return Vec::new();
    };
    let mut found: Vec<(Vec<u32>, PathBuf)> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            name.to_ascii_lowercase()
                .starts_with("blender")
                .then(|| (numbers_in(&name), entry.path().join(PROGRAM)))
        })
        .collect();
    found.sort_by(|a, b| b.0.cmp(&a.0));
    found.into_iter().map(|(_, path)| path).collect()
}

/// Everywhere Blender is usually found, most likely first.
fn candidates(hint: &str, home: Option<&Path>) -> Vec<PathBuf> {
    let mut list = from_hint(hint);
    if let Some(paths) = std::env::var_os("PATH") {
        list.extend(std::env::split_paths(&paths).map(|folder| folder.join(PROGRAM)));
    }
    if cfg!(target_os = "windows") {
        for variable in ["ProgramFiles", "ProgramW6432", "ProgramFiles(x86)"] {
            if let Some(base) = std::env::var_os(variable).map(PathBuf::from) {
                list.extend(installs_in(&base.join("Blender Foundation")));
                list.push(base.join("Steam/steamapps/common/Blender").join(PROGRAM));
            }
        }
    } else if cfg!(target_os = "macos") {
        list.push("/Applications/Blender.app/Contents/MacOS/Blender".into());
        if let Some(home) = home {
            list.push(home.join("Applications/Blender.app/Contents/MacOS/Blender"));
        }
        list.push("/opt/homebrew/bin/blender".into());
        list.push("/usr/local/bin/blender".into());
    } else {
        for fixed in [
            "/usr/bin/blender",
            "/usr/local/bin/blender",
            "/snap/bin/blender",
            "/var/lib/flatpak/exports/bin/org.blender.Blender",
        ] {
            list.push(fixed.into());
        }
        list.extend(installs_in(Path::new("/opt")));
        if let Some(home) = home {
            list.push(home.join(".local/share/flatpak/exports/bin/org.blender.Blender"));
            for folder in ["", "Applications", "apps", "Downloads", ".local/opt"] {
                list.extend(installs_in(&home.join(folder)));
            }
        }
    }
    let mut seen = std::collections::HashSet::new();
    list.retain(|path| is_blender_name(path) && seen.insert(path.clone()));
    list
}

/// "4.2.3" out of what `blender --version` prints (its first line reads "Blender 4.2.3 LTS").
fn version_in(output: &str) -> Option<String> {
    output.lines().find_map(|line| {
        let rest = line.trim().strip_prefix("Blender ")?;
        let version: String = rest
            .chars()
            .take_while(|c| c.is_ascii_digit() || *c == '.')
            .collect();
        (version.chars().next().is_some_and(|c| c.is_ascii_digit())).then_some(version)
    })
}

/// Asks a program for its version, giving it a few seconds.
fn version_of(program: &Path) -> Option<String> {
    let mut command = Command::new(program);
    command
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    quiet(&mut command);
    outside_the_bundle(&mut command);
    let mut child = command.spawn().ok()?;
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started.elapsed() > Duration::from_secs(20) => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(60)),
            Err(_) => return None,
        }
    }
    let output = child.wait_with_output().ok()?;
    version_in(&String::from_utf8_lossy(&output.stdout))
}

/// What can render here, best first: the engine packed with the app, then a Blender on this
/// computer (where the person said, on the PATH, or where it is usually installed).
#[tauri::command]
pub async fn render_engines(app: AppHandle, hint: String) -> Result<Vec<Engine>, String> {
    let home = app.path().home_dir().ok();
    let built_in = packed(&app).map(|engine| Engine {
        kind: "packed",
        path: String::new(),
        version: engine.version,
    });
    tauri::async_runtime::spawn_blocking(move || {
        let installed = candidates(&hint, home.as_deref())
            .into_iter()
            .filter(|path| path.is_file())
            .find_map(|path| {
                version_of(&path).map(|version| Engine {
                    kind: "blender",
                    path: path.display().to_string(),
                    version,
                })
            });
        built_in.into_iter().chain(installed).collect()
    })
    .await
    .map_err(|error| format!("Could not look for a render engine: {error}"))
}

/// The folder renders are made in.
fn work_folder(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app
        .path()
        .app_cache_dir()
        .map_err(|error| format!("This computer gives the app no folder to work in: {error}"))?
        .join("render");
    std::fs::create_dir_all(&folder)
        .map_err(|error| format!("Could not make {}: {error}", folder.display()))?;
    Ok(folder)
}

/// Takes the scene or the script for the next render.  The body is the file; its name travels in a header.
#[tauri::command]
pub async fn render_put(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The file was not sent as raw bytes.".into());
    };
    let name = crate::name_header(&request);
    if name != "scene.glb" && name != "render.py" {
        return Err("Only a scene and its render script are taken.".into());
    }
    let path = work_folder(&app)?.join(&name);
    std::fs::write(&path, bytes)
        .map_err(|error| format!("Could not write {}: {error}", path.display()))
}

/// Waits for the render to end.  `None` means it was taken away (stopped) meanwhile.
fn wait_for(running: &Mutex<Option<Child>>) -> Result<Option<ExitStatus>, String> {
    loop {
        {
            let mut slot = running
                .lock()
                .map_err(|_| "The render's state was lost.".to_string())?;
            let Some(child) = slot.as_mut() else {
                return Ok(None);
            };
            match child.try_wait() {
                Ok(Some(status)) => {
                    slot.take();
                    return Ok(Some(status));
                }
                Ok(None) => {}
                Err(error) => {
                    slot.take();
                    return Err(format!("The render could not be waited for: {error}"));
                }
            }
        }
        std::thread::sleep(Duration::from_millis(120));
    }
}

/// The last lines of what Blender said, for when a render fails.
fn last_lines(log: &Path, count: usize) -> String {
    let text = std::fs::read(log)
        .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
        .unwrap_or_default();
    let lines: Vec<&str> = text
        .lines()
        .map(str::trim_end)
        .filter(|line| !line.is_empty())
        .collect();
    lines[lines.len().saturating_sub(count)..].join("\n")
}

/// The command that renders `script` on `scene` into `picture`: the packed engine's Python with
/// its launcher, or a Blender program without its window.
fn render_command(
    engine: Option<&Packed>,
    blender: &Path,
    script: &Path,
    scene: &Path,
    picture: &Path,
) -> Command {
    let mut command;
    if let Some(engine) = engine {
        command = Command::new(&engine.python);
        // -I: nothing from the person's own Python set-up; -B: writes nothing beside the engine.
        command.args(["-I", "-B"]).arg(&engine.launcher).arg(script);
    } else {
        command = Command::new(blender);
        command
            .args([
                "-b",
                "--factory-startup",
                "-noaudio",
                "--python-exit-code",
                "1",
                "-P",
            ])
            .arg(script);
    }
    command.arg("--").arg(scene).arg(picture);
    command
}

/// Renders the scene handed over with `render_put` and answers with the picture (PNG), or,
/// for an animation (`film`), with its film (MP4).
/// `kind` is "packed" for the engine inside the app, or "blender" with the program's place.
#[tauri::command]
pub async fn render_run(
    app: AppHandle,
    state: State<'_, RenderState>,
    kind: String,
    blender: String,
    film: Option<bool>,
) -> Result<Response, String> {
    let program = PathBuf::from(blender.trim());
    let engine = if kind == "packed" {
        Some(packed(&app).ok_or_else(|| {
            "This copy of NURBS Studio has no render engine packed in. Use a Blender installed on this computer instead.".to_string()
        })?)
    } else {
        if !is_blender_name(&program) || !program.is_file() {
            return Err(
                "That is not Blender. Give the Blender program in the Render window.".into(),
            );
        }
        None
    };
    let folder = work_folder(&app)?;
    let scene = folder.join("scene.glb");
    let script = folder.join("render.py");
    let film = film.unwrap_or(false);
    let picture = folder.join(if film { "film.mp4" } else { "picture.png" });
    let log = folder.join("blender.log");
    if !scene.is_file() || !script.is_file() {
        return Err("The scene was not handed over. Try the render again.".into());
    }
    let _ = std::fs::remove_file(&picture);
    // The frames of an earlier film are not left to be mixed with this one's.
    let _ = std::fs::remove_dir_all(folder.join("film-frames"));
    let said = std::fs::File::create(&log)
        .map_err(|error| format!("Could not write {}: {error}", log.display()))?;
    let errors = said
        .try_clone()
        .map_err(|error| format!("Could not write {}: {error}", log.display()))?;
    {
        let mut slot = state
            .running
            .lock()
            .map_err(|_| "The render's state was lost.".to_string())?;
        if slot.is_some() {
            return Err("A render is already running. Stop it first.".into());
        }
        state.stopped.store(false, Ordering::SeqCst);
        let mut command = render_command(engine.as_ref(), &program, &script, &scene, &picture);
        command
            .current_dir(&folder)
            .stdin(Stdio::null())
            .stdout(said)
            .stderr(errors);
        quiet(&mut command);
        outside_the_bundle(&mut command);
        *slot = Some(
            command
                .spawn()
                .map_err(|error| format!("Could not start the render engine: {error}"))?,
        );
    }
    let running = state.running.clone();
    let status = tauri::async_runtime::spawn_blocking(move || wait_for(&running))
        .await
        .map_err(|error| format!("The render was lost: {error}"))??;
    if state.stopped.load(Ordering::SeqCst) || status.is_none() {
        return Err("The render was stopped.".into());
    }
    if !status.is_some_and(|status| status.success()) || !picture.is_file() {
        let said = last_lines(&log, 6);
        let what = if film { "film" } else { "picture" };
        return Err(if said.is_empty() {
            format!("The render engine did not finish the {what}.")
        } else {
            format!("The render engine did not finish the {what}. It said:\n{said}")
        });
    }
    std::fs::read(&picture)
        .map(Response::new)
        .map_err(|error| format!("Could not read what was rendered: {error}"))
}

fn stop(state: &RenderState) {
    state.stopped.store(true, Ordering::SeqCst);
    if let Ok(mut slot) = state.running.lock() {
        if let Some(mut child) = slot.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

/// Stops the render that is running, if one is.
#[tauri::command]
pub fn render_cancel(state: State<'_, RenderState>) {
    stop(&state);
}

/// Called as the app closes: no Blender is left running behind it.
pub fn shutdown(app: &AppHandle) {
    if let Some(state) = app.try_state::<RenderState>() {
        stop(&state);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_blender_is_ever_started() {
        assert!(is_blender_name(Path::new("/usr/bin/blender")));
        assert!(is_blender_name(
            Path::new("Blender 4.2").join("blender.exe").as_path()
        ));
        assert!(is_blender_name(Path::new(
            "/Applications/Blender.app/Contents/MacOS/Blender"
        )));
        assert!(is_blender_name(Path::new(
            "/opt/blender-4.2/blender-launcher"
        )));
        assert!(is_blender_name(Path::new(
            "/var/lib/flatpak/exports/bin/org.blender.Blender"
        )));
        assert!(!is_blender_name(Path::new("/bin/sh")));
        assert!(!is_blender_name(Path::new("/tmp/blender/evil")));
        assert!(!is_blender_name(Path::new("")));
    }

    #[test]
    fn reads_the_version_blender_prints() {
        assert_eq!(
            version_in("Blender 4.0.2\n\tbuild date: 2024-01-01\n").as_deref(),
            Some("4.0.2")
        );
        assert_eq!(
            version_in("Color management: using fallback mode\nBlender 4.2.3 LTS (hash abc)\n")
                .as_deref(),
            Some("4.2.3")
        );
        assert_eq!(version_in("Blender is not installed"), None);
        assert_eq!(version_in(""), None);
    }

    #[test]
    fn looks_where_it_was_told_first_and_prefers_newer_installs() {
        let folder =
            std::env::temp_dir().join(format!("nurbs-studio-blender-{}", std::process::id()));
        for version in [
            "Blender 4.2",
            "Blender 4.10",
            "blender-3.6.5-linux-x64",
            "Krita",
        ] {
            std::fs::create_dir_all(folder.join(version)).expect("a folder for the test");
        }
        let found = installs_in(&folder);
        let names: Vec<String> = found
            .iter()
            .map(|path| {
                path.parent()
                    .and_then(Path::file_name)
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_default()
            })
            .collect();
        assert_eq!(
            names,
            ["Blender 4.10", "Blender 4.2", "blender-3.6.5-linux-x64"]
        );
        // A folder given as the place: the program inside it is tried before anything on the PATH.
        let hinted = folder.join("Blender 4.2");
        let list = candidates(&hinted.display().to_string(), None);
        let programs: Vec<&PathBuf> = list.iter().filter(|path| path.ends_with(PROGRAM)).collect();
        assert_eq!(programs.first(), Some(&&hinted.join(PROGRAM)));
        assert!(list.iter().all(|path| is_blender_name(path)));
        assert!(candidates("  ", None)
            .iter()
            .all(|path| is_blender_name(path)));
        let _ = std::fs::remove_dir_all(&folder);
    }

    #[test]
    fn finds_the_packed_engine_only_when_all_of_it_is_there() {
        let root = std::env::temp_dir().join(format!("nurbs-studio-cycles-{}", std::process::id()));
        let python = if cfg!(target_os = "windows") {
            root.join("python").join("python.exe")
        } else {
            root.join("python").join("bin").join("python3")
        };
        std::fs::create_dir_all(python.parent().expect("a folder")).expect("a folder for the test");
        std::fs::write(&python, b"").expect("a file for the test");
        assert_eq!(packed_in(&root), None);
        std::fs::write(root.join("engine.py"), b"").expect("a file for the test");
        assert_eq!(packed_in(&root), None);
        std::fs::create_dir_all(root.join("site").join("bpy")).expect("a folder for the test");
        assert_eq!(
            packed_in(&root).map(|engine| engine.version).as_deref(),
            Some("Blender")
        );
        std::fs::write(root.join("VERSION"), "Blender 5.2.6 LTS\n").expect("a file for the test");
        let engine = packed_in(&root).expect("the engine is all there");
        assert_eq!(engine.version, "Blender 5.2.6 LTS");

        // The packed engine is started through its own Python and launcher; a Blender without its window.
        let words = |command: &Command| -> Vec<String> {
            std::iter::once(command.get_program())
                .chain(command.get_args())
                .map(|word| word.to_string_lossy().into_owned())
                .collect()
        };
        let (script, scene, picture) = (
            Path::new("render.py"),
            Path::new("scene.glb"),
            Path::new("picture.png"),
        );
        assert_eq!(
            words(&render_command(
                Some(&engine),
                Path::new(""),
                script,
                scene,
                picture
            )),
            [
                python.display().to_string(),
                "-I".into(),
                "-B".into(),
                root.join("engine.py").display().to_string(),
                "render.py".into(),
                "--".into(),
                "scene.glb".into(),
                "picture.png".into()
            ]
        );
        assert_eq!(
            words(&render_command(
                None,
                Path::new("/usr/bin/blender"),
                script,
                scene,
                picture
            )),
            [
                "/usr/bin/blender",
                "-b",
                "--factory-startup",
                "-noaudio",
                "--python-exit-code",
                "1",
                "-P",
                "render.py",
                "--",
                "scene.glb",
                "picture.png"
            ]
        );
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn leaves_the_bundle_out_of_search_paths() {
        let bundle = Path::new("/tmp/.mount_nurbsAb12");
        let joined = std::env::join_paths([
            "/tmp/.mount_nurbsAb12/usr/lib",
            "/opt/drivers/lib",
            "/tmp/.mount_nurbsAb12/usr/lib/x86_64-linux-gnu",
        ])
        .expect("a path");
        assert_eq!(
            without_bundle(&joined, bundle).as_deref(),
            Some(std::ffi::OsStr::new("/opt/drivers/lib"))
        );
        let only = std::env::join_paths(["/tmp/.mount_nurbsAb12/usr/lib"]).expect("a path");
        assert_eq!(without_bundle(&only, bundle), None);
    }

    #[test]
    fn says_what_blender_said_last() {
        let log = std::env::temp_dir().join(format!("nurbs-studio-log-{}.txt", std::process::id()));
        std::fs::write(&log, "one\n\ntwo\nthree\r\nfour\n").expect("a log for the test");
        assert_eq!(last_lines(&log, 2), "three\nfour");
        assert_eq!(last_lines(&log, 9), "one\ntwo\nthree\nfour");
        assert_eq!(last_lines(Path::new("/nonexistent/log"), 3), "");
        let _ = std::fs::remove_file(&log);
    }
}
