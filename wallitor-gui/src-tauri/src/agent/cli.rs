use super::{library, pipe, response};
use clap::{error::ErrorKind, Parser, Subcommand};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{ffi::OsString, io::Write, path::Path, process::ExitCode};

/// Manage Wallitor wallpapers. Only apply explicitly changes playback.
#[derive(Parser)]
#[command(bin_name = concat!(env!("CARGO_PKG_NAME"), ".exe"), no_binary_name = true, version)]
struct Cli {
    /// Emit a single JSON object (the default).
    #[arg(long, global = true)]
    json: bool,
    #[command(subcommand)]
    action: Action,
}

#[derive(Subcommand)]
enum Action {
    /// Check an HTML file, project directory, video or .wallitor package offline.
    Validate {
        #[arg(value_parser = full_path)]
        path: String,
        /// Write a new offline HTML preview snapshot for the bundled agent tool.
        #[arg(long, value_parser = full_path, value_name = "NEW-FILE")]
        snapshot: Option<String>,
    },
    #[command(flatten)]
    Remote(Command),
}

// The command declaration also defines the wire format. Local operations
// such as validate are deliberately absent from the named pipe protocol.
#[derive(Subcommand, Serialize, Deserialize, Debug, PartialEq)]
#[serde(tag = "action", rename_all = "kebab-case", deny_unknown_fields)]
pub(super) enum Command {
    /// List wallpapers and their library IDs.
    List,
    /// List available display targets and the current selection.
    Displays,
    /// Copy a file or project directory into the library.
    Import {
        /// Video, HTML file, project directory or .wallitor package.
        #[arg(value_parser = full_path)]
        path: String,
        /// Set the library display name.
        #[arg(long)]
        name: Option<String>,
        /// Add a description to the wallpaper.
        #[arg(long, default_value = "", hide_default_value = true)]
        description: String,
        /// Add a tag. Repeat for more tags.
        #[arg(long = "tag", value_name = "TAG")]
        tags: Vec<String>,
        /// Copy a local image as the library cover.
        #[arg(long, value_parser = full_path, value_name = "PATH")]
        cover: Option<String>,
    },
    /// Replace a wallpaper's source file or project while keeping its ID.
    Update {
        id: String,
        #[arg(value_parser = full_path)]
        path: String,
    },
    /// Start playback on the selected display or a specified target.
    Apply {
        id: String,
        /// Use a target ID returned by the displays command.
        #[arg(long, value_name = "TARGET")]
        display: Option<String>,
    },
    /// Write a new .wallitor package without overwriting an existing file.
    Export {
        id: String,
        #[arg(value_parser = full_path, value_name = "NEW-FILE.wallitor")]
        path: String,
    },
}

fn full_path(path: &str) -> Result<String, String> {
    std::path::absolute(path)
        .map_err(|e| e.to_string())?
        .into_os_string()
        .into_string()
        .map_err(|_| "Path cannot be represented as UTF-8".into())
}

fn execute(args: impl IntoIterator<Item = impl Into<OsString> + Clone>) -> Result<Value, String> {
    // clap's default parse() prints to the console and exits. Keep help,
    // usage errors and successful commands on the same JSON channel.
    match Cli::try_parse_from(args) {
        Ok(Cli {
            action: Action::Validate { path, snapshot },
            ..
        }) => Ok(response(match snapshot {
            Some(output) => library::preview_snapshot(Path::new(&path), Path::new(&output)),
            None => library::validate(Path::new(&path)),
        })),
        Ok(Cli {
            action: Action::Remote(cmd),
            ..
        }) => pipe::request(&cmd).map_err(|e| e.to_string()),
        Err(e) if matches!(e.kind(), ErrorKind::DisplayHelp | ErrorKind::DisplayVersion) => Ok(
            response(Ok(json!({"version":crate::VERSION,"usage":e.to_string()}))),
        ),
        Err(e) => Err(e.to_string()),
    }
}

fn attach_console_if_needed() {
    use windows_sys::Win32::{
        Foundation::INVALID_HANDLE_VALUE,
        Storage::FileSystem::{GetFileType, FILE_TYPE_UNKNOWN},
        System::Console::{AttachConsole, GetStdHandle, ATTACH_PARENT_PROCESS, STD_OUTPUT_HANDLE},
    };
    // SAFETY: these functions borrow the process's standard handle. Only
    // attach for a console invocation with no usable stdout. Replacing a
    // redirected handle would lose the JSON response sent to an agent.
    unsafe {
        let out = GetStdHandle(STD_OUTPUT_HANDLE);
        if out.is_null() || out == INVALID_HANDLE_VALUE || GetFileType(out) == FILE_TYPE_UNKNOWN {
            AttachConsole(ATTACH_PARENT_PROCESS);
        }
    }
}

pub(crate) fn run_cli(args: Vec<OsString>) -> ExitCode {
    attach_console_if_needed();
    let data = execute(args).unwrap_or_else(|err| response(Err(err)));
    if writeln!(std::io::stdout().lock(), "{data}").is_ok() && data["ok"] == true {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(args: &[&str]) -> Result<Command, String> {
        match Cli::try_parse_from(args.iter().copied())
            .map_err(|e| e.to_string())?
            .action
        {
            Action::Remote(cmd) => Ok(cmd),
            Action::Validate { .. } => Err("Local only".into()),
        }
    }

    #[test]
    fn help_is_generated_from_the_registered_commands() {
        use clap::CommandFactory;
        Cli::command().debug_assert();
        let help = execute(["--help"]).unwrap();
        assert_eq!(help["ok"], true);
        assert_eq!(help["version"], crate::VERSION);
        assert_eq!(execute(["--version"]).unwrap()["version"], crate::VERSION);
        let usage = help["usage"].as_str().unwrap();
        assert!(usage.contains("wallitor-gui.exe"));
        for command in Cli::command().get_subcommands() {
            let name = command.get_name();
            assert!(usage.contains(name));
            let details = execute([name, "--help"]).unwrap();
            assert_eq!(details, execute(["help", name]).unwrap());
            let usage = details["usage"].as_str().unwrap();
            assert!(usage.contains(&format!("wallitor-gui.exe {name}")));
            for option in command.get_arguments().filter_map(|a| a.get_long()) {
                assert!(usage.contains(&format!("--{option}")));
            }
        }
        assert!(execute(["unknown-command"]).is_err());
        assert!(execute(["validate"]).is_err());
        assert!(execute(["--tray", "list"]).is_err());
    }

    #[test]
    fn remote_arguments_keep_their_wire_format() {
        for (args, expected) in [
            (vec!["list", "--json"], json!({"action":"list"})),
            (vec!["displays"], json!({"action":"displays"})),
            (
                vec!["apply", "001", "--display", "2"],
                json!({"action":"apply","id":"001","display":"2"}),
            ),
            (
                vec!["export", "7", "out.wallitor"],
                json!({"action":"export","id":"7","path":full_path("out.wallitor").unwrap()}),
            ),
            (
                vec!["import", "a", "--cover", "b.png"],
                json!({"action":"import","path":full_path("a").unwrap(),"cover":full_path("b.png").unwrap(),"name":null,"description":"","tags":[]}),
            ),
        ] {
            assert_eq!(
                serde_json::to_value(parse(&args).unwrap()).unwrap(),
                expected
            );
        }
        assert!(
            serde_json::from_value::<Command>(json!({"action":"validate","path":"a"})).is_err()
        );
    }

    #[test]
    fn bundled_templates_validate_as_standalone_and_directory_wallpapers() {
        let templates = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../skills/wallitor/templates");
        let (mut standalone, mut projects) = (0, 0);
        for entry in std::fs::read_dir(templates).unwrap() {
            let path = entry.unwrap().path();
            if !path.is_dir()
                && !path
                    .extension()
                    .is_some_and(|e| e.eq_ignore_ascii_case("html"))
            {
                continue;
            }
            let result = execute(["validate", path.to_str().unwrap()]).unwrap();
            assert_eq!(result["ok"], true, "{path:?}: {result}");
            if path.is_dir() {
                assert_eq!(result["project"], true);
                assert!(result["files"].as_u64().unwrap() > 0);
                projects += 1;
            } else {
                assert!(result["project"].is_null());
                standalone += 1;
            }
        }
        assert!(standalone > 0 && projects > 0);
    }

    #[test]
    fn preview_snapshot_is_offline_scoped_and_never_overwrites() {
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("月光");
        std::fs::create_dir(&project).unwrap();
        let entry = project.join("index.html");
        let html = r#"<script type="application/json" id="wallitor-properties">{"on":{"type":"toggle","label":"On","default":true}}</script>"#;
        std::fs::write(&entry, html).unwrap();
        std::fs::write(project.join("app.js"), "hello()").unwrap();
        std::fs::write(project.join("private.txt"), "sensitive").unwrap();
        let run = |src: &Path, out: &Path| {
            execute([
                "validate",
                src.to_str().unwrap(),
                "--snapshot",
                out.to_str().unwrap(),
            ])
            .unwrap()
        };
        let raw = dir.path().join("raw.bin");
        assert_eq!(run(&entry, &raw)["ok"], true);
        assert_eq!(run(&project, &raw)["ok"], false);
        assert_eq!(std::fs::read_to_string(&raw).unwrap(), html);
        let output = dir.path().join("project.bin");
        let report = run(&project, &output);
        assert_eq!(report["ok"], true);
        assert_eq!(report["files"], 2);
        assert_eq!(report["bytes"], html.len() + 7);
        assert_eq!(report["properties"]["on"]["default"], true);
        let data = std::fs::read(&output).unwrap();
        assert!(data.starts_with(b"WLP1"));
        assert!(!data.windows(9).any(|w| w == b"sensitive"));
        let other = dir.path().join("unwritten.bin");
        let video = dir.path().join("video.mp4");
        std::fs::write(&video, [1]).unwrap();
        assert_eq!(run(&video, &other)["ok"], false);
        std::fs::write(entry, " ").unwrap();
        assert_eq!(run(&project, &other)["ok"], false);
        assert!(!other.exists());
    }

    #[test]
    fn validate_directory_without_contacting_the_gui() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_str().unwrap();
        let validate = || execute(["validate", path]).unwrap();
        assert_eq!(validate()["ok"], false);
        std::fs::write(dir.path().join("index.html"), "Page").unwrap();
        std::fs::write(dir.path().join("style.css"), "a{}").unwrap();
        std::fs::write(dir.path().join("app.js"), "").unwrap();
        assert_eq!(
            validate(),
            json!({"ok":true,"type":"html","project":true,"files":3,"bytes":7,"properties":{}})
        );
        for cmd in [vec!["import", path], vec!["update", "19", path]] {
            let request = parse(&cmd).unwrap();
            assert_eq!(serde_json::to_value(request).unwrap()["path"], path);
        }
    }

    #[test]
    fn standalone_validation_and_command_parsing() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("风 景.html");
        std::fs::write(&file, "<html>Test</html>").unwrap();
        let output = execute(["validate", file.to_str().unwrap(), "--json"]).unwrap();
        assert_eq!(output, json!({"ok":true,"type":"html","properties":{}}));
        let request = parse(&[
            "import",
            "风 景.html",
            "--name",
            "风 景",
            "--tag",
            "A",
            "--tag",
            "B",
        ])
        .unwrap();
        let encoded = serde_json::to_value(&request).unwrap();
        assert_eq!(encoded["tags"], json!(["A", "B"]));
        assert_eq!(encoded["name"], "风 景");
        assert!(std::path::Path::new(encoded["path"].as_str().unwrap()).is_absolute());
        assert_eq!(serde_json::from_value::<Command>(encoded).unwrap(), request);
        for bad in [
            vec!["apply"],
            vec!["apply", "a", "--display"],
            vec!["import", "a", "--apply"],
            vec!["list", "x"],
        ] {
            assert!(parse(&bad).is_err());
        }
    }
}
