//! Packages for the Python inside the app: a folder of wheels in the app's own data, and the
//! one way they come in from the internet.
//!
//! Python itself runs in the page, shut off from the network.  When the person asks for a
//! package, this side fetches it, from the three places packages for that Python are kept and
//! from nowhere else, and checks it against the number those places give for it.  After that it
//! is used from the folder, with no network.

use std::path::{Path, PathBuf};
use std::time::Duration;

use reqwest::Url;
use sha2::{Digest, Sha256};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager};

/// The largest package taken (400 MiB); the list of a project on PyPI is far smaller.
const LARGEST: u64 = 400 << 20;

/// Whether an address is one packages come from.
fn known_place(raw: &str) -> Result<Url, String> {
    let url = Url::parse(raw).map_err(|_| "That is not a web address.".to_string())?;
    let good = url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && match url.host_str() {
            Some("pypi.org") => url.path().starts_with("/pypi/"),
            Some("files.pythonhosted.org") => url.path().starts_with("/packages/"),
            Some("cdn.jsdelivr.net") => url.path().starts_with("/pyodide/v"),
            _ => false,
        };
    if good {
        Ok(url)
    } else {
        Err("Packages are fetched from PyPI and from Pyodide's own collection only.".into())
    }
}

/// A name fit for a file in the folder: a wheel, or the list of what is there.
fn file_name(raw: &str) -> Result<&str, String> {
    let good = raw.len() <= 240
        && !raw.starts_with('.')
        && raw
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '+' | '!'))
        && (raw.ends_with(".whl") || raw == "packages.json");
    if good {
        Ok(raw)
    } else {
        Err(format!("{raw} is not the name of a package's file."))
    }
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|place| place.join("python"))
        .map_err(|error| error.to_string())
}

/// Writes a file whole or not at all.
fn put(folder: &Path, name: &str, bytes: &[u8]) -> Result<(), String> {
    let told = |error: std::io::Error| format!("{name} could not be kept: {error}");
    std::fs::create_dir_all(folder).map_err(told)?;
    let half = folder.join(format!(".{name}.part"));
    std::fs::write(&half, bytes).map_err(told)?;
    std::fs::rename(&half, folder.join(name)).map_err(told)
}

/// The ciphers connections use, said once for the whole program.
// Deprecated in favour of a provider that needs a C compiler and more on every system it is
// built for; this one is safe, but without the newest key exchange.
#[allow(deprecated)]
fn ciphers() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}

fn client() -> Result<reqwest::Client, String> {
    ciphers();
    reqwest::Client::builder()
        .user_agent(concat!("nurbs-studio/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        // Another place it is sent on to has to be one of the three as well.
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() > 5 || known_place(attempt.url().as_str()).is_err() {
                attempt.stop()
            } else {
                attempt.follow()
            }
        }))
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(60))
        .build()
        .map_err(|error| error.to_string())
}

/// What stands at an address; `None` when there is nothing.
async fn fetch(raw: &str) -> Result<Option<Vec<u8>>, String> {
    let url = known_place(raw)?;
    let host = url.host_str().unwrap_or_default().to_string();
    let unreached = |error: reqwest::Error| {
        format!("{host} could not be reached ({error}). Packages are fetched from the internet once; after that they work without it.")
    };
    let mut answer = client()?.get(url).send().await.map_err(unreached)?;
    if answer.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !answer.status().is_success() {
        return Err(format!("{host} answered {}.", answer.status()));
    }
    let mut bytes = Vec::new();
    while let Some(part) = answer.chunk().await.map_err(|error| error.to_string())? {
        if bytes.len() as u64 + part.len() as u64 > LARGEST {
            return Err("That package is too large.".into());
        }
        bytes.extend_from_slice(&part);
    }
    Ok(Some(bytes))
}

/// What PyPI says of a project, as the text of its JSON; nothing when it knows none.
#[tauri::command]
pub async fn python_project(url: String) -> Result<Option<String>, String> {
    let found = fetch(&url).await?;
    Ok(found.map(|bytes| String::from_utf8_lossy(&bytes).into_owned()))
}

/// Fetches a package into the folder, if it is the one its number says; gives its bytes back.
#[tauri::command]
pub async fn python_fetch(
    app: AppHandle,
    url: String,
    name: String,
    sha256: String,
) -> Result<Response, String> {
    let name = file_name(&name)?.to_string();
    let bytes = fetch(&url)
        .await?
        .ok_or_else(|| format!("{name} is not where it should be."))?;
    let number: String = Sha256::digest(&bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    if !number.eq_ignore_ascii_case(sha256.trim()) {
        return Err(format!(
            "{name} came damaged, or is not the file it should be: it was not kept."
        ));
    }
    put(&folder(&app)?, &name, &bytes)?;
    Ok(Response::new(bytes))
}

/// A file of the folder; empty when it is not there.
#[tauri::command]
pub fn python_get(app: AppHandle, name: String) -> Result<Response, String> {
    let path = folder(&app)?.join(file_name(&name)?);
    if !path.is_file() {
        return Ok(Response::new(Vec::new()));
    }
    std::fs::read(&path)
        .map(Response::new)
        .map_err(|error| format!("{name} cannot be read: {error}"))
}

/// Keeps a file in the folder: a wheel the person gave, or the list of what is there.
#[tauri::command]
pub fn python_put(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The package was not sent as raw bytes.".into());
    };
    let name = crate::name_header(&request);
    put(&folder(&app)?, file_name(&name)?, bytes)
}

/// Takes a wheel out of the folder.
#[tauri::command]
pub fn python_drop(app: AppHandle, name: String) -> Result<(), String> {
    let path = folder(&app)?.join(file_name(&name)?);
    if path.is_file() {
        std::fs::remove_file(&path)
            .map_err(|error| format!("{name} cannot be removed: {error}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packages_come_from_three_places_only() {
        for good in [
            "https://pypi.org/pypi/scipy/json",
            "https://files.pythonhosted.org/packages/ab/cd/x-1.0-py3-none-any.whl",
            "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
        ] {
            assert!(known_place(good).is_ok(), "{good}");
        }
        for bad in [
            "http://pypi.org/pypi/scipy/json",
            "https://pypi.org/account/login",
            "https://pypi.org.example.com/pypi/x/json",
            "https://pypi.org:8443/pypi/x/json",
            "https://someone@pypi.org/pypi/x/json",
            "https://cdn.jsdelivr.net/npm/left-pad",
            "file:///etc/passwd",
            "words",
        ] {
            assert!(known_place(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn only_wheels_and_the_list_are_kept() {
        assert!(file_name("numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl").is_ok());
        assert!(file_name("packages.json").is_ok());
        for bad in [
            "../x.whl",
            "a/b.whl",
            ".x.whl",
            "x.exe",
            "",
            "x y.whl",
            "c:\\x.whl",
        ] {
            assert!(file_name(bad).is_err(), "{bad}");
        }
        let place =
            std::env::temp_dir().join(format!("nurbs-studio-python-{}", std::process::id()));
        put(&place, "x-1.0-py3-none-any.whl", b"wheel").unwrap();
        assert_eq!(
            std::fs::read(place.join("x-1.0-py3-none-any.whl")).unwrap(),
            b"wheel"
        );
        assert_eq!(std::fs::read_dir(&place).unwrap().count(), 1);
        std::fs::remove_dir_all(&place).unwrap();
    }
}
