mod store;
use std::{
    borrow::Cow,
    sync::{Arc, Mutex, RwLock},
    time::Duration,
};
use store::{hash, read_limited, shell, Bundle, Embedded, Result, Store, MAX_MANIFEST};
use tauri::{
    utils::assets::{AssetKey, AssetsIter, CspHash},
    Assets, Manager, Wry,
};

/// Serve one immutable local snapshot on the original Tauri origin. Missing files
/// never fall through to an unrelated version. Retain Tauri's usual CSP handling.
#[derive(Clone)]
pub struct GameAssets {
    base: Arc<dyn Assets<Wry>>,
    live: Arc<RwLock<Option<Bundle>>>,
}
impl GameAssets {
    pub fn wrap(mut context: tauri::Context<Wry>) -> (Self, tauri::Context<Wry>) {
        let assets = Self {
            base: Arc::from(context.assets),
            live: Arc::default(),
        };
        context.assets = Box::new(assets.clone());
        (assets, context)
    }
    fn current(&self) -> semver::Version {
        self.live
            .read()
            .unwrap()
            .as_ref()
            .map_or_else(shell, |b| b.version.clone())
    }
}
impl Embedded for GameAssets {
    fn matches(&self, path: &str, expected: &str) -> bool {
        self.base
            .get(&AssetKey::from(path))
            .is_some_and(|b| hash(&b) == expected)
    }
}
impl Assets<Wry> for GameAssets {
    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        let live = self.live.read().ok()?;
        if let Some(bundle) = live.as_ref() {
            if let Some(bytes) = bundle.assets.get(key.as_ref())? {
                return Some(Cow::Owned(bytes.clone()));
            }
        }
        self.base.get(key)
    }
    fn iter(&self) -> Box<AssetsIter<'_>> {
        self.base.iter()
    }
    fn csp_hashes(&self, key: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        self.base.csp_hashes(key)
    }
}

enum Source {
    Web(String),
    Local(std::path::PathBuf),
}

struct Feed {
    source: Source,
    channel: String,
    cache: Store,
}
impl Feed {
    fn open(app: &tauri::App) -> Result<Option<Self>> {
        let (Some(base), Some(key)) = (
            option_env!("XX_UPDATE_URL"),
            option_env!("XX_UPDATE_PUBLIC_KEY"),
        ) else {
            return Ok(None);
        };
        if tauri::is_dev() {
            return Ok(None);
        }
        let channel = option_env!("XX_UPDATE_CHANNEL").unwrap_or("dev");
        let source = if cfg!(target_os = "macos") && base == "local-dev" && channel == "dev" {
            Source::Local(
                app.path()
                    .app_data_dir()
                    .map_err(|_| "无法定位应用目录")?
                    .join("local-feed"),
            )
        } else {
            let url = tauri::Url::parse(base).map_err(|_| "更新地址无效")?;
            if !matches!(channel, "dev" | "stable")
                || !url.username().is_empty()
                || url.password().is_some()
                || url.query().is_some()
                || url.fragment().is_some()
                || !(url.scheme() == "https"
                    || (cfg!(debug_assertions)
                        && channel == "dev"
                        && url.scheme() == "http"
                        && url.host_str() == Some("127.0.0.1")))
            {
                return Err("更新源配置无效".into());
            }
            Source::Web(base.trim_end_matches('/').into())
        };
        let key: [u8; 32] = hex::decode(key)
            .ok()
            .and_then(|v| v.try_into().ok())
            .ok_or("更新公钥无效")?;
        let path = app
            .path()
            .app_data_dir()
            .map_err(|_| "无法定位应用目录")?
            .join("updates-v1")
            .join(channel)
            .join(hash(&key));
        let cache = Store::open(path, key, channel.into())?;
        Ok(Some(Self {
            source,
            channel: channel.into(),
            cache,
        }))
    }

    fn check(&mut self, assets: &GameAssets, manual: bool, ticket: Option<&str>) -> Result<usize> {
        let base = match &self.source {
            Source::Local(dir) => {
                let file = match std::fs::File::open(dir.join("dev.json")) {
                    Ok(file) => file,
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(0),
                    Err(_) => return Err("无法读取本机更新清单".into()),
                };
                let raw = read_limited(file, MAX_MANIFEST)?;
                // Store validates the signature and digest format before requesting any object.
                return self.cache.stage(&raw, assets, manual, |digest, size| {
                    let object = std::fs::File::open(dir.join("objects").join(digest))
                        .map_err(|_| "本机更新资源缺失")?;
                    read_limited(object, size)
                });
            }
            Source::Web(base) => base,
        };
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(45)))
            .max_redirects(0)
            .build()
            .into();
        let get = |name: &str, size| {
            let mut request = agent.get(format!("{base}/{name}"));
            if let Some(value) = ticket.filter(|_| name.ends_with(".json")) {
                if value.len() > 160
                    || !value
                        .bytes()
                        .all(|b| b.is_ascii_hexdigit() || b == b'-' || b == b'.')
                {
                    return Err("无效的更新凭证".into());
                }
                request = request.header("X-Rollout-Ticket", value);
            }
            let mut response = request
                .call()
                .map_err(|_| "暂时无法连接更新服务，请稍后重试")?;
            if response.status() == 204 && name.ends_with(".json") {
                return Ok(Vec::new());
            }
            if response.status() != 200 {
                return Err("更新服务返回异常".into());
            }
            read_limited(response.body_mut().as_reader(), size)
        };
        let raw = get(&format!("{}.json", self.channel), MAX_MANIFEST)?;
        if raw.is_empty() {
            return Ok(0);
        }
        self.cache.stage(&raw, assets, manual, |digest, size| {
            get(&format!("objects/{digest}"), size)
        })
    }
}
pub struct Updates {
    assets: GameAssets,
    feed: Mutex<Result<Option<Feed>>>,
}

pub fn setup(
    app: &mut tauri::App,
    assets: GameAssets,
) -> std::result::Result<(), Box<dyn std::error::Error>> {
    let feed = Feed::open(app).and_then(|mut feed| {
        if let Some(f) = &mut feed {
            *assets.live.write().unwrap() = f.cache.boot(&assets)?;
        }
        Ok(feed)
    });
    let trial = feed.as_ref().ok().and_then(|f| f.as_ref()?.cache.trial());
    app.manage(Updates {
        assets: assets.clone(),
        feed: Mutex::new(feed),
    });
    let window =
        tauri::WebviewWindowBuilder::from_config(app.handle(), &app.config().app.windows[0])?
            .on_navigation(|url| {
                tauri::is_dev()
                    || (url.scheme() == "tauri" && url.host_str() == Some("localhost"))
                    || (cfg!(windows) && url.host_str() == Some("tauri.localhost"))
            })
            .on_web_resource_request(move |request, response| {
                response
                    .headers_mut()
                    .insert("Cache-Control", "no-store".parse().unwrap());
                // Tauri normally responds to missing assets with the SPA HTML.
                let path = request.uri().path();
                if path.starts_with("/assets/")
                    && assets
                        .live
                        .read()
                        .unwrap()
                        .as_ref()
                        .is_some_and(|b| !b.assets.contains_key(path))
                {
                    *response.status_mut() = tauri::http::StatusCode::NOT_FOUND;
                    *response.body_mut() = Cow::Borrowed(b"");
                }
            })
            .build()?;
    if let Some(v) = trial {
        watchdog(window, v);
    }
    Ok(())
}

// New React entry must mount successfully. The old process may also be killed
// before this timer fires, in which case boot() discards the unconfirmed trial.
fn watchdog(window: tauri::WebviewWindow, version: semver::Version) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(30));
        let updates = window.state::<Updates>();
        let mut feed = updates.feed.lock().unwrap();
        if let Ok(Some(f)) = feed.as_mut() {
            if f.cache.trial() == Some(version) {
                *updates.assets.live.write().unwrap() =
                    f.cache.boot(&updates.assets).unwrap_or(None);
                drop(feed);
                let _ = window.reload();
            }
        }
    });
}

#[derive(serde::Serialize)]
pub struct Status {
    shell: semver::Version,
    current: semver::Version,
    ready: Option<semver::Version>,
    enabled: bool,
    downloaded: usize,
}

#[tauri::command]
pub async fn hot_update_boot(app: tauri::AppHandle) -> Result<Status> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Updates>();
        let mut guard = state.feed.lock().unwrap();
        let current = state.assets.current();
        let feed = guard.as_mut().map_err(|s| s.clone())?;
        if let Some(f) = feed {
            f.cache.confirm(&current)?;
        }
        Ok(Status {
            shell: shell(),
            current,
            enabled: feed.is_some(),
            ready: feed.as_ref().and_then(|f| f.cache.staged()),
            downloaded: 0,
        })
    })
    .await
    .map_err(|_| "更新器启动失败")?
}

#[tauri::command]
pub async fn hot_update_check(
    app: tauri::AppHandle,
    manual: bool,
    ticket: Option<String>,
) -> Result<Status> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Updates>();
        let mut guard = state.feed.try_lock().map_err(|_| "更新正在进行")?;
        let feed = guard
            .as_mut()
            .map_err(|s| s.clone())?
            .as_mut()
            .ok_or("当前未启用更新")?;
        if feed.cache.trial().is_some() {
            return Err("正在验证新版本".into());
        }
        let downloaded = feed.check(&state.assets, manual, ticket.as_deref())?;
        Ok(Status {
            shell: shell(),
            current: state.assets.current(),
            ready: feed.cache.staged(),
            enabled: true,
            downloaded,
        })
    })
    .await
    .map_err(|_| "检查更新失败")?
}

#[tauri::command]
pub async fn hot_update_apply(window: tauri::WebviewWindow) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = window.state::<Updates>();
        let mut guard = state.feed.try_lock().map_err(|_| "更新正在进行")?;
        let feed = guard
            .as_mut()
            .map_err(|s| s.clone())?
            .as_mut()
            .ok_or("当前未启用更新")?;
        let next = feed.cache.activate(&state.assets)?;
        let version = next.version.clone();
        *state.assets.live.write().unwrap() = Some(next);
        drop(guard);
        watchdog(window.clone(), version);
        window.reload().map_err(|_| "请重新打开游戏".into())
    })
    .await
    .map_err(|_| "应用更新失败")?
}
