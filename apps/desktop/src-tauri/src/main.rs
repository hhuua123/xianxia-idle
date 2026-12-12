mod update;

use std::fs;

use tauri::Manager;

/// 钥匙串里的服务名；账号键由前端拼成「服务器地址|账号名」。
const KEYCHAIN_SERVICE: &str = "com.hhuua.xianxia-idle.accounts";
const DEVICE_FILE: &str = "device_id";

/// 本机设备号：首次调用时生成随机 UUID v4，写入应用数据目录，之后一直沿用。
/// 只用随机数，不读取任何硬件信息。
#[tauri::command]
fn device_id(app: tauri::AppHandle) -> Result<String, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let file = dir.join(DEVICE_FILE);
    if let Ok(saved) = fs::read_to_string(&file) {
        let saved = saved.trim();
        if uuid::Uuid::parse_str(saved).is_ok() {
            return Ok(saved.to_string());
        }
    }
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let id = uuid::Uuid::new_v4().to_string();
    fs::write(&file, &id).map_err(|e| e.to_string())?;
    Ok(id)
}

fn entry(account: &str) -> Result<keyring::Entry, String> {
    if account.is_empty() || account.len() > 512 {
        return Err("账号键无效".into());
    }
    keyring::Entry::new(KEYCHAIN_SERVICE, account).map_err(|e| e.to_string())
}

#[tauri::command]
fn credential_get(account: String) -> Result<Option<String>, String> {
    match entry(&account)?.get_password() {
        Ok(password) => Ok(Some(password)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn credential_set(account: String, password: String) -> Result<(), String> {
    if password.is_empty() || password.len() > 256 {
        return Err("密码无效".into());
    }
    entry(&account)?
        .set_password(&password)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn credential_delete(account: String) -> Result<(), String> {
    match entry(&account)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

fn main() {
    let (assets, context) = update::GameAssets::wrap(tauri::generate_context!());
    tauri::Builder::default()
        .setup(move |app| update::setup(app, assets))
        .invoke_handler(tauri::generate_handler![
            update::hot_update_boot,
            update::hot_update_check,
            update::hot_update_apply,
            device_id,
            credential_get,
            credential_set,
            credential_delete
        ])
        .run(context)
        .expect("无法启动凡人修行路");
}
