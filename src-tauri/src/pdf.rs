use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    fs,
    io::{self, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{
    ipc::{Channel, Response},
    Manager,
};

static COMPILING: AtomicBool = AtomicBool::new(false);
static CANCELLED: AtomicBool = AtomicBool::new(false);
/// Page numbers and references of the last successful conversion. Starting from them
/// usually saves a whole TeX pass, and nothing about the document is left on disk.
static AUXILIARY: Mutex<Auxiliary> = Mutex::new(Auxiliary::new());
const AUXILIARY_EXTENSIONS: [&str; 5] = ["aux", "toc", "lof", "lot", "out"];
const CANCELLED_MESSAGE: &str = "Conversión cancelada.";
const MAX_INPUT: usize = 2 * 1024 * 1024;
const MAX_OUTPUT: u64 = 24 * 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(300);

type Auxiliary = Vec<(&'static str, Vec<u8>)>;

struct CompileGuard;
impl Drop for CompileGuard {
    fn drop(&mut self) {
        COMPILING.store(false, Ordering::Release);
    }
}

#[derive(serde::Deserialize)]
pub struct EncodedAsset {
    name: String,
    data: String,
}

struct Asset {
    name: String,
    data: Vec<u8>,
}

/// Stops the running conversion; the engine is killed at the next status check.
#[tauri::command]
pub fn cancel_pdf() {
    CANCELLED.store(true, Ordering::Release);
}

/// The frontend supplies generated LaTeX, never a shell command or arbitrary paths.
#[tauri::command]
pub async fn compile_pdf(
    app: tauri::AppHandle,
    latex: String,
    assets: Vec<EncodedAsset>,
    progress: Channel<String>,
) -> Result<Response, String> {
    if latex.len() > MAX_INPUT {
        return Err("El documento es demasiado grande para esta versión (máximo 2 MB).".into());
    }
    let assets = assets
        .into_iter()
        .map(|asset| {
            STANDARD
                .decode(asset.data)
                .map(|data| Asset {
                    name: asset.name,
                    data,
                })
                .map_err(|_| "Una imagen del documento está dañada.".to_string())
        })
        .collect::<Result<Vec<_>, _>>()?;
    if assets.len() > 64
        || assets.iter().map(|asset| asset.data.len()).sum::<usize>() > 20 * 1024 * 1024
    {
        return Err("Las imágenes superan el límite: 64 imágenes y 20 MB en total.".into());
    }
    for asset in &assets {
        let valid_name = asset
            .name
            .strip_prefix("image-")
            .and_then(|rest| rest.rsplit_once('.'))
            .map(|(number, extension)| {
                !number.is_empty()
                    && number.bytes().all(|byte| byte.is_ascii_digit())
                    && matches!(extension, "png" | "jpg")
            })
            .unwrap_or(false);
        let valid_image = (asset.name.ends_with(".png")
            && asset.data.starts_with(b"\x89PNG\r\n\x1a\n"))
            || (asset.name.ends_with(".jpg") && asset.data.starts_with(&[0xff, 0xd8, 0xff]));
        if !valid_name || !valid_image || asset.data.len() > 5 * 1024 * 1024 {
            return Err("Una imagen no es válida. Se admiten PNG y JPEG de hasta 5 MB.".into());
        }
    }
    if COMPILING
        .compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
        .is_err()
    {
        return Err("Ya hay un documento convirtiéndose en PDF.".into());
    }
    CANCELLED.store(false, Ordering::Release);
    let bundled_engine = app
        .path()
        .resource_dir()
        .ok()
        .map(|directory| {
            directory.join("engines").join(if cfg!(windows) {
                "tectonic.exe"
            } else {
                "tectonic"
            })
        })
        .filter(|path| path.is_file());
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = CompileGuard;
        let progress = |message| {
            let _ = progress.send(message);
        };
        let previous = std::mem::take(&mut *lock_auxiliary());
        let reused = !previous.is_empty();
        let mut result = compile(
            &latex,
            &assets,
            bundled_engine.clone(),
            previous,
            &CANCELLED,
            &progress,
        );
        // Files from an earlier version of the document must never be the cause of a failure.
        if reused && result.is_err() && !CANCELLED.load(Ordering::Acquire) {
            result = compile(
                &latex,
                &assets,
                bundled_engine,
                Vec::new(),
                &CANCELLED,
                &progress,
            );
        }
        let (pdf, auxiliary) = result?;
        *lock_auxiliary() = auxiliary;
        Ok(Response::new(pdf))
    })
    .await
    .map_err(|_| "No se pudo completar la conversión a PDF.".to_string())?
}

fn lock_auxiliary() -> std::sync::MutexGuard<'static, Auxiliary> {
    AUXILIARY
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn read_auxiliary(directory: &Path) -> Auxiliary {
    AUXILIARY_EXTENSIONS
        .into_iter()
        .filter_map(|extension| {
            fs::read(directory.join("document").with_extension(extension))
                .ok()
                .map(|contents| (extension, contents))
        })
        .collect()
}

fn compile(
    latex: &str,
    assets: &[Asset],
    bundled_engine: Option<PathBuf>,
    previous: Auxiliary,
    cancelled: &AtomicBool,
    progress: &dyn Fn(String),
) -> Result<(Vec<u8>, Auxiliary), String> {
    let directory = tempfile::Builder::new()
        .prefix("scribetex-")
        .tempdir()
        .map_err(|_| "No se pudo crear la carpeta temporal del documento.".to_string())?;
    let root = directory.path();
    fs::write(root.join("document.tex"), latex)
        .map_err(|_| "No se pudo preparar el documento para convertirlo.".to_string())?;
    for asset in assets {
        fs::write(root.join(&asset.name), &asset.data)
            .map_err(|_| "No se pudo preparar una imagen del documento.".to_string())?;
    }
    for (extension, contents) in previous {
        // Without this file the engine only needs an extra pass.
        let _ = fs::write(root.join("document").with_extension(extension), contents);
    }

    // Prefer the compact standalone engine; fall back only when it is absent.
    let mut tectonic = Command::new(bundled_engine.unwrap_or_else(|| PathBuf::from("tectonic")));
    tectonic
        .args([
            "--untrusted",
            "--keep-logs",
            "--keep-intermediates",
            "document.tex",
        ])
        .env("TECTONIC_UNTRUSTED_MODE", "1");
    match run_engine(tectonic, root, cancelled, progress) {
        Ok(()) => {}
        Err(EngineError::Missing) => {
            // Tectonic repeats passes by itself. Tables, bookmarks and the table of
            // contents need up to four when calling pdflatex directly.
            for _ in 0..4 {
                let before = read_auxiliary(root);
                let mut pdflatex = Command::new("pdflatex");
                pdflatex
                    .args([
                        "-no-shell-escape",
                        "-interaction=nonstopmode",
                        "-halt-on-error",
                        "-file-line-error",
                        "document.tex",
                    ])
                    .env("openin_any", "p")
                    .env("openout_any", "p");
                match run_engine(pdflatex, root, cancelled, progress) {
                    Ok(()) => {}
                    Err(EngineError::Missing) => return Err("No se encontró el motor PDF. Instala Tectonic y añádelo al PATH, o utiliza una instalación existente de MiKTeX/TeX Live con pdflatex.".into()),
                    Err(EngineError::Failed(message)) => return Err(message),
                }
                if !before.is_empty() && before == read_auxiliary(root) {
                    break;
                }
            }
        }
        Err(EngineError::Failed(message)) => return Err(message),
    }

    let path = root.join("document.pdf");
    let bytes = fs::metadata(&path)
        .map_err(|_| "El motor terminó sin generar un PDF.".to_string())?
        .len();
    if bytes > MAX_OUTPUT {
        return Err("El PDF supera el tamaño máximo de esta versión (24 MB).".into());
    }
    let pdf = fs::read(path).map_err(|_| "No se pudo leer el PDF generado.".to_string())?;
    if !pdf.starts_with(b"%PDF-") {
        return Err("El motor no produjo un archivo PDF válido.".into());
    }
    Ok((pdf, read_auxiliary(root)))
}

enum EngineError {
    Missing,
    Failed(String),
}

fn run_engine(
    mut command: Command,
    directory: &Path,
    cancelled: &AtomicBool,
    progress: &dyn Fn(String),
) -> Result<(), EngineError> {
    let output = fs::File::create(directory.join("engine-output.log")).map_err(|_| {
        EngineError::Failed("No se pudo preparar el registro del motor PDF.".into())
    })?;
    let error_output = output.try_clone().map_err(|_| {
        EngineError::Failed("No se pudo preparar el registro del motor PDF.".into())
    })?;
    command
        .current_dir(directory)
        .stdin(Stdio::null())
        .stdout(Stdio::from(output))
        .stderr(Stdio::from(error_output));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    let mut child = command.spawn().map_err(|error| {
        if error.kind() == io::ErrorKind::NotFound {
            EngineError::Missing
        } else {
            EngineError::Failed("No se pudo iniciar el motor PDF instalado.".into())
        }
    })?;
    let started = Instant::now();
    let mut last_report = Instant::now();
    let mut last_message = String::new();
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => return Ok(()),
            Ok(Some(_)) => {
                let diagnostic = read_diagnostic(directory);
                let summary = if is_network_error(&diagnostic) {
                    "No se pudieron descargar los paquetes LaTeX. Comprueba la conexión a Internet y vuelve a intentarlo."
                } else {
                    "No se pudo convertir el documento."
                };
                return Err(EngineError::Failed(format!("{summary}\n{diagnostic}")));
            }
            Ok(None) => {}
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(EngineError::Failed(
                    "Se perdió la conexión con el motor PDF.".into(),
                ));
            }
        }
        if cancelled.load(Ordering::Acquire) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(EngineError::Failed(CANCELLED_MESSAGE.into()));
        }
        if last_report.elapsed() > Duration::from_millis(500) {
            last_report = Instant::now();
            if let Some(message) =
                describe_progress(&read_tail(&directory.join("engine-output.log")))
            {
                if message != last_message {
                    progress(message.clone());
                    last_message = message;
                }
            }
        }
        let too_large = ["document.log", "document.pdf", "engine-output.log"]
            .iter()
            .any(|name| {
                fs::metadata(directory.join(name))
                    .map(|metadata| metadata.len() > MAX_OUTPUT)
                    .unwrap_or(false)
            });
        if started.elapsed() > TIMEOUT || too_large {
            let _ = child.kill();
            let _ = child.wait();
            return Err(EngineError::Failed(if too_large {
                "El motor PDF superó el límite de tamaño permitido.".into()
            } else {
                format!("La conversión superó los cinco minutos. En el primer uso Tectonic puede necesitar conexión para descargar fuentes y paquetes; vuelve a intentarlo.\n{}", read_diagnostic(directory))
            }));
        }
        thread::sleep(Duration::from_millis(50));
    }
}

fn is_network_error(diagnostic: &str) -> bool {
    [
        "error sending request",
        "couldn't get it from the internet",
        "failed to fetch",
        "dns error",
    ]
    .iter()
    .any(|pattern| diagnostic.contains(pattern))
}

/// Translates the engine's latest line into something meaningful while waiting.
fn describe_progress(log: &str) -> Option<String> {
    let line = log
        .lines()
        .rev()
        .map(str::trim)
        .find(|line| line.starts_with("note:"))?;
    let note = line.trim_start_matches("note:").trim();
    let lower = note.to_lowercase();
    if let Some(name) = lower.strip_prefix("downloading ") {
        let name: String = name.chars().take(60).collect();
        return Some(format!("Descargando recursos LaTeX: {name}"));
    }
    if lower.contains("running xdvipdfmx") {
        return Some("Creando el archivo PDF…".into());
    }
    if lower.contains("running tex") || lower.contains("rerunning tex") {
        return Some("Componiendo las páginas…".into());
    }
    None
}

fn read_diagnostic(directory: &Path) -> String {
    let text = ["engine-output.log", "document.log"]
        .iter()
        .map(|name| read_tail(&directory.join(name)))
        .filter(|tail| !tail.trim().is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    if text.is_empty() {
        return "Comprueba que el motor está actualizado y que dispone de los paquetes del documento.".into();
    }
    // Keep errors bounded and avoid exposing the user's temporary directory.
    text.replace(&directory.to_string_lossy().to_string(), "[documento]")
        .chars()
        .take(6000)
        .collect()
}

fn read_tail(path: &Path) -> String {
    let Ok(mut file) = fs::File::open(path) else {
        return String::new();
    };
    let length = file.metadata().map(|metadata| metadata.len()).unwrap_or(0);
    let _ = file.seek(SeekFrom::Start(length.saturating_sub(4096)));
    let mut bytes = Vec::new();
    let _ = file.take(4096).read_to_end(&mut bytes);
    String::from_utf8_lossy(&bytes).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_and_network_errors_are_understandable() {
        assert_eq!(
            describe_progress("note: Running TeX ...\nnote: downloading ulem.sty\n").as_deref(),
            Some("Descargando recursos LaTeX: ulem.sty")
        );
        assert_eq!(describe_progress("warning: something"), None);
        assert!(is_network_error(
            "Error: error sending request for url (https://x)"
        ));
        assert!(!is_network_error(
            "error: document.tex:4: Undefined control sequence"
        ));
    }

    #[cfg(unix)]
    #[test]
    fn cancelling_stops_the_engine() {
        let directory = tempfile::tempdir().unwrap();
        let mut command = Command::new("sleep");
        command.arg("30");
        let started = Instant::now();
        let result = run_engine(command, directory.path(), &AtomicBool::new(true), &|_| {});
        assert!(
            matches!(result, Err(EngineError::Failed(message)) if message == CANCELLED_MESSAGE)
        );
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    /// Run `npm run smoke:pdf` first to generate the actual serializer fixture and
    /// provision the platform's Tectonic engine. This deliberately uses the same
    /// compile path as the desktop command rather than mocking the subprocess.
    #[test]
    #[ignore = "requires the bundled engine and generated serializer smoke fixture"]
    fn compile_serializer_document_with_bundled_engine() {
        let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let fixture = manifest.join("target/pdf-smoke");
        let source = fs::read_to_string(fixture.join("sample.tex"))
            .expect("Run npm run smoke:pdf before the ignored Rust integration test");
        let mut assets = Vec::new();
        for entry in fs::read_dir(&fixture).expect("serializer smoke directory exists") {
            let path = entry.expect("smoke entry is readable").path();
            let name = path.file_name().unwrap().to_string_lossy().into_owned();
            if name.starts_with("image-") && (name.ends_with(".png") || name.ends_with(".jpg")) {
                assets.push(Asset {
                    name,
                    data: fs::read(path).expect("smoke image is readable"),
                });
            }
        }
        assert!(!assets.is_empty(), "serializer smoke must include an image");
        let engine = manifest.join("engines").join(if cfg!(windows) {
            "tectonic.exe"
        } else {
            "tectonic"
        });
        assert!(engine.is_file(), "bundled engine must exist");
        let run = |previous: Auxiliary| {
            let started = Instant::now();
            let result = compile(
                &source,
                &assets,
                Some(engine.clone()),
                previous,
                &AtomicBool::new(false),
                &|_| {},
            );
            println!("Converted in {:?}", started.elapsed());
            result
        };
        let (pdf, auxiliary) =
            run(Vec::new()).expect("actual desktop backend should compile the serializer document");
        assert!(auxiliary.iter().any(|(extension, _)| *extension == "aux"));
        let (again, unchanged) = run(auxiliary.clone()).expect("auxiliary files can be reused");
        assert!(again.starts_with(b"%PDF-"));
        assert!(unchanged == auxiliary, "a second conversion must be stable");
        assert!(pdf.starts_with(b"%PDF-"));
        assert!(
            pdf.len() > 1024,
            "a real document PDF should contain content"
        );
        fs::write(fixture.join("backend.pdf"), pdf).expect("write native backend PDF proof");
    }
}
