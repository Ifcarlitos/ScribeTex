use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{Manager, State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

const MAX_DOCUMENT: u64 = 40 * 1024 * 1024;

/// Paths always come from a native dialog and stay on this side: the interface can
/// ask to save "the current document" but can never name a location on disk.
#[derive(Default)]
pub struct DocumentState {
    current: Mutex<Option<PathBuf>>,
    opened: Mutex<Option<PathBuf>>,
    modified: AtomicBool,
}

#[derive(serde::Serialize)]
pub struct OpenedDocument {
    name: String,
    contents: String,
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Replace the file only after the new contents are complete, so an interrupted
/// save never leaves a truncated document.
fn write_safely(path: &Path, data: &[u8]) -> Result<(), String> {
    let fail = |error: std::io::Error| format!("No se pudo guardar el archivo: {error}");
    let target = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let folder = target
        .parent()
        .ok_or("La carpeta de destino no es válida.")?;
    let existing = fs::metadata(&target).ok();
    if existing
        .as_ref()
        .is_some_and(|metadata| metadata.permissions().readonly())
    {
        return Err(
            "El archivo es de solo lectura. Usa «Guardar como» para crear otra copia.".into(),
        );
    }
    let Ok(mut temporary) = tempfile::NamedTempFile::new_in(folder) else {
        // Some locations allow changing a file but not creating a neighbour.
        return fs::write(&target, data).map_err(fail);
    };
    temporary.write_all(data).map_err(fail)?;
    temporary.as_file().sync_all().map_err(fail)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let permissions = existing.map_or_else(
            || fs::Permissions::from_mode(0o644),
            |metadata| metadata.permissions(),
        );
        let _ = fs::set_permissions(temporary.path(), permissions);
    }
    temporary
        .persist(&target)
        .map(|_| ())
        .map_err(|error| fail(error.error))
}

fn with_extension(path: PathBuf, extension: &str) -> PathBuf {
    if path
        .extension()
        .is_some_and(|current| current.eq_ignore_ascii_case(extension))
    {
        return path;
    }
    let mut name = path.into_os_string();
    name.push(".");
    name.push(extension);
    PathBuf::from(name)
}

fn pick_save_path(
    window: &WebviewWindow,
    name: &str,
    label: &str,
    extension: &str,
) -> Result<Option<PathBuf>, String> {
    let name = file_name(Path::new(name));
    let Some(selected) = window
        .dialog()
        .file()
        .set_parent(window)
        .set_file_name(format!("{name}.{extension}"))
        .add_filter(label, &[extension])
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let selected = selected
        .into_path()
        .map_err(|_| "La ubicación elegida no es válida.".to_string())?;
    let path = with_extension(selected.clone(), extension);
    // The native dialog only confirmed overwriting the name exactly as it was typed.
    if path != selected && path.exists() {
        return Err(format!(
            "Ya existe «{}». Elige otro nombre.",
            file_name(&path)
        ));
    }
    Ok(Some(path))
}

/// Returns the saved file name, or nothing when the user cancels the dialog.
#[tauri::command]
pub async fn save_document(
    window: WebviewWindow,
    state: State<'_, DocumentState>,
    contents: String,
    name: String,
    save_as: bool,
) -> Result<Option<String>, String> {
    let current = lock(&state.current).clone();
    let path = match current {
        Some(path) if !save_as => path,
        _ => match pick_save_path(&window, &name, "Documento de ScribeTex", "scribetex")? {
            Some(path) => path,
            None => return Ok(None),
        },
    };
    write_safely(&path, contents.as_bytes())?;
    let name = file_name(&path);
    *lock(&state.current) = Some(path);
    Ok(Some(name))
}

#[tauri::command]
pub async fn open_document(
    window: WebviewWindow,
    state: State<'_, DocumentState>,
) -> Result<Option<OpenedDocument>, String> {
    let Some(selected) = window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("Documento de ScribeTex", &["scribetex", "json"])
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    let path = selected
        .into_path()
        .map_err(|_| "La ubicación elegida no es válida.".to_string())?;
    let size = fs::metadata(&path)
        .map_err(|error| format!("No se pudo abrir el archivo: {error}"))?
        .len();
    if size > MAX_DOCUMENT {
        return Err("El documento supera 40 MB.".into());
    }
    let contents = fs::read_to_string(&path)
        .map_err(|_| "El archivo no es un documento de ScribeTex válido.".to_string())?;
    let name = file_name(&path);
    *lock(&state.opened) = Some(path);
    Ok(Some(OpenedDocument { name, contents }))
}

/// Called once the editor has accepted the opened file. A file that failed to load
/// must never become the destination of the next save.
#[tauri::command]
pub fn accept_opened_document(state: State<'_, DocumentState>) {
    let opened = lock(&state.opened).take();
    if opened.is_some() {
        *lock(&state.current) = opened;
    }
}

#[tauri::command]
pub fn close_document(state: State<'_, DocumentState>) {
    *lock(&state.current) = None;
}

#[tauri::command]
pub async fn export_file(
    window: WebviewWindow,
    name: String,
    kind: String,
    data: String,
) -> Result<Option<String>, String> {
    let (label, extension) = match kind.as_str() {
        "pdf" => ("Documento PDF", "pdf"),
        "tex" => ("Documento LaTeX", "tex"),
        "zip" => ("Proyecto LaTeX comprimido", "zip"),
        "scribetex" => ("Documento de ScribeTex", "scribetex"),
        _ => return Err("Formato de exportación no reconocido.".into()),
    };
    let bytes = STANDARD
        .decode(data)
        .map_err(|_| "Los datos exportados no son válidos.".to_string())?;
    let Some(path) = pick_save_path(&window, &name, label, extension)? else {
        return Ok(None);
    };
    write_safely(&path, &bytes)?;
    Ok(Some(file_name(&path)))
}

#[tauri::command]
pub fn set_modified(state: State<'_, DocumentState>, modified: bool) {
    state.modified.store(modified, Ordering::Release);
}

pub fn confirm_close(window: &tauri::Window, api: &tauri::CloseRequestApi) {
    if !window
        .state::<DocumentState>()
        .modified
        .load(Ordering::Acquire)
    {
        return;
    }
    api.prevent_close();
    let target = window.clone();
    window
        .dialog()
        .message("El documento tiene cambios que no se han guardado en un archivo.")
        .title("ScribeTex")
        .kind(MessageDialogKind::Warning)
        .parent(window)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Cerrar sin guardar".into(),
            "Seguir editando".into(),
        ))
        .show(move |close| {
            if close {
                let _ = target.destroy();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_existing_documents_completely() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("documento.scribetex");
        write_safely(&path, b"primera version larga").unwrap();
        write_safely(&path, b"segunda").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"segunda");
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
    }

    #[test]
    fn adds_the_extension_only_when_missing() {
        assert_eq!(
            with_extension("a/informe v1.2".into(), "pdf"),
            PathBuf::from("a/informe v1.2.pdf")
        );
        assert_eq!(
            with_extension("a/informe.PDF".into(), "pdf"),
            PathBuf::from("a/informe.PDF")
        );
    }
}
