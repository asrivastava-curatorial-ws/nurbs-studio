//! Lets a script's worker wait for the window.
//!
//! Python runs in a worker of the web view and cannot stop there for an answer that the window
//! has to work out first (or ask the person for).  A worker may, though, load something and
//! stand still until it has come.  So it sends its question to the window as a message, asks for
//! `nsask://localhost/<number>`, and stands still; the window works the answer out and hands it
//! over with the command `answer_script`, and the load ends with it.

use std::collections::HashMap;
use std::sync::Mutex;
use tauri::http::{header, Request, Response, StatusCode};
use tauri::UriSchemeResponder;

/// What is known of a question: its answer, come first, or the worker, waiting for it.
enum Slot {
    Told(String),
    Waiting(UriSchemeResponder),
}

/// The questions that are open, by the number the worker gave them.
#[derive(Default)]
pub struct Answers(Mutex<HashMap<String, Slot>>);

/// More than this many open at once are not a script's doing.
const MOST: usize = 64;

fn reply(responder: UriSchemeResponder, status: StatusCode, text: String) {
    let mut response = Response::new(text.into_bytes());
    *response.status_mut() = status;
    let headers = response.headers_mut();
    for (name, value) in [
        (header::CONTENT_TYPE, "text/plain; charset=utf-8"),
        (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
        (header::CACHE_CONTROL, "no-store"),
    ] {
        headers.insert(name, header::HeaderValue::from_static(value));
    }
    responder.respond(response);
}

impl Answers {
    /// The worker asks for the answer to a question: it has it now, or stands still until it comes.
    pub fn wait(&self, request: &Request<Vec<u8>>, responder: UriSchemeResponder) {
        let number = request.uri().path().trim_start_matches('/').to_string();
        if number.is_empty() || number.len() > 80 {
            return reply(responder, StatusCode::BAD_REQUEST, String::new());
        }
        let Ok(mut open) = self.0.lock() else {
            return reply(responder, StatusCode::INTERNAL_SERVER_ERROR, String::new());
        };
        match open.remove(&number) {
            Some(Slot::Told(text)) => {
                drop(open);
                reply(responder, StatusCode::OK, text);
            }
            _ if open.len() >= MOST => {
                drop(open);
                reply(responder, StatusCode::TOO_MANY_REQUESTS, String::new());
            }
            _ => {
                open.insert(number, Slot::Waiting(responder));
            }
        }
    }

    /// The window has the answer: the worker goes on with it, or finds it when it asks.
    pub fn tell(&self, number: String, text: String) -> Result<(), String> {
        let mut open = self.0.lock().map_err(|e| e.to_string())?;
        match open.remove(&number) {
            Some(Slot::Waiting(responder)) => {
                drop(open);
                reply(responder, StatusCode::OK, text);
            }
            _ if open.len() >= MOST => {
                return Err("Too many answers are waiting to be fetched.".into())
            }
            _ => {
                open.insert(number, Slot::Told(text));
            }
        }
        Ok(())
    }

    /// A script was stopped: nothing it asked is waited for any longer.
    pub fn forget(&self) {
        if let Ok(mut open) = self.0.lock() {
            for (_, slot) in open.drain() {
                if let Slot::Waiting(responder) = slot {
                    reply(responder, StatusCode::GONE, String::new());
                }
            }
        }
    }
}

#[tauri::command]
pub fn answer_script(
    state: tauri::State<'_, Answers>,
    number: String,
    text: String,
) -> Result<(), String> {
    state.tell(number, text)
}

#[tauri::command]
pub fn forget_script(state: tauri::State<'_, Answers>) {
    state.forget();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_that_come_first_are_kept_and_too_many_are_refused() {
        let answers = Answers::default();
        for i in 0..MOST {
            assert!(answers.tell(format!("a{i}"), "x".into()).is_ok());
        }
        assert!(answers.tell("one more".into(), "x".into()).is_err());
        answers.forget();
        assert!(answers.tell("one more".into(), "x".into()).is_ok());
    }
}
