//! One local CLI command at a time. Rust owns all file operations. Only the
//! existing main WebView can select the playback target and confirm success.
use crate::handler::wallpaper::library;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::Path;
use std::sync::{mpsc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

mod cli;
mod pipe;
pub use cli::run_cli;

#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(tag = "action", rename_all = "lowercase", deny_unknown_fields)]
enum Command {
    List,
    Displays,
    Import {
        path: String,
        name: Option<String>,
        description: String,
        tags: Vec<String>,
        cover: Option<String>,
    },
    Update {
        id: String,
        path: String,
    },
    Apply {
        id: String,
        display: Option<String>,
    },
    Export {
        id: String,
        path: String,
    },
}

#[derive(Default)]
pub struct Mailbox(Mutex<Option<Pending>>);

struct Pending {
    request: Option<Value>,
    operation: Option<Command>,
    committed: Option<Value>,
    id: u64,
    reply: mpsc::Sender<Value>,
}

#[tauri::command]
pub fn agent_next(state: State<'_, Mailbox>) -> Option<Value> {
    state.0.lock().ok()?.as_mut()?.request.take()
}

#[tauri::command]
pub fn agent_reply(state: State<'_, Mailbox>, request_id: u64, result: Value) {
    if let Ok(mut slot) = state.0.lock() {
        if slot.as_ref().is_some_and(|p| p.id == request_id) {
            if let Some(p) = slot.take() {
                let _ = p.reply.send(result);
            }
        }
    }
}

#[tauri::command]
pub async fn agent_execute(state: State<'_, Mailbox>, request_id: u64) -> Result<Value, String> {
    // The WebView can release only an existing request, once. Paths never
    // enter the event bus or come from a WebView-controlled argument.
    let command = state
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .as_mut()
        .filter(|p| p.id == request_id && p.request.is_none())
        .and_then(|p| p.operation.take())
        .ok_or("No matching agent command")?;
    let result = tauri::async_runtime::spawn_blocking(move || run_library(command))
        .await
        .map_err(|e| e.to_string())??;
    if let Some(p) = state
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .as_mut()
        .filter(|p| p.id == request_id)
    {
        p.committed = Some(result.clone());
    }
    Ok(result)
}

fn dispatch(app: &AppHandle, command: Command) -> Result<Value, String> {
    let mut request = match &command {
        Command::List => return library::list(),
        Command::Apply { .. } | Command::Displays => {
            serde_json::to_value(&command).map_err(|e| e.to_string())?
        }
        Command::Import { .. } => json!({"action":"import"}),
        Command::Update { id, .. } => json!({"action":"update","id":id}),
        Command::Export { id, .. } => json!({"action":"export","id":id}),
    };
    use std::sync::atomic::{AtomicU64, Ordering};
    static ID: AtomicU64 = AtomicU64::new(1);
    let id = ID.fetch_add(1, Ordering::Relaxed);
    request["requestId"] = id.into();
    let (reply, receive) = mpsc::channel();
    let mailbox = app.state::<Mailbox>();
    *mailbox.0.lock().map_err(|e| e.to_string())? = Some(Pending {
        request: Some(request),
        operation: Some(command),
        committed: None,
        id,
        reply,
    });
    // On cold startup the notification may precede the JS listener. The
    // listener also drains the mailbox after registering, without polling.
    let _ = app.emit_to("main", "wallitor-agent-request", ());
    let response = receive.recv_timeout(Duration::from_secs(150));
    let pending = mailbox.0.lock().map_err(|e| e.to_string())?.take();
    if let Some(mut saved) = pending.and_then(|p| p.committed) {
        saved["warning"] = "The library was saved. Refresh Wallitor manually.".into();
        return Ok(saved);
    }
    let value = response
        .map_err(|_| "Wallitor did not acknowledge the request. Check its current state.")?;
    if let Some(error) = value.get("error").and_then(Value::as_str) {
        return Err(error.to_owned());
    }
    Ok(value)
}

fn run_library(command: Command) -> Result<Value, String> {
    let id = match command {
        Command::List | Command::Displays | Command::Apply { .. } => {
            return Err("Unexpected agent command".into())
        }
        Command::Export { id, path } => {
            library::export(&id, Path::new(&path))?;
            return Ok(json!({"id":id,"path":path}));
        }
        Command::Import {
            path,
            name,
            description,
            tags,
            cover,
        } => library::add(Path::new(&path), name, description, tags, cover)?,
        Command::Update { id, path } => {
            library::update(&id, Path::new(&path))?;
            id
        }
    };
    Ok(json!({"id":id}))
}

fn response(result: Result<Value, String>) -> Value {
    match result {
        Ok(mut data) => {
            data["ok"] = true.into();
            data
        }
        Err(error) => json!({"ok":false,"error":error}),
    }
}

pub fn start(app: AppHandle) -> std::io::Result<()> {
    app.manage(Mailbox::default());
    std::thread::Builder::new()
        .name("wallitor-agent".into())
        .spawn(move || {
            if let Err(error) = pipe::serve(|cmd| response(dispatch(&app, cmd))) {
                // A denied or occupied pipe should not disable ordinary GUI use.
                eprintln!("Wallitor CLI unavailable: {error}");
            }
        })?;
    Ok(())
}
