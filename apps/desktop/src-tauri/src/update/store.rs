//! Only signed snapshots become candidates. The webview never gets a filesystem API.
use ring::{digest, signature};
use semver::Version;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

pub type Result<T> = std::result::Result<T, String>;
pub const MAX_MANIFEST: usize = 2 << 20;
const MAX_FILE: usize = 32 << 20;
const MAX_BUNDLE: usize = 512 << 20;

pub fn shell() -> Version {
    Version::parse(env!("CARGO_PKG_VERSION")).unwrap()
}
pub fn hash(bytes: &[u8]) -> String {
    hex::encode(digest::digest(&digest::SHA256, bytes))
}
pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
pub fn read_limited(reader: impl Read, limit: usize) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    reader
        .take((limit + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(disk)?;
    if bytes.len() > limit {
        return Err("更新文件超过声明上限".into());
    }
    Ok(bytes)
}
fn disk(e: io::Error) -> String {
    format!("无法读写更新缓存（{}）", e.kind())
}
fn atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    let tmp = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    let write = || -> io::Result<()> {
        let mut file = File::create_new(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        fs::rename(&tmp, path)?;
        Ok(())
    };
    let result = write().map_err(disk);
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    payload: String,
    signature: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Manifest {
    format: u8,
    channel: String,
    version: Version,
    min_shell: Version,
    rules: Version,
    expires: u64,
    files: Vec<Entry>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    path: String,
    hash: String,
    size: usize,
}
fn safe_path(path: &str) -> bool {
    if path == "index.html" {
        return true;
    }
    path.starts_with("assets/")
        && path.len() <= 240
        && path.split('/').all(|s| {
            !s.is_empty()
                && !s.starts_with('.')
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_-.".contains(&b))
        })
        && matches!(
            path.rsplit('.').next(),
            Some("js" | "css" | "png" | "webp" | "svg" | "jpg" | "jpeg" | "woff2" | "json")
        )
}
fn is_hash(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// A missing value means the exact bytes are already embedded in the signed app.
pub struct Bundle {
    pub version: Version,
    pub assets: HashMap<String, Option<Vec<u8>>>,
}

#[derive(Clone, Default, Serialize, Deserialize)]
struct State {
    current: Option<Version>,
    previous: Option<Version>,
    staged: Option<Version>,
    trial: Option<Version>,
    /// Monotonic even if a trial crashes. Rollbacks are published under a new number.
    highest: Option<Version>,
    // Differentiate an unbootable release from a damaged cache that can be repaired.
    failed: Option<Version>,
    highest_hash: Option<String>,
}
pub struct Store {
    root: PathBuf,
    key: [u8; 32],
    channel: String,
    state: State,
    _lock: File,
}
pub trait Embedded {
    fn matches(&self, path: &str, expected: &str) -> bool;
}

impl Store {
    pub fn open(root: PathBuf, key: [u8; 32], channel: String) -> Result<Self> {
        fs::create_dir_all(&root).map_err(disk)?;
        let lock = File::options()
            .create(true)
            .truncate(false)
            .write(true)
            .open(root.join("update.lock"))
            .map_err(disk)?;
        lock.try_lock().map_err(|_| "其他客户端正在使用更新目录")?;
        let state = match File::open(root.join("state.json")) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => State::default(),
            Err(e) => return Err(disk(e)),
            Ok(file) => {
                serde_json::from_slice(&read_limited(file, 4096)?).map_err(|_| "更新记录损坏")?
            }
        };
        Ok(Self {
            root,
            key,
            channel,
            state,
            _lock: lock,
        })
    }

    fn save(&mut self, state: State) -> Result<()> {
        atomic(
            &self.root.join("state.json"),
            &serde_json::to_vec(&state).map_err(|_| "更新记录无效")?,
        )?;
        self.state = state;
        Ok(())
    }
    fn verify(&self, bytes: &[u8]) -> Result<Manifest> {
        let envelope: Envelope = serde_json::from_slice(bytes).map_err(|_| "更新清单无效")?;
        let sig = hex::decode(envelope.signature).map_err(|_| "更新签名格式无效")?;
        signature::UnparsedPublicKey::new(&signature::ED25519, self.key)
            .verify(envelope.payload.as_bytes(), &sig)
            .map_err(|_| "更新签名不匹配")?;
        let m: Manifest =
            serde_json::from_str(&envelope.payload).map_err(|_| "无法读取更新版本")?;
        if m.format != 1
            || m.channel != self.channel
            || [&m.version, &m.rules, &m.min_shell].iter().any(|v| {
                !v.pre.is_empty() || !v.build.is_empty() || (self.channel == "dev" && v.major != 0)
            })
        {
            return Err("更新通道或格式不兼容".into());
        }
        if m.files.len() > 10000 {
            return Err("更新文件过多".into());
        }
        let mut seen = HashSet::new();
        let mut total = 0;
        for f in &m.files {
            if !safe_path(&f.path)
                || !is_hash(&f.hash)
                || !(1..=MAX_FILE).contains(&f.size)
                || !seen.insert(f.path.as_str())
            {
                return Err("更新文件条目无效".into());
            }
            total += f.size;
            if total > MAX_BUNDLE {
                return Err("更新体积超过上限".into());
            }
        }
        if !seen.contains("index.html") || !seen.iter().any(|s| s.ends_with(".js")) {
            return Err("更新缺少游戏入口".into());
        }
        Ok(m)
    }
    fn manifest(&self, v: &Version) -> Result<Manifest> {
        let file = File::open(self.root.join(format!("v{v}.json"))).map_err(disk)?;
        let m = self.verify(&read_limited(file, MAX_MANIFEST)?)?;
        if &m.version != v || m.min_shell > shell() || m.version <= shell() {
            return Err("缓存版本不兼容".into());
        }
        Ok(m)
    }

    fn cached(&self, f: &Entry) -> Option<Vec<u8>> {
        let bytes = read_limited(File::open(self.root.join(&f.hash)).ok()?, f.size).ok()?;
        (bytes.len() == f.size && hash(&bytes) == f.hash).then_some(bytes)
    }
    pub fn staged(&self) -> Option<Version> {
        self.state.staged.clone()
    }
    pub fn trial(&self) -> Option<Version> {
        self.state.trial.clone()
    }

    pub fn stage(
        &mut self,
        raw: &[u8],
        embedded: &impl Embedded,
        retry_failed: bool,
        mut fetch: impl FnMut(&str, usize) -> Result<Vec<u8>>,
    ) -> Result<usize> {
        let m = self.verify(raw)?;
        if m.expires <= now() {
            return Err("发布清单已过期，请联系维护者".into());
        }
        if m.min_shell > shell() {
            return Err(format!("需要安装 v{} 或更高版本的客户端", m.min_shell));
        }
        if m.version <= shell() {
            return Ok(0);
        }
        if let Some(highest) = self.state.highest.as_ref() {
            if &m.version < highest {
                return Err("更新源版本落后，已保留当前游戏".into());
            }
            if &m.version == highest {
                if self.state.highest_hash.as_ref() != Some(&hash(raw)) {
                    return Err("同一版本的签名清单已变化".into());
                }
                if !retry_failed && self.state.failed.as_ref() == Some(highest) {
                    return Err("新版未完成启动，已回退。可点检查更新重试".into());
                }
                if self.state.current.as_ref() == Some(highest)
                    || self.state.staged.as_ref() == Some(highest)
                {
                    return Ok(0);
                }
                // Repair disk corruption or allow a manual retry of the identical signed release.
            }
        }
        let mut downloaded = 0;
        for f in &m.files {
            if self.cached(f).is_some() || embedded.matches(&f.path, &f.hash) {
                continue;
            }
            let bytes = fetch(&f.hash, f.size)?;
            if bytes.len() != f.size || hash(&bytes) != f.hash {
                return Err("下载校验失败，已保留当前版本".into());
            }
            atomic(&self.root.join(&f.hash), &bytes)?;
            downloaded += f.size;
        }
        atomic(&self.root.join(format!("v{}.json", m.version)), raw)?;
        self.save(State {
            highest: Some(m.version.clone()),
            highest_hash: Some(hash(raw)),
            failed: None,
            staged: Some(m.version),
            ..self.state.clone()
        })?;
        Ok(downloaded)
    }

    fn load(&self, version: &Version, embedded: &impl Embedded) -> Result<Bundle> {
        let m = self.manifest(version)?;
        let mut assets = HashMap::new();
        for f in &m.files {
            let data = match self.cached(f) {
                Some(bytes) => Some(bytes),
                None if embedded.matches(&f.path, &f.hash) => None,
                None => return Err("更新缓存校验失败".into()),
            };
            assets.insert(format!("/{}", f.path), data);
        }
        Ok(Bundle {
            version: m.version,
            assets,
        })
    }
    pub fn activate(&mut self, embedded: &impl Embedded) -> Result<Bundle> {
        let version = self.staged().ok_or("暂无可应用的更新")?;
        let bundle = match self.load(&version, embedded) {
            Ok(bundle) => bundle,
            Err(error) => {
                self.save(State {
                    staged: None,
                    ..self.state.clone()
                })?;
                return Err(error);
            }
        };
        self.save(State {
            trial: Some(version),
            staged: None,
            ..self.state.clone()
        })?;
        Ok(bundle)
    }
    /// An unconfirmed new build never displaces the last bootable one.
    pub fn boot(&mut self, embedded: &impl Embedded) -> Result<Option<Bundle>> {
        if self.state.trial.is_some() {
            self.save(State {
                failed: self.state.trial.clone(),
                trial: None,
                ..self.state.clone()
            })?;
        }
        if self.state.staged.is_some() {
            if let Ok(bundle) = self.activate(embedded) {
                return Ok(Some(bundle));
            }
        }
        if let Some(v) = self.state.current.as_ref() {
            if let Ok(bundle) = self.load(v, embedded) {
                return Ok(Some(bundle));
            }
            let prior = self
                .state
                .previous
                .as_ref()
                .and_then(|v| self.load(v, embedded).ok());
            self.save(State {
                current: prior.as_ref().map(|b| b.version.clone()),
                previous: None,
                ..self.state.clone()
            })?;
            return Ok(prior);
        }
        Ok(None)
    }
    pub fn confirm(&mut self, version: &Version) -> Result<()> {
        if self.state.trial.as_ref() == Some(version) {
            self.save(State {
                current: Some(version.clone()),
                previous: self.state.current.clone(),
                trial: None,
                ..self.state.clone()
            })?;
            self.collect();
        }
        Ok(())
    }
    fn collect(&self) {
        let mut keep = HashSet::new();
        for v in [
            &self.state.current,
            &self.state.previous,
            &self.state.staged,
        ]
        .into_iter()
        .flatten()
        {
            let Ok(m) = self.manifest(v) else { return };
            keep.insert(format!("v{v}.json"));
            keep.extend(m.files.into_iter().map(|f| f.hash));
        }
        if let Ok(entries) = fs::read_dir(&self.root) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if !keep.contains(&name)
                    && (is_hash(&name) || (name.starts_with('v') && name.ends_with(".json")))
                {
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
    }
}

#[cfg(test)]
mod tests;
