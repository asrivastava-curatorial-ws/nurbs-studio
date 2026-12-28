//! AutoCAD drawings (.dwg), read and written by the acadrust library.
//!
//! The page knows DXF, the same drawings as text.  So a .dwg file is read into DXF, with its
//! solids beside it (they are ACIS files inside the drawing, which the page has another reader
//! for), and written from DXF.
//!
//! A drawing may come from anywhere, and a damaged one may stop its reader or ask for more
//! memory than there is.  The work is therefore done by a program of its own: this same
//! program, started again with `--dwg-job` in place of a window.

use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use acadrust::entities::{AcisData, EntityCommon, EntityType};
use acadrust::io::dwg::DwgReadOptions;
use acadrust::types::{Color, DxfVersion};
use acadrust::{CadDocument, DwgReader, DwgWriter, DxfReader, DxfWriter};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager};

/// The word that makes this program do one drawing and end.
pub const JOB: &str = "--dwg-job";

/// How long one drawing may take.
const LONGEST: Duration = Duration::from_secs(300);

/// A solid, region or surface of a drawing.
#[derive(serde::Serialize)]
struct Body {
    kind: &'static str,
    layer: String,
    /// AutoCAD's number for a colour, or red, green and blue; neither when it is its layer's.
    #[serde(skip_serializing_if = "Option::is_none")]
    index: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    rgb: Option<[u8; 3]>,
    /// The block it stands in; empty in the drawing itself.
    block: String,
    /// Whether its ACIS data is the binary kind.
    binary: bool,
    bytes: usize,
}

#[derive(serde::Serialize)]
struct Read {
    /// The version of the file, as AutoCAD writes it ("AC1032").
    version: String,
    dxf: usize,
    bodies: Vec<Body>,
}

fn body_of(entity: &EntityType) -> Option<(&'static str, &EntityCommon, &AcisData)> {
    match entity {
        EntityType::Solid3D(e) => Some(("solid", &e.common, &e.acis_data)),
        EntityType::Region(e) => Some(("region", &e.common, &e.acis_data)),
        EntityType::Body(e) => Some(("body", &e.common, &e.acis_data)),
        EntityType::Surface(e) => Some(("surface", &e.common, &e.acis_data)),
        _ => None,
    }
}

/// Where in a drawing an entity stands: a block's name, nothing for the drawing itself, or
/// `None` for the sheets it is laid out on.
fn place_of(document: &CadDocument, common: &EntityCommon) -> Option<String> {
    let Some(record) = document
        .block_records
        .iter()
        .find(|record| record.handle == common.owner_handle)
    else {
        return Some(String::new());
    };
    let name = record.name.to_ascii_uppercase();
    if name.starts_with("*MODEL_SPACE") {
        Some(String::new())
    } else if name.starts_with("*PAPER_SPACE") {
        None
    } else {
        Some(record.name.clone())
    }
}

/// Whether a file begins as a drawing of a version that can be read.
fn known(bytes: &[u8]) -> Result<(), String> {
    let mark = bytes.get(..6).unwrap_or_default();
    match mark {
        b"AC1006" | b"AC1009" | b"AC1012" | b"AC1014" | b"AC1015" | b"AC1018" | b"AC1021"
        | b"AC1024" | b"AC1027" | b"AC1032" => Ok(()),
        [b'A', b'C', ..] | [b'M', b'C', ..] => {
            Err("it is of a version of AutoCAD that is not known, or from before release 10".into())
        }
        _ => Err("it is no AutoCAD drawing".into()),
    }
}

/// A drawing as DXF with its solids behind it: the length of the list first, the list
/// (JSON), the DXF, and each solid's data in the order of the list.
fn read(bytes: Vec<u8>) -> Result<Vec<u8>, String> {
    known(&bytes)?;
    // What is damaged in it is passed over, as long as anything is left.
    let options = DwgReadOptions::failsafe();
    let outcome = DwgReader::from_stream_with_options(Cursor::new(bytes), options)
        .read_with_stats()
        .map_err(|error| error.to_string())?;
    let document = outcome.document;
    if document.entities().next().is_none() {
        if let Some(first) = outcome.stats.diagnostics.first() {
            return Err(format!("it is damaged ({})", first.message));
        }
    }
    let dxf = DxfWriter::new(&document)
        .write_to_vec()
        .map_err(|error| error.to_string())?;
    let mut bodies = Vec::new();
    let mut data: Vec<u8> = Vec::new();
    for entity in document.entities() {
        let Some((kind, common, acis)) = body_of(entity) else {
            continue;
        };
        let raw: &[u8] = if acis.is_binary {
            &acis.sab_data
        } else {
            acis.sat_data.as_bytes()
        };
        if raw.is_empty() || common.invisible {
            continue;
        }
        let Some(block) = place_of(&document, common) else {
            continue;
        };
        data.extend_from_slice(raw);
        bodies.push(Body {
            kind,
            layer: common.layer.clone(),
            index: match common.color {
                Color::Index(n) => Some(n),
                _ => None,
            },
            rgb: match common.color {
                Color::Rgb { r, g, b } => Some([r, g, b]),
                _ => None,
            },
            block,
            binary: acis.is_binary,
            bytes: raw.len(),
        });
    }
    let list = serde_json::to_vec(&Read {
        version: format!("{:?}", document.version),
        dxf: dxf.len(),
        bodies,
    })
    .map_err(|error| error.to_string())?;
    let mut out = Vec::with_capacity(4 + list.len() + dxf.len() + data.len());
    let length = u32::try_from(list.len()).map_err(|_| "too many solids".to_string())?;
    out.extend_from_slice(&length.to_le_bytes());
    out.extend_from_slice(&list);
    out.extend_from_slice(&dxf);
    out.extend_from_slice(&data);
    Ok(out)
}

/// The year a drawing is written for, as the version AutoCAD keeps in the file.
fn version_for(year: &str) -> Option<DxfVersion> {
    Some(match year {
        "2000" => DxfVersion::AC1015,
        "2004" => DxfVersion::AC1018,
        "2007" => DxfVersion::AC1021,
        "2010" => DxfVersion::AC1024,
        "2013" => DxfVersion::AC1027,
        "2018" => DxfVersion::AC1032,
        _ => return None,
    })
}

/// DXF as a .dwg file of the version asked for.
fn write(bytes: Vec<u8>, year: &str) -> Result<Vec<u8>, String> {
    let version = version_for(year).ok_or_else(|| format!("{year} is no version of .dwg"))?;
    let mut document = DxfReader::from_reader(Cursor::new(bytes))
        .and_then(DxfReader::read)
        .map_err(|error| error.to_string())?;
    document.version = version;
    DwgWriter::write_to_vec(&document).map_err(|error| error.to_string())
}

/// What the program does when it was started for a drawing: `read IN OUT` or `write YEAR IN OUT`.
/// Gives the number it ends with.
pub fn job(args: &[String]) -> i32 {
    let work = |from: &str| std::fs::read(from).map_err(|error| error.to_string());
    let (done, to) = match args {
        [what, from, to] if what == "read" => (work(from).and_then(read), to),
        [what, year, from, to] if what == "write" => {
            (work(from).and_then(|bytes| write(bytes, year)), to)
        }
        _ => {
            eprintln!("read IN OUT, or write YEAR IN OUT");
            return 2;
        }
    };
    match done.and_then(|bytes| std::fs::write(to, bytes).map_err(|error| error.to_string())) {
        Ok(()) => 0,
        Err(why) => {
            eprintln!("{why}");
            1
        }
    }
}

/// A folder of its own for one drawing, taken away when it is done.
struct Desk(PathBuf);

impl Desk {
    fn new(app: &AppHandle) -> Result<Self, String> {
        let mut number = [0_u8; 8];
        getrandom::fill(&mut number).map_err(|error| error.to_string())?;
        let name: String = number.iter().map(|byte| format!("{byte:02x}")).collect();
        let folder = app
            .path()
            .app_cache_dir()
            .map_err(|error| error.to_string())?
            .join("drawings")
            .join(name);
        std::fs::create_dir_all(&folder)
            .map_err(|error| format!("Could not make {}: {error}", folder.display()))?;
        Ok(Self(folder))
    }
    fn file(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }
}

impl Drop for Desk {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Runs this program for one drawing, and waits for it.
fn run(args: &[&std::ffi::OsStr], log: &Path) -> Result<(), String> {
    let program = std::env::current_exe().map_err(|error| error.to_string())?;
    let said = std::fs::File::create(log).map_err(|error| error.to_string())?;
    let mut command = Command::new(program);
    command
        .arg(JOB)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(said);
    crate::render::quiet(&mut command);
    let mut child = command
        .spawn()
        .map_err(|error| format!("The reader of drawings could not be started: {error}"))?;
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() > LONGEST => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("The drawing took more than five minutes, and was given up.".into());
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(20)),
            Err(error) => return Err(error.to_string()),
        }
    };
    if status.success() {
        return Ok(());
    }
    let words = std::fs::read_to_string(log).unwrap_or_default();
    let last = words.lines().rfind(|line| !line.trim().is_empty());
    Err(match (status.code(), last) {
        (Some(1), Some(line)) => line.chars().take(300).collect(),
        _ => "the drawing is damaged, or too large".into(),
    })
}

/// The body of a request as bytes, and one of its headers.
fn sent(request: &Request<'_>, header: &str) -> Result<(Vec<u8>, String), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The drawing was not sent as raw bytes.".into());
    };
    let word = request
        .headers()
        .get(header)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .to_string();
    Ok((bytes.clone(), word))
}

/// Reads a .dwg file: its DXF and solids (see `read`).
#[tauri::command]
pub async fn dwg_read(app: AppHandle, request: Request<'_>) -> Result<Response, String> {
    let (bytes, _) = sent(&request, "x-version")?;
    tauri::async_runtime::spawn_blocking(move || {
        let desk = Desk::new(&app)?;
        let (from, to) = (desk.file("in.dwg"), desk.file("out"));
        std::fs::write(&from, bytes).map_err(|error| error.to_string())?;
        run(
            &["read".as_ref(), from.as_os_str(), to.as_os_str()],
            &desk.file("said"),
        )?;
        std::fs::read(&to)
            .map(Response::new)
            .map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Writes DXF as a .dwg file for the year in `X-Version`.
#[tauri::command]
pub async fn dwg_write(app: AppHandle, request: Request<'_>) -> Result<Response, String> {
    let (bytes, year) = sent(&request, "x-version")?;
    if version_for(&year).is_none() {
        return Err(format!("There is no version {year} of .dwg."));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let desk = Desk::new(&app)?;
        let (from, to) = (desk.file("in.dxf"), desk.file("out.dwg"));
        std::fs::write(&from, bytes).map_err(|error| error.to_string())?;
        run(
            &[
                "write".as_ref(),
                year.as_ref(),
                from.as_os_str(),
                to.as_os_str(),
            ],
            &desk.file("said"),
        )?;
        std::fs::read(&to)
            .map(Response::new)
            .map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use acadrust::entities::{Circle, Line};

    fn list_of(out: &[u8]) -> (serde_json::Value, String) {
        let length = u32::from_le_bytes(out[..4].try_into().unwrap()) as usize;
        let list: serde_json::Value = serde_json::from_slice(&out[4..4 + length]).unwrap();
        let dxf = list["dxf"].as_u64().unwrap() as usize;
        let text = String::from_utf8_lossy(&out[4 + length..4 + length + dxf]).into_owned();
        (list, text)
    }

    /// A drawing of a line and a circle, as DXF.
    fn drawing() -> Vec<u8> {
        let mut document = CadDocument::new();
        let mut line = Line::from_coords(0.0, 0.0, 0.0, 100.0, 50.0, 0.0);
        line.common.color = Color::RED;
        document.add_entity(EntityType::Line(line)).unwrap();
        let circle = Circle {
            radius: 12.5,
            ..Circle::default()
        };
        document.add_entity(EntityType::Circle(circle)).unwrap();
        DxfWriter::new(&document).write_to_vec().unwrap()
    }

    #[test]
    fn every_version_is_written_and_read_again() {
        for (year, mark) in [
            ("2000", "AC1015"),
            ("2004", "AC1018"),
            ("2007", "AC1021"),
            ("2010", "AC1024"),
            ("2013", "AC1027"),
            ("2018", "AC1032"),
        ] {
            let dwg = write(drawing(), year).unwrap();
            assert_eq!(&dwg[..6], mark.as_bytes(), "{year}");
            let (list, dxf) = list_of(&read(dwg).unwrap());
            assert_eq!(list["version"], mark);
            assert!(dxf.contains("LINE") && dxf.contains("CIRCLE") && dxf.contains("12.5"));
        }
    }

    #[test]
    fn what_is_no_drawing_is_refused() {
        assert!(read(b"This is no drawing at all, only words.".to_vec()).is_err());
        assert!(write(drawing(), "1997").is_err());
        assert_eq!(job(&["read".into()]), 2);
        assert_eq!(
            job(&["read".into(), "/no/such/file".into(), "/no/out".into()]),
            1
        );
    }
}
