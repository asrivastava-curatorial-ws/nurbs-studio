//! Driving the app from outside its window.
//!
//! Two ways in, both through this one program:
//!
//! * `nurbs-studio run …` carries out steps with no window and ends: open a file, run command
//!   lines, a macro or a Python script, write the model in another format, print layouts,
//!   render.
//! * `nurbs-studio serve` (or the ApiServer command in the window) listens on this computer
//!   only and lets other programs do the same over HTTP, with a token.
//!
//! The work itself is done by the page (see `src/automation/`), which is the same code the
//! window runs.  This side reads the arguments, owns the files they name (the page reads and
//! writes them by their place in the list and can name no path of its own), and carries
//! requests between the network and the page.

use std::collections::{BTreeMap, HashMap, VecDeque};
use std::io::{Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Condvar, Mutex, MutexGuard};
use std::time::Duration;

use percent_encoding::percent_decode_str;
use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, State};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub const HELP: &str = "\
NURBS Studio: a NURBS modeller with a node graph.

  nurbs-studio [FILE]               open the window, with a model if one is named
  nurbs-studio run STEPS [OPTIONS]  carry out steps with no window, then end
  nurbs-studio serve [OPTIONS]      let other programs drive it over HTTP (this computer only)
  nurbs-studio commands [--json]    list every command
  nurbs-studio help | version

STEPS of run, carried out in the order given:
  --open FILE        open a model: .nurbs.json .3dm .step .igs .dxf .pdf .ai .svg .stl .3mf .obj
                     .ply .glb .fbx .dae .3ds .x3d .wrl .usdz .amf .off .e57 .xyz …
  --import FILE      add a file's objects to the model
  --do \"LINE\"        a command line as typed in the window, with its answers:
                       --do \"Box 0,0,0 40,30,0 12\" --do \"FilletEdge all 2\"
  --macro FILE       a text file of such lines (lines starting with ; are remarks)
  --python FILE      a Python script (rhinoscriptsyntax); --answers \"…\" before it gives
                     what the script will ask for, in order
  --rhinoscript FILE a RhinoScript (.rvb, .vbs: Rhino's VBScript dialect); --answers \"…\"
                     before it gives what the script will ask for, in order
  --graph FILE       work a graph out and add what it makes: .gh .ghx, or a graph or model
                     saved by NURBS Studio; --set NAME=VALUE before it sets a slider,
                     toggle or panel by its id or name (may be given several times);
                     --evolve [NAME] before it lets its evolutionary solver move the
                     sliders to the best it finds first
  --plugin FILE      add a plugin for this run: your own (.js), or one made for Rhino
                     or Grasshopper (.rhp, .gha, .yak) with the .dll files beside it
  --give FILE        hand this file to the next command that asks for one
  --save FILE        write the model; the ending says the format:
                     .nurbs.json .3dm .step .igs .dxf .svg .eps .stl .3mf .obj .ply .glb
                     .fbx .dae .usdz .3ds .amf .x3d .wrl .lwo .kmz .off .slc .xyz .csv …
  --pdf FILE         the layouts as one PDF (--layout NAME before it for one of them;
                     a name ending in .svg gives that layout as SVG)
  --render FILE      a ray-traced picture (PNG) of the Perspective view
  --film FILE        the animation ray-traced as a film (MP4); --fps N before it
  --kit FILE         the scene and a Blender script as a zip, to render elsewhere
  A FILE given as - is read from standard input.

OPTIONS of run:
  --out DIR          where files that commands save by themselves go (default: here)
  --json             say what came of it as one JSON object
  --quiet            say nothing but what went wrong
  --keep-going       go on after a step fails (the exit status is still 1)
  --patience SECONDS how long one line may run before it is stopped (default 1800)
  --log FILE         also write what is said to a file

OPTIONS of serve:
  --port N           the port to listen on (default 8765; 0 lets the computer choose)
  --token TEXT       the token programs must send (default: a new one each time; it can
                     also be given in the environment as NURBS_STUDIO_TOKEN)
  --headless         show no window
  --open FILE        the model to start with
  --json             say the address and token as one JSON object

Exit status: 0 when every step was done, 1 when one failed, 2 when the arguments are wrong.
On Linux a display is needed even with no window: where there is none, start it as
  xvfb-run -a nurbs-studio run …
The manual's chapters \"The command line\" and \"The API\" say more.";

/* ------------------------------------------------------------ arguments -- */

/// A file that goes with another: a plugin's library.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Beside {
    input: usize,
    name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Step {
    Open {
        input: usize,
        name: String,
    },
    Import {
        input: usize,
        name: String,
    },
    Macro {
        input: usize,
        name: String,
    },
    Python {
        input: usize,
        name: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        answers: Option<String>,
    },
    RhinoScript {
        input: usize,
        name: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        answers: Option<String>,
    },
    Graph {
        input: usize,
        name: String,
        set: BTreeMap<String, String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        evolve: Option<String>,
    },
    Plugin {
        input: usize,
        name: String,
        /// For a plugin made for Rhino or Grasshopper: the libraries that lie beside its file.
        #[serde(skip_serializing_if = "Vec::is_empty")]
        beside: Vec<Beside>,
    },
    Give {
        input: usize,
        name: String,
    },
    Do {
        text: String,
    },
    Save {
        output: usize,
        name: String,
    },
    Pdf {
        output: usize,
        name: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        layout: Option<String>,
    },
    Render {
        output: usize,
        name: String,
    },
    Film {
        output: usize,
        name: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        fps: Option<u32>,
    },
    Kit {
        output: usize,
        name: String,
    },
}

/// The steps of a run, as the page is told them.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Job {
    pub mode: &'static str,
    pub steps: Vec<Step>,
    pub json: bool,
    #[serde(rename = "keepGoing")]
    pub keep_going: bool,
    pub quiet: bool,
}

/// What the page is to do in place of showing the window.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Plan {
    /// "run", "commands" or "serve".
    pub mode: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub job: Option<Job>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub patience: Option<u64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Listen {
    pub port: u16,
    pub token: Option<String>,
    pub json: bool,
}

/// What the program was started to do.
#[derive(Debug, Clone, PartialEq)]
pub enum Start {
    /// Show the window (the ordinary start).
    Window,
    Help,
    Version,
    /// Work with no window: the steps of a run, the list of commands, or the API alone.
    Unseen {
        plan: Plan,
        inputs: Vec<PathBuf>,
        outputs: Vec<PathBuf>,
        out: PathBuf,
        log: Option<PathBuf>,
        listen: Option<Listen>,
    },
    /// Show the window and listen for other programs.
    Serve {
        listen: Listen,
        open: Option<PathBuf>,
    },
}

fn name_of(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "input".to_string())
}

/// The libraries that lie beside a plugin made for Rhino or Grasshopper, by name; none for any other file.
fn libraries(plugin: &Path) -> Vec<PathBuf> {
    let ends = |path: &Path, with: &[&str]| {
        path.extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .is_some_and(|e| with.contains(&e.as_str()))
    };
    if !ends(plugin, &["gha", "rhp"]) {
        return Vec::new();
    }
    let folder = match plugin.parent() {
        Some(p) if !p.as_os_str().is_empty() => p,
        _ => Path::new("."),
    };
    let mut found: Vec<PathBuf> = std::fs::read_dir(folder)
        .map(|list| {
            list.flatten()
                .map(|entry| entry.path())
                .filter(|path| ends(path, &["dll"]) && path.is_file())
                .collect()
        })
        .unwrap_or_default();
    found.sort();
    found
}

/// Reads what follows the program's name.  `Err` says what is wrong with it.
pub fn parse(args: &[String]) -> Result<Start, String> {
    let Some(first) = args.get(1) else {
        return Ok(Start::Window);
    };
    match first.as_str() {
        "help" | "--help" | "-h" => return Ok(Start::Help),
        "version" | "--version" | "-V" => return Ok(Start::Version),
        "run" | "serve" | "commands" => {}
        // Anything else is the ordinary start: a model to open, or a flag the system added.
        _ => return Ok(Start::Window),
    }
    let mode = first.as_str();
    let mut inputs: Vec<PathBuf> = Vec::new();
    let mut outputs: Vec<PathBuf> = Vec::new();
    let mut steps: Vec<Step> = Vec::new();
    let (mut json, mut quiet, mut keep_going, mut headless) = (false, false, false, false);
    let mut out = PathBuf::from(".");
    let mut log = None;
    let mut patience = None;
    let mut port: u16 = 8765;
    let mut token = std::env::var("NURBS_STUDIO_TOKEN")
        .ok()
        .filter(|t| !t.is_empty());
    // What is said before a step and belongs to it.
    let mut answers: Option<String> = None;
    let mut layout: Option<String> = None;
    let mut fps: Option<u32> = None;
    let mut set: BTreeMap<String, String> = BTreeMap::new();
    let mut evolve: Option<String> = None;

    let mut rest = args[2..].iter().peekable();
    while let Some(arg) = rest.next() {
        // The solver's name may be left out: what follows is then the next option.
        if arg == "--evolve" && mode == "run" {
            evolve = Some(
                rest.next_if(|next| !next.starts_with("--"))
                    .cloned()
                    .unwrap_or_default(),
            );
            continue;
        }
        let mut value = |what: &str| -> Result<String, String> {
            rest.next()
                .cloned()
                .ok_or_else(|| format!("{arg} needs {what} after it."))
        };
        let input = |path: String, inputs: &mut Vec<PathBuf>| -> (usize, String) {
            let path = PathBuf::from(path);
            let name = if path.as_os_str() == "-" {
                "input".to_string()
            } else {
                name_of(&path)
            };
            inputs.push(path);
            (inputs.len() - 1, name)
        };
        let output = |path: String, outputs: &mut Vec<PathBuf>| -> (usize, String) {
            let path = PathBuf::from(path);
            let name = name_of(&path);
            outputs.push(path);
            (outputs.len() - 1, name)
        };
        match arg.as_str() {
            "--json" => json = true,
            "--quiet" | "-q" if mode == "run" => quiet = true,
            "--keep-going" if mode == "run" => keep_going = true,
            "--headless" if mode == "serve" => headless = true,
            "--out" if mode == "run" => out = PathBuf::from(value("a folder")?),
            "--log" if mode == "run" => log = Some(PathBuf::from(value("a file")?)),
            "--patience" if mode == "run" => {
                let text = value("a number of seconds")?;
                patience = Some(text.parse::<u64>().ok().filter(|s| *s > 0).ok_or_else(|| {
                    format!("--patience takes a number of seconds, not \"{text}\".")
                })?);
            }
            "--port" if mode == "serve" => {
                let text = value("a port number")?;
                port = text.parse::<u16>().map_err(|_| {
                    format!("--port takes a number from 0 to 65535, not \"{text}\".")
                })?;
            }
            "--token" if mode == "serve" => {
                let text = value("the token")?;
                if text.len() < 8 || !text.chars().all(|c| c.is_ascii_graphic()) {
                    return Err(
                        "--token takes at least 8 letters, digits or signs, with no spaces.".into(),
                    );
                }
                token = Some(text);
            }
            "--answers" if mode == "run" => answers = Some(value("the answers")?),
            "--layout" if mode == "run" => layout = Some(value("a layout's name")?),
            "--fps" if mode == "run" => {
                let text = value("a number")?;
                fps = Some(
                    text.parse::<u32>()
                        .ok()
                        .filter(|n| (1..=120).contains(n))
                        .ok_or_else(|| {
                            format!("--fps takes a number from 1 to 120, not \"{text}\".")
                        })?,
                );
            }
            "--set" if mode == "run" => {
                let text = value("NAME=VALUE")?;
                let (name, v) = text
                    .split_once('=')
                    .filter(|(name, _)| !name.is_empty())
                    .ok_or_else(|| format!("--set takes NAME=VALUE, not \"{text}\"."))?;
                set.insert(name.to_string(), v.to_string());
            }
            "--do" if mode == "run" => steps.push(Step::Do {
                text: value("a command line")?,
            }),
            "--open" | "--import" | "--macro" | "--python" | "--rhinoscript" | "--graph"
            | "--plugin" | "--give"
                if mode == "run" || (mode == "serve" && arg == "--open") =>
            {
                let (index, name) = input(value("a file")?, &mut inputs);
                steps.push(match arg.as_str() {
                    "--open" => Step::Open { input: index, name },
                    "--import" => Step::Import { input: index, name },
                    "--macro" => Step::Macro { input: index, name },
                    "--python" => Step::Python {
                        input: index,
                        name,
                        answers: answers.take(),
                    },
                    "--rhinoscript" => Step::RhinoScript {
                        input: index,
                        name,
                        answers: answers.take(),
                    },
                    "--graph" => Step::Graph {
                        input: index,
                        name,
                        set: std::mem::take(&mut set),
                        evolve: evolve.take(),
                    },
                    "--plugin" => Step::Plugin {
                        input: index,
                        beside: libraries(&inputs[index])
                            .into_iter()
                            .map(|path| {
                                let name = name_of(&path);
                                inputs.push(path);
                                Beside {
                                    input: inputs.len() - 1,
                                    name,
                                }
                            })
                            .collect(),
                        name,
                    },
                    _ => Step::Give { input: index, name },
                });
            }
            "--save" | "--pdf" | "--render" | "--film" | "--kit" if mode == "run" => {
                let (index, name) = output(value("a file")?, &mut outputs);
                steps.push(match arg.as_str() {
                    "--save" => Step::Save {
                        output: index,
                        name,
                    },
                    "--pdf" => Step::Pdf {
                        output: index,
                        name,
                        layout: layout.take(),
                    },
                    "--render" => Step::Render {
                        output: index,
                        name,
                    },
                    "--film" => Step::Film {
                        output: index,
                        name,
                        fps: fps.take(),
                    },
                    _ => Step::Kit {
                        output: index,
                        name,
                    },
                });
            }
            other => {
                return Err(format!(
                    "\"{other}\" is not something \"nurbs-studio {mode}\" takes."
                ))
            }
        }
    }
    if answers.is_some() {
        return Err("--answers goes before the --python or --rhinoscript it is for.".into());
    }
    if layout.is_some() {
        return Err("--layout goes before the --pdf it is for.".into());
    }
    if fps.is_some() {
        return Err("--fps goes before the --film it is for.".into());
    }
    if !set.is_empty() {
        return Err("--set goes before the --graph it is for.".into());
    }
    if evolve.is_some() {
        return Err("--evolve goes before the --graph it is for.".into());
    }
    if inputs.iter().filter(|p| p.as_os_str() == "-").count() > 1 {
        return Err("Only one file can be read from standard input.".into());
    }

    let listen = Listen { port, token, json };
    match mode {
        "commands" => Ok(Start::Unseen {
            plan: Plan {
                mode: "commands",
                job: Some(Job {
                    mode: "commands",
                    steps: Vec::new(),
                    json,
                    keep_going: false,
                    quiet: false,
                }),
                patience: None,
            },
            inputs,
            outputs,
            out,
            log,
            listen: None,
        }),
        "run" => {
            if steps.is_empty() {
                return Err("\"nurbs-studio run\" needs steps: --open, --do, --save and the like. \"nurbs-studio help\" lists them.".into());
            }
            Ok(Start::Unseen {
                plan: Plan {
                    mode: "run",
                    job: Some(Job {
                        mode: "run",
                        steps,
                        json,
                        keep_going,
                        quiet,
                    }),
                    patience,
                },
                inputs,
                outputs,
                out,
                log,
                listen: None,
            })
        }
        _ if headless => Ok(Start::Unseen {
            plan: Plan {
                mode: "serve",
                job: if steps.is_empty() {
                    None
                } else {
                    Some(Job {
                        mode: "run",
                        steps,
                        json: false,
                        keep_going: false,
                        quiet: true,
                    })
                },
                patience: None,
            },
            inputs,
            outputs,
            out,
            log,
            listen: Some(listen),
        }),
        _ => Ok(Start::Serve {
            listen,
            open: inputs.into_iter().next(),
        }),
    }
}

/* ------------------------------------------------------------- the state -- */

/// The largest file read or written for a run, and the largest body the API takes (1 GiB).
const LARGEST: u64 = 1 << 30;

struct Reply {
    status: u16,
    content_type: String,
    name: Option<String>,
    body: Vec<u8>,
}

#[derive(Clone, Serialize)]
pub struct Listening {
    pub url: String,
    pub token: String,
    #[serde(skip)]
    stop: Arc<AtomicBool>,
    /// Whether a request may end the program (only when it was started to serve).
    #[serde(skip)]
    may_quit: bool,
}

#[derive(Default)]
struct Queue {
    listening: Option<Listening>,
    /// Requests waiting for the page, each framed as the page reads it.
    waiting: VecDeque<Vec<u8>>,
    answers: HashMap<u64, mpsc::Sender<Reply>>,
    next: u64,
}

/// Everything this side keeps for work from outside the window.
pub struct Automation {
    plan: Mutex<Option<Plan>>,
    inputs: Vec<PathBuf>,
    outputs: Vec<PathBuf>,
    out: PathBuf,
    log: Option<PathBuf>,
    /// Set once the page has asked what to do: the page is alive.
    asked: AtomicBool,
    queue: Mutex<Queue>,
    wake: Condvar,
    open: AtomicUsize,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Automation {
    pub fn new(start: &Start) -> Self {
        let (plan, inputs, outputs, out, log) = match start {
            Start::Unseen {
                plan,
                inputs,
                outputs,
                out,
                log,
                ..
            } => (
                Some(plan.clone()),
                inputs.clone(),
                outputs.clone(),
                out.clone(),
                log.clone(),
            ),
            _ => (None, Vec::new(), Vec::new(), PathBuf::from("."), None),
        };
        Self {
            plan: Mutex::new(plan),
            inputs,
            outputs,
            out,
            log,
            asked: AtomicBool::new(false),
            queue: Mutex::new(Queue::default()),
            wake: Condvar::new(),
            open: AtomicUsize::new(0),
        }
    }

    /// Says a line to whoever started the program, and to the log if one was asked for.
    pub fn say(&self, text: &str, error: bool) {
        // A closed pipe is no reason to stop: the work goes on.
        if error {
            let _ = writeln!(std::io::stderr(), "{text}");
        } else {
            let _ = writeln!(std::io::stdout(), "{text}");
            let _ = std::io::stdout().flush();
        }
        if let Some(path) = &self.log {
            if let Ok(mut file) = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(path)
            {
                let _ = writeln!(file, "{text}");
            }
        }
    }
}

/// Ends the program if the page never asks what to do (it could not be loaded).
pub fn watch(app: &AppHandle, state: &Arc<Automation>) {
    let (app, state) = (app.clone(), state.clone());
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(90));
        if !state.asked.load(Ordering::SeqCst) {
            state.say(
                "nurbs-studio: the app's page did not start within 90 seconds.",
                true,
            );
            app.exit(1);
        }
    });
}

/* ---------------------------------------------- what the page may ask for -- */

/// What to do in place of showing the window: told once, to the page that asks first.
#[tauri::command]
pub fn automation_plan(state: State<'_, Arc<Automation>>) -> Option<Plan> {
    state.asked.store(true, Ordering::SeqCst);
    lock(&state.plan).take()
}

/// The bytes of one of the files named for the run (and of no other file).
#[tauri::command]
pub fn automation_input(
    state: State<'_, Arc<Automation>>,
    index: usize,
) -> Result<Response, String> {
    let path = state
        .inputs
        .get(index)
        .ok_or_else(|| "There is no such file in this run.".to_string())?;
    if path.as_os_str() == "-" {
        let mut bytes = Vec::new();
        std::io::stdin()
            .take(LARGEST)
            .read_to_end(&mut bytes)
            .map_err(|error| format!("Could not read standard input: {error}"))?;
        return Ok(Response::new(bytes));
    }
    let size = std::fs::metadata(path)
        .map_err(|error| format!("Could not read {}: {error}", path.display()))?
        .len();
    if size > LARGEST {
        return Err(format!("{} is too large to read.", path.display()));
    }
    std::fs::read(path)
        .map(Response::new)
        .map_err(|error| format!("Could not read {}: {error}", path.display()))
}

fn header(request: &Request<'_>, name: &str) -> Option<String> {
    request
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .map(|value| percent_decode_str(value).decode_utf8_lossy().into_owned())
}

/// Writes a file of the run: one named for it (by its place in the list), or one that a
/// command saved by itself, which goes into the folder for such files under its bare name.
#[tauri::command]
pub fn automation_output(
    state: State<'_, Arc<Automation>>,
    request: Request<'_>,
) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The file contents were not sent as raw bytes.".into());
    };
    let path = match header(&request, "x-output-index") {
        Some(index) => state
            .outputs
            .get(
                index
                    .parse::<usize>()
                    .map_err(|_| "That is not a file of this run.".to_string())?,
            )
            .cloned()
            .ok_or_else(|| "There is no such file in this run.".to_string())?,
        None => {
            if lock(&state.plan).is_some() || !state.asked.load(Ordering::SeqCst) {
                return Err("No run is under way.".into());
            }
            state.out.join(crate::safe_file_name(
                &header(&request, "x-file-name").unwrap_or_default(),
            ))
        }
    };
    // A folder that is not there yet is made.
    if let Some(folder) = path.parent().filter(|f| !f.as_os_str().is_empty()) {
        let _ = std::fs::create_dir_all(folder);
    }
    std::fs::write(&path, bytes)
        .map_err(|error| format!("Could not write {}: {error}", path.display()))?;
    Ok(path.display().to_string())
}

#[tauri::command]
pub fn automation_print(state: State<'_, Arc<Automation>>, text: String, error: bool) {
    state.say(&text, error);
}

/// Ends the program with the status of the run.
#[tauri::command]
pub fn automation_exit(app: AppHandle, code: i32) {
    app.exit(code);
}

/* --------------------------------------------------------------- the API -- */

/// 32 letters and digits nobody can guess.
fn new_token() -> Result<String, String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes)
        .map_err(|_| "This computer gave no random numbers to make a token from.".to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Whether two texts are the same, taking as long whatever they hold.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0u8, |acc, (x, y)| acc | (x ^ y))
            == 0
}

#[derive(Debug, PartialEq)]
pub struct Asked {
    pub method: String,
    pub target: String,
    pub headers: Vec<(String, String)>,
    pub length: usize,
}

impl Asked {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(n, _)| n.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }
}

/// Reads the first lines of a request.  `Err` carries the status to answer with and why.
pub fn read_head(head: &str) -> Result<Asked, (u16, &'static str)> {
    let mut lines = head.split("\r\n");
    let mut first = lines.next().unwrap_or_default().split(' ');
    let (Some(method), Some(target), Some(version)) = (first.next(), first.next(), first.next())
    else {
        return Err((400, "That is not an HTTP request."));
    };
    if first.next().is_some() || !version.starts_with("HTTP/1.") {
        return Err((400, "That is not an HTTP request."));
    }
    if !matches!(method, "GET" | "POST" | "PUT" | "DELETE") {
        // OPTIONS among them: a page in a browser is not let in.
        return Err((405, "Only GET, POST, PUT and DELETE are taken."));
    }
    if !target.starts_with('/')
        || target.len() > 8192
        || target.chars().any(|c| c.is_control() || c == ' ')
    {
        return Err((400, "That address cannot be read."));
    }
    let mut headers = Vec::new();
    for line in lines {
        if line.is_empty() {
            continue;
        }
        let Some((name, value)) = line.split_once(':') else {
            return Err((400, "A header could not be read."));
        };
        headers.push((name.trim().to_string(), value.trim().to_string()));
    }
    let asked = Asked {
        method: method.to_string(),
        target: target.to_string(),
        headers,
        length: 0,
    };
    if asked.header("transfer-encoding").is_some() {
        return Err((
            411,
            "Send the body with its length (Content-Length), not in chunks.",
        ));
    }
    let length = match asked.header("content-length") {
        None => 0,
        Some(text) => text.parse::<u64>().ok().filter(|n| *n <= LARGEST).ok_or((
            413,
            "The body is too large, or its length could not be read.",
        ))? as usize,
    };
    Ok(Asked { length, ..asked })
}

/// Whether the request was sent to this computer by its own name: a page elsewhere that
/// points a name of its own at this computer is not let in.
pub fn own_host(host: Option<&str>, port: u16) -> bool {
    host.is_some_and(|h| {
        [
            format!("127.0.0.1:{port}"),
            format!("localhost:{port}"),
            format!("[::1]:{port}"),
        ]
        .iter()
        .any(|own| own.eq_ignore_ascii_case(h))
    })
}

/// Whether the request carries the token.
pub fn let_in(asked: &Asked, token: &str) -> bool {
    let bearer = asked
        .header("authorization")
        .and_then(|v| {
            v.strip_prefix("Bearer ")
                .or_else(|| v.strip_prefix("bearer "))
        })
        .map(str::trim);
    let own = asked.header("x-api-token").map(str::trim);
    bearer.or(own).is_some_and(|given| same(given, token))
}

fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        409 => "Conflict",
        411 => "Length Required",
        413 => "Payload Too Large",
        422 => "Unprocessable Content",
        431 => "Request Header Fields Too Large",
        503 => "Service Unavailable",
        504 => "Gateway Timeout",
        _ => "Error",
    }
}

fn send(stream: &mut TcpStream, reply: &Reply) {
    let mut head = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n",
        reply.status,
        reason(reply.status),
        reply.content_type,
        reply.body.len()
    );
    if reply.status == 401 {
        head.push_str("WWW-Authenticate: Bearer\r\n");
    }
    if let Some(name) = &reply.name {
        let plain: String = name
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ' '))
            .collect();
        head.push_str(&format!(
            "Content-Disposition: attachment; filename=\"{plain}\"\r\n"
        ));
    }
    head.push_str("\r\n");
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(&reply.body);
    let _ = stream.flush();
}

fn said(status: u16, why: &str) -> Reply {
    let text: String = why
        .chars()
        .filter(|c| *c != '"' && *c != '\\' && !c.is_control())
        .collect();
    Reply {
        status,
        content_type: "application/json; charset=utf-8".into(),
        name: None,
        body: format!("{{\"error\":\"{text}\"}}\n").into_bytes(),
    }
}

/// One connection: a request read, handed to the page, and its answer written back.
fn serve_one(
    app: &AppHandle,
    state: &Arc<Automation>,
    mut stream: TcpStream,
    at: &Listening,
    port: u16,
) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(20)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(60)));
    let _ = stream.set_nonblocking(false);
    // The head: up to the blank line, and no more than 64 KiB of it.
    let mut bytes: Vec<u8> = Vec::new();
    let mut buffer = [0u8; 8192];
    let end = loop {
        if let Some(at) = bytes.windows(4).position(|w| w == b"\r\n\r\n") {
            break at;
        }
        if bytes.len() > 64 * 1024 {
            return send(
                &mut stream,
                &said(431, "The request's headers are too long."),
            );
        }
        match stream.read(&mut buffer) {
            Ok(0) | Err(_) => return,
            Ok(n) => bytes.extend_from_slice(&buffer[..n]),
        }
    };
    let Ok(head) = std::str::from_utf8(&bytes[..end]) else {
        return send(&mut stream, &said(400, "That is not an HTTP request."));
    };
    let asked = match read_head(head) {
        Ok(asked) => asked,
        Err((status, why)) => return send(&mut stream, &said(status, why)),
    };
    if !own_host(asked.header("host"), port) {
        return send(
            &mut stream,
            &said(
                403,
                "Requests are taken only for 127.0.0.1 or localhost, at this port.",
            ),
        );
    }
    let path = asked.target.split('?').next().unwrap_or_default();
    if asked.method == "GET" && path == "/v1/health" {
        return send(
            &mut stream,
            &Reply {
                status: 200,
                content_type: "application/json; charset=utf-8".into(),
                name: None,
                body: format!(
                    "{{\"ok\":true,\"name\":\"NURBS Studio\",\"version\":\"{VERSION}\"}}\n"
                )
                .into_bytes(),
            },
        );
    }
    if !let_in(&asked, &at.token) {
        return send(
            &mut stream,
            &said(
                401,
                "Send the token with the request, as: Authorization: Bearer TOKEN",
            ),
        );
    }
    if asked.method == "POST" && path == "/v1/quit" {
        if !at.may_quit {
            return send(&mut stream, &said(403, "This window was not started to serve: close it yourself, or stop listening with ApiServer Off."));
        }
        send(
            &mut stream,
            &Reply {
                status: 200,
                content_type: "application/json; charset=utf-8".into(),
                name: None,
                body: b"{\"ok\":true}\n".to_vec(),
            },
        );
        return app.exit(0);
    }
    // The body, of the length the head gave.
    let mut body = bytes.split_off(end + 4);
    body.truncate(asked.length);
    while body.len() < asked.length {
        match stream.read(&mut buffer) {
            Ok(0) | Err(_) => return,
            Ok(n) => body.extend_from_slice(&buffer[..n.min(asked.length - body.len())]),
        }
    }

    let (sender, receiver) = mpsc::channel::<Reply>();
    let id = {
        let mut queue = lock(&state.queue);
        queue.next += 1;
        let id = queue.next;
        let meta = serde_json::json!({
            "id": id,
            "method": asked.method,
            "target": asked.target,
            "type": asked.header("content-type").unwrap_or_default(),
        })
        .to_string();
        let mut frame = Vec::with_capacity(4 + meta.len() + body.len());
        frame.extend_from_slice(&(meta.len() as u32).to_be_bytes());
        frame.extend_from_slice(meta.as_bytes());
        frame.extend_from_slice(&body);
        queue.waiting.push_back(frame);
        queue.answers.insert(id, sender);
        id
    };
    state.wake.notify_all();
    // A render may take long; the page answers everything else at once.
    let reply = receiver.recv_timeout(Duration::from_secs(6 * 3600));
    lock(&state.queue).answers.remove(&id);
    match reply {
        Ok(reply) => send(&mut stream, &reply),
        Err(_) => send(
            &mut stream,
            &said(504, "NURBS Studio did not answer in time."),
        ),
    }
}

/// Starts listening on this computer only.  A port of 0 lets the system choose one.
pub fn start(
    app: &AppHandle,
    state: &Arc<Automation>,
    port: u16,
    token: Option<String>,
    may_quit: bool,
) -> Result<Listening, String> {
    if let Some(at) = lock(&state.queue).listening.clone() {
        return Ok(at);
    }
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port))
        .map_err(|error| format!("Could not listen on port {port}: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("Could not listen: {error}"))?
        .port();
    listener
        .set_nonblocking(true)
        .map_err(|error| format!("Could not listen: {error}"))?;
    let at = Listening {
        url: format!("http://127.0.0.1:{port}"),
        token: match token {
            Some(token) => token,
            None => new_token()?,
        },
        stop: Arc::new(AtomicBool::new(false)),
        may_quit,
    };
    lock(&state.queue).listening = Some(at.clone());
    let (app, state, listening) = (app.clone(), state.clone(), at.clone());
    std::thread::spawn(move || {
        while !listening.stop.load(Ordering::SeqCst) {
            match listener.accept() {
                Ok((stream, _)) => {
                    // No more than 64 requests at once: the rest are turned away rather than left to pile up.
                    if state.open.load(Ordering::SeqCst) >= 64 {
                        let mut stream = stream;
                        send(&mut stream, &said(503, "Too many requests at once."));
                        continue;
                    }
                    state.open.fetch_add(1, Ordering::SeqCst);
                    let (app, state, listening) = (app.clone(), state.clone(), listening.clone());
                    std::thread::spawn(move || {
                        serve_one(&app, &state, stream, &listening, port);
                        state.open.fetch_sub(1, Ordering::SeqCst);
                    });
                }
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(25))
                }
                Err(_) => std::thread::sleep(Duration::from_millis(200)),
            }
        }
    });
    Ok(at)
}

/// A frame that tells the page to stop asking.
fn stop_frame() -> Vec<u8> {
    let meta = b"{\"stop\":true}";
    let mut frame = (meta.len() as u32).to_be_bytes().to_vec();
    frame.extend_from_slice(meta);
    frame
}

/// The next request for the page: its head as JSON, then its body.  Empty when none came
/// within the wait (the page asks again); a stop frame when nothing listens.
#[tauri::command]
pub async fn api_next(state: State<'_, Arc<Automation>>) -> Result<Response, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut queue = lock(&state.queue);
        let until = std::time::Instant::now() + Duration::from_secs(20);
        loop {
            if queue.listening.is_none() {
                return Response::new(stop_frame());
            }
            if let Some(frame) = queue.waiting.pop_front() {
                return Response::new(frame);
            }
            let left = until.saturating_duration_since(std::time::Instant::now());
            if left.is_zero() {
                return Response::new(Vec::new());
            }
            queue = state
                .wake
                .wait_timeout(queue, left)
                .map(|(guard, _)| guard)
                .unwrap_or_else(|poisoned| poisoned.into_inner().0);
        }
    })
    .await
    .map_err(|error| format!("Could not wait for a request: {error}"))
}

/// The page's answer to a request: the body raw, the rest in headers.
#[tauri::command]
pub fn api_respond(state: State<'_, Arc<Automation>>, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The answer was not sent as raw bytes.".into());
    };
    let id = header(&request, "x-api-id")
        .and_then(|id| id.parse::<u64>().ok())
        .ok_or_else(|| "The answer names no request.".to_string())?;
    let status = header(&request, "x-api-status")
        .and_then(|s| s.parse::<u16>().ok())
        .filter(|s| (200..600).contains(s))
        .unwrap_or(500);
    let content_type: String = header(&request, "x-api-type")
        .unwrap_or_else(|| "application/octet-stream".into())
        .chars()
        .filter(|c| !c.is_control())
        .collect();
    let reply = Reply {
        status,
        content_type,
        name: header(&request, "x-api-name").map(|name| crate::safe_file_name(&name)),
        body: bytes.clone(),
    };
    // Whoever asked may have gone away in the meantime: then there is nobody to tell.
    if let Some(sender) = lock(&state.queue).answers.remove(&id) {
        let _ = sender.send(reply);
    }
    Ok(())
}

#[tauri::command]
pub fn api_status(state: State<'_, Arc<Automation>>) -> Option<Listening> {
    lock(&state.queue).listening.clone()
}

#[tauri::command]
pub fn api_start(
    app: AppHandle,
    state: State<'_, Arc<Automation>>,
    port: u16,
) -> Result<Listening, String> {
    start(&app, state.inner(), port, None, false)
}

#[tauri::command]
pub fn api_stop(state: State<'_, Arc<Automation>>) {
    let mut queue = lock(&state.queue);
    if let Some(at) = queue.listening.take() {
        at.stop.store(true, Ordering::SeqCst);
    }
    // Requests still waiting are told, and the page stops asking.
    for (_, sender) in queue.answers.drain() {
        let _ = sender.send(said(503, "NURBS Studio stopped listening."));
    }
    queue.waiting.clear();
    drop(queue);
    state.wake.notify_all();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(text: &str) -> Vec<String> {
        std::iter::once("nurbs-studio")
            .chain(text.split(' ').filter(|w| !w.is_empty()))
            .map(String::from)
            .collect()
    }

    #[test]
    fn starts_the_window_unless_told_otherwise() {
        assert_eq!(parse(&args("")), Ok(Start::Window));
        assert_eq!(parse(&args("gear.3dm")), Ok(Start::Window));
        assert_eq!(parse(&args("--some-flag-of-the-system")), Ok(Start::Window));
        assert_eq!(parse(&args("help")), Ok(Start::Help));
        assert_eq!(parse(&args("-h")), Ok(Start::Help));
        assert_eq!(parse(&args("--version")), Ok(Start::Version));
    }

    #[test]
    fn reads_a_rhinoscript_with_its_answers() {
        let Ok(Start::Unseen { plan, inputs, .. }) = parse(&args(
            "run --answers 4 --rhinoscript posts.rvb --rhinoscript more.rvb",
        )) else {
            panic!("a run");
        };
        assert_eq!(
            inputs,
            vec![PathBuf::from("posts.rvb"), PathBuf::from("more.rvb")]
        );
        let steps = serde_json::to_value(&plan.job.expect("a job").steps).expect("steps as JSON");
        assert_eq!(
            steps,
            serde_json::json!([
                { "kind": "rhinoscript", "input": 0, "name": "posts.rvb", "answers": "4" },
                { "kind": "rhinoscript", "input": 1, "name": "more.rvb" }
            ])
        );
    }

    #[test]
    fn reads_the_steps_of_a_run_in_order() {
        let mut given = args("run --open part.step --answers 4|25 --python posts.py --set floors=9 --set twist=14 --evolve --graph tower.ghx --layout Sheet|1 --pdf sheet.pdf --fps 12 --film turn.mp4 --save out/part.stl --json --keep-going --out made --patience 60");
        // Two of the values hold a space, which the shell would have kept together.
        for word in &mut given {
            *word = word.replace('|', " ");
        }
        given.insert(2, "--do".into());
        given.insert(3, "Box 0,0,0 10,10,0 5".into());
        let Ok(Start::Unseen {
            plan,
            inputs,
            outputs,
            out,
            listen,
            ..
        }) = parse(&given)
        else {
            panic!("a run");
        };
        assert_eq!(plan.mode, "run");
        assert_eq!(plan.patience, Some(60));
        assert_eq!(listen, None);
        assert_eq!(out, PathBuf::from("made"));
        assert_eq!(
            inputs,
            vec![
                PathBuf::from("part.step"),
                PathBuf::from("posts.py"),
                PathBuf::from("tower.ghx")
            ]
        );
        assert_eq!(
            outputs,
            vec![
                PathBuf::from("sheet.pdf"),
                PathBuf::from("turn.mp4"),
                PathBuf::from("out/part.stl")
            ]
        );
        let job = plan.job.expect("a job");
        assert!(job.json && job.keep_going && !job.quiet);
        assert_eq!(
            job.steps,
            vec![
                Step::Do {
                    text: "Box 0,0,0 10,10,0 5".into()
                },
                Step::Open {
                    input: 0,
                    name: "part.step".into()
                },
                Step::Python {
                    input: 1,
                    name: "posts.py".into(),
                    answers: Some("4 25".into())
                },
                Step::Graph {
                    input: 2,
                    name: "tower.ghx".into(),
                    set: BTreeMap::from([
                        ("floors".to_string(), "9".to_string()),
                        ("twist".to_string(), "14".to_string())
                    ]),
                    evolve: Some(String::new()),
                },
                Step::Pdf {
                    output: 0,
                    name: "sheet.pdf".into(),
                    layout: Some("Sheet 1".into())
                },
                Step::Film {
                    output: 1,
                    name: "turn.mp4".into(),
                    fps: Some(12)
                },
                Step::Save {
                    output: 2,
                    name: "part.stl".into()
                },
            ]
        );
        // As the page reads it.
        let text = serde_json::to_string(&job).expect("as JSON");
        assert!(text.contains("\"kind\":\"do\",\"text\":\"Box 0,0,0 10,10,0 5\""));
        assert!(text.contains("\"kind\":\"save\",\"output\":2,\"name\":\"part.stl\""));
        assert!(text.contains("\"keepGoing\":true"));
    }

    #[test]
    fn says_what_is_wrong_with_the_arguments() {
        for (given, why) in [
            ("run", "needs steps"),
            ("run --do", "--do needs a command line after it"),
            ("run --save", "--save needs a file after it"),
            (
                "run --frobnicate",
                "is not something \"nurbs-studio run\" takes",
            ),
            (
                "run --do Box --answers 4",
                "--answers goes before the --python or --rhinoscript",
            ),
            ("run --do Box --set a=1", "--set goes before the --graph"),
            (
                "run --evolve Best --do Box",
                "--evolve goes before the --graph",
            ),
            ("run --set a --graph g.json", "--set takes NAME=VALUE"),
            (
                "run --open - --macro -",
                "Only one file can be read from standard input",
            ),
            (
                "run --do Box --patience soon",
                "--patience takes a number of seconds",
            ),
            (
                "run --port 80 --do Box",
                "is not something \"nurbs-studio run\" takes",
            ),
            (
                "serve --port 99999",
                "--port takes a number from 0 to 65535",
            ),
            ("serve --token short", "--token takes at least 8"),
            (
                "serve --do Box",
                "is not something \"nurbs-studio serve\" takes",
            ),
            (
                "commands --loudly",
                "is not something \"nurbs-studio commands\" takes",
            ),
        ] {
            let got = parse(&args(given)).expect_err(given);
            assert!(got.contains(why), "{given}: {got}");
        }
    }

    #[test]
    fn serves_with_the_window_or_without() {
        assert_eq!(
            parse(&args(
                "serve --port 9000 --token abcdefgh12345678 --open gear.3dm"
            )),
            Ok(Start::Serve {
                listen: Listen {
                    port: 9000,
                    token: Some("abcdefgh12345678".into()),
                    json: false
                },
                open: Some(PathBuf::from("gear.3dm")),
            })
        );
        let Ok(Start::Unseen {
            plan,
            listen,
            inputs,
            ..
        }) = parse(&args(
            "serve --headless --port 0 --token abcdefgh12345678 --open gear.3dm --json",
        ))
        else {
            panic!("serving with no window");
        };
        assert_eq!(plan.mode, "serve");
        assert_eq!(
            plan.job.map(|job| job.steps),
            Some(vec![Step::Open {
                input: 0,
                name: "gear.3dm".into()
            }])
        );
        assert_eq!(
            listen,
            Some(Listen {
                port: 0,
                token: Some("abcdefgh12345678".into()),
                json: true
            })
        );
        assert_eq!(inputs, vec![PathBuf::from("gear.3dm")]);
        let Ok(Start::Unseen { plan, .. }) = parse(&args("commands --json")) else {
            panic!("the list of commands");
        };
        assert_eq!(plan.mode, "commands");
    }

    #[test]
    fn reads_the_head_of_a_request() {
        let asked = read_head("POST /v1/run?x=1 HTTP/1.1\r\nHost: 127.0.0.1:8765\r\nContent-Type: application/json\r\ncontent-length: 42\r\nAuthorization: Bearer abcdefgh12345678").expect("a request");
        assert_eq!(
            (asked.method.as_str(), asked.target.as_str(), asked.length),
            ("POST", "/v1/run?x=1", 42)
        );
        assert_eq!(asked.header("Content-type"), Some("application/json"));
        assert!(let_in(&asked, "abcdefgh12345678"));
        assert!(!let_in(&asked, "abcdefgh12345679"));
        assert!(!let_in(&asked, "abcdefgh1234567"));
        let own =
            read_head("GET /v1 HTTP/1.1\r\nX-Api-Token: abcdefgh12345678").expect("a request");
        assert!(let_in(&own, "abcdefgh12345678"));
        assert!(!let_in(
            &read_head("GET /v1 HTTP/1.1").expect("a request"),
            "abcdefgh12345678"
        ));
        for (head, status) in [
            ("OPTIONS /v1/run HTTP/1.1", 405),
            ("GET /v1 HTTP/2", 400),
            ("GET v1 HTTP/1.1", 400),
            ("GET /v1 extra HTTP/1.1", 400),
            ("nonsense", 400),
            ("POST /v1/run HTTP/1.1\r\nTransfer-Encoding: chunked", 411),
            ("POST /v1/run HTTP/1.1\r\nContent-Length: many", 413),
            ("POST /v1/run HTTP/1.1\r\nContent-Length: 99999999999", 413),
            ("GET /v1 HTTP/1.1\r\nno colon here", 400),
        ] {
            assert_eq!(read_head(head).expect_err(head).0, status, "{head}");
        }
    }

    #[test]
    fn takes_requests_only_for_this_computer_by_its_own_name() {
        assert!(own_host(Some("127.0.0.1:8765"), 8765));
        assert!(own_host(Some("LocalHost:8765"), 8765));
        assert!(own_host(Some("[::1]:8765"), 8765));
        assert!(!own_host(Some("127.0.0.1:8766"), 8765));
        assert!(!own_host(Some("evil.example:8765"), 8765));
        assert!(!own_host(Some("127.0.0.1"), 8765));
        assert!(!own_host(None, 8765));
    }

    #[test]
    fn makes_tokens_nobody_can_guess() {
        let (a, b) = (new_token().expect("a token"), new_token().expect("a token"));
        assert_eq!(a.len(), 32);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(a, b);
        assert!(same("abc", "abc") && !same("abc", "abd") && !same("abc", "ab"));
    }
}
