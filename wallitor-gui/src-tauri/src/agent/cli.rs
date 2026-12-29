use super::{library, pipe, response, Command};
use serde_json::{json, Value};
use std::process::ExitCode;

const USAGE: &str = "\
wallitor-cli validate <file.html|project-directory|video|file.wallitor>
wallitor-cli list
wallitor-cli displays
wallitor-cli import <file|project-directory> [--name <name>] [--description <text>] [--tag <tag>]... [--cover <path>]
wallitor-cli update <id> <file|project-directory>
wallitor-cli apply <id> [--display <id>]
wallitor-cli export <id> <new-file.wallitor>
All commands emit one JSON object. Only apply starts playback.";

fn full_path(path: &str) -> Result<String, String> {
    std::path::absolute(path)
        .map_err(|e| e.to_string())?
        .into_os_string()
        .into_string()
        .map_err(|_| "Path cannot be represented as UTF-8".into())
}

fn parse(args: &[String]) -> Result<Command, String> {
    let mut args = args.iter().map(String::as_str);
    let missing = || USAGE.to_string();
    let command = match args.next().ok_or_else(missing)? {
        "list" => Command::List,
        "displays" => Command::Displays,
        "import" => {
            let path = full_path(args.next().ok_or_else(missing)?)?;
            let (mut name, mut cover, mut description, mut tags) =
                (None, None, String::new(), vec![]);
            while let Some(key) = args.next() {
                let value = args.next().ok_or_else(missing)?;
                match key {
                    "--name" => name = Some(value.to_owned()),
                    "--description" => description = value.to_owned(),
                    "--tag" => tags.push(value.to_owned()),
                    "--cover" => cover = Some(full_path(value)?),
                    _ => return Err(missing()),
                }
            }
            Command::Import {
                path,
                name,
                description,
                tags,
                cover,
            }
        }
        "update" => Command::Update {
            id: args.next().ok_or_else(missing)?.to_owned(),
            path: full_path(args.next().ok_or_else(missing)?)?,
        },
        "apply" => Command::Apply {
            id: args.next().ok_or_else(missing)?.to_owned(),
            display: match args.next() {
                None => None,
                Some("--display") => Some(args.next().ok_or_else(missing)?.to_owned()),
                _ => return Err(missing()),
            },
        },
        "export" => Command::Export {
            id: args.next().ok_or_else(missing)?.to_owned(),
            path: full_path(args.next().ok_or_else(missing)?)?,
        },
        _ => return Err(missing()),
    };
    if args.next().is_some() {
        return Err(missing());
    }
    Ok(command)
}

fn execute(mut args: Vec<String>) -> Result<Value, String> {
    if args.last().is_some_and(|a| a == "--json") {
        args.pop();
    }
    let first = args.first().map(String::as_str);
    if matches!(first, None | Some("help" | "-h" | "--help")) {
        return Ok(response(Ok(
            json!({"version":crate::VERSION,"usage":USAGE}),
        )));
    }
    if first == Some("validate") {
        if args.len() != 2 {
            return Err(USAGE.to_owned());
        }
        return Ok(response(library::validate(std::path::Path::new(
            &full_path(&args[1])?,
        ))));
    }
    let cmd = parse(&args)?;
    pipe::request(&cmd).map_err(|e| e.to_string())
}

pub fn run_cli() -> ExitCode {
    let args: Result<Vec<String>, String> = std::env::args_os()
        .skip(1)
        .map(|s| {
            s.into_string()
                .map_err(|_| "Invalid Unicode argument".to_owned())
        })
        .collect();
    let data = args
        .and_then(execute)
        .unwrap_or_else(|err| response(Err(err)));
    println!("{data}");
    if data["ok"] == true {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn args(argv: &[&str]) -> Vec<String> {
        argv.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn bundled_templates_validate_as_standalone_and_directory_wallpapers() {
        let templates = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../skills/wallitor/templates");
        let validate = |name: &str| {
            let path = templates.join(name);
            execute(args(&["validate", path.to_str().unwrap()])).unwrap()
        };
        let page = validate("wallpaper.html");
        assert_eq!(page["ok"], true);
        assert!(page["project"].is_null());
        let project = validate("comet");
        assert_eq!(project["ok"], true);
        assert_eq!(project["project"], true);
        assert_eq!(project["files"], 3);
        assert!(!project["properties"].as_object().unwrap().is_empty());
    }

    #[test]
    fn validate_directory_without_contacting_the_gui() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_str().unwrap();
        let validate = || execute(args(&["validate", path])).unwrap();
        assert_eq!(validate()["ok"], false);
        std::fs::write(dir.path().join("index.html"), "Page").unwrap();
        std::fs::write(dir.path().join("style.css"), "a{}").unwrap();
        std::fs::write(dir.path().join("app.js"), "").unwrap();
        assert_eq!(
            validate(),
            json!({"ok":true,"type":"html","project":true,"files":3,"bytes":7,"properties":{}})
        );
        for cmd in [vec!["import", path], vec!["update", "19", path]] {
            let request = parse(&args(&cmd)).unwrap();
            assert_eq!(serde_json::to_value(request).unwrap()["path"], path);
        }
    }

    #[test]
    fn standalone_validation_and_command_parsing() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("风 景.html");
        std::fs::write(&file, "<html>Test</html>").unwrap();
        let output = execute(args(&["validate", file.to_str().unwrap(), "--json"])).unwrap();
        assert_eq!(output, json!({"ok":true,"type":"html","properties":{}}));
        let request = parse(&args(&[
            "import",
            "风 景.html",
            "--name",
            "风 景",
            "--tag",
            "A",
            "--tag",
            "B",
        ]))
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
            assert!(parse(&args(&bad)).is_err());
        }
    }
}
