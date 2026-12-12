use super::*;
use ring::signature::{Ed25519KeyPair, KeyPair};
use serde_json::{json, Value};

struct Base;
impl Embedded for Base {
    fn matches(&self, path: &str, digest: &str) -> bool {
        path == "index.html" && digest == hash(b"index")
    }
}
fn key() -> Ed25519KeyPair {
    let rng = ring::rand::SystemRandom::new();
    Ed25519KeyPair::from_pkcs8(Ed25519KeyPair::generate_pkcs8(&rng).unwrap().as_ref()).unwrap()
}
fn cache(dir: &tempfile::TempDir, pair: &Ed25519KeyPair) -> Store {
    Store::open(
        dir.path().into(),
        pair.public_key().as_ref().try_into().unwrap(),
        "dev".into(),
    )
    .unwrap()
}
fn snapshot(version: &str, js: &[u8]) -> Value {
    json!({"format":1, "channel":"dev", "version":version, "minShell":shell(), "rules":"0.2.0",
    "expires":now()+600, "files":[
        {"path":"index.html","hash":hash(b"index"),"size":5},
        {"path":"assets/a.js","hash":hash(js),"size":js.len()},
        {"path":"assets/pic.webp","hash":hash(b"pic"),"size":3}
    ]})
}
fn signed(pair: &Ed25519KeyPair, body: &Value) -> Vec<u8> {
    let payload = body.to_string();
    let sig = hex::encode(pair.sign(payload.as_bytes()).as_ref());
    json!({"payload":payload,"signature":sig})
        .to_string()
        .into_bytes()
}
fn add(s: &mut Store, pair: &Ed25519KeyPair, v: &str, js: &[u8]) -> Result<usize> {
    s.stage(&signed(pair, &snapshot(v, js)), &Base, false, |h, _| {
        if h == hash(js) {
            Ok(js.to_vec())
        } else {
            Ok(b"pic".to_vec())
        }
    })
}

#[test]
fn verify_before_downloading() {
    let dir = tempfile::tempdir().unwrap();
    let pair = key();
    let mut s = cache(&dir, &pair);
    let m = snapshot("0.2.1", b"a");
    let mut wrong = m.clone();
    wrong["files"][1]["path"] = json!("assets/../secret.js");
    let mut duplicate = m.clone();
    duplicate["files"][2] = m["files"][1].clone();
    let mut cases = vec![
        signed(&key(), &m),
        signed(&pair, &wrong),
        signed(&pair, &duplicate),
    ];
    for (field, v) in [
        ("channel", json!("stable")),
        ("version", json!("1.0.0")),
        ("expires", json!(1)),
        ("minShell", json!("0.99.0")),
    ] {
        let mut bad = m.clone();
        bad[field] = v;
        cases.push(signed(&pair, &bad));
    }
    for bytes in cases {
        assert!(s.stage(&bytes, &Base, false, |_, _| panic!()).is_err());
    }
    assert_eq!(s.staged(), None);
    assert!(read_limited(&b"long"[..], 3).is_err());
}

#[test]
fn interrupted_download_is_invisible_and_resumes_by_digest() {
    let dir = tempfile::tempdir().unwrap();
    let pair = key();
    let mut s = cache(&dir, &pair);
    let m = signed(&pair, &snapshot("0.2.1", b"a"));
    assert!(s
        .stage(&m, &Base, false, |h, _| if h == hash(b"a") {
            Ok(b"a".to_vec())
        } else {
            Err("offline".into())
        })
        .is_err());
    assert!(s.boot(&Base).unwrap().is_none());
    assert!(s
        .stage(&m, &Base, false, |_, _| Ok(b"bad".to_vec()))
        .is_err());
    assert_eq!(s.staged(), None);
    assert_eq!(
        s.stage(&m, &Base, false, |_, _| Ok(b"pic".to_vec()))
            .unwrap(),
        3
    );
    assert!(s.boot(&Base).unwrap().unwrap().assets["/index.html"].is_none());
}

#[test]
fn failed_trial_restores_last_good_without_retry_loop() {
    let dir = tempfile::tempdir().unwrap();
    let pair = key();
    let mut s = cache(&dir, &pair);
    assert_eq!(add(&mut s, &pair, "0.2.1", b"a").unwrap(), 4);
    let v = s.boot(&Base).unwrap().unwrap().version;
    s.confirm(&v).unwrap();
    assert_eq!(add(&mut s, &pair, "0.2.4", b"new").unwrap(), 3);
    s.activate(&Base).unwrap();
    drop(s);
    let mut s = cache(&dir, &pair);
    assert_eq!(s.boot(&Base).unwrap().unwrap().version, v);
    assert!(add(&mut s, &pair, "0.2.4", b"new").is_err());
    assert!(add(&mut s, &pair, "0.2.3", b"new").is_err());
    assert_eq!(add(&mut s, &pair, "0.2.5", b"a").unwrap(), 0);
}

#[test]
fn corrupt_files_never_mix_and_same_signed_release_can_repair() {
    let dir = tempfile::tempdir().unwrap();
    let pair = key();
    let mut s = cache(&dir, &pair);
    add(&mut s, &pair, "0.2.1", b"a").unwrap();
    let v = s.boot(&Base).unwrap().unwrap().version;
    s.confirm(&v).unwrap();
    let m = signed(&pair, &snapshot("0.2.2", b"b"));
    s.stage(&m, &Base, false, |_, _| Ok(vec![b'b'])).unwrap();
    let v2 = s.activate(&Base).unwrap().version;
    s.confirm(&v2).unwrap();
    fs::write(dir.path().join(hash(b"b")), b"x").unwrap();
    assert_eq!(s.boot(&Base).unwrap().unwrap().version, v);
    assert!(add(&mut s, &pair, "0.2.2", b"c").is_err());
    assert_eq!(s.stage(&m, &Base, false, |_, _| Ok(vec![b'b'])).unwrap(), 1);
    assert_eq!(s.activate(&Base).unwrap().version, v2);
}

#[test]
fn premature_exit_can_retry_identical_trial_manually() {
    let dir = tempfile::tempdir().unwrap();
    let pair = key();
    let mut s = cache(&dir, &pair);
    let m = signed(&pair, &snapshot("0.2.2", b"b"));
    s.stage(&m, &Base, false, |h, _| {
        Ok(if h == hash(b"b") {
            b"b".to_vec()
        } else {
            b"pic".to_vec()
        })
    })
    .unwrap();
    let v = s.boot(&Base).unwrap().unwrap().version;
    assert!(s.boot(&Base).unwrap().is_none());
    assert!(s.stage(&m, &Base, false, |_, _| panic!()).is_err());
    assert_eq!(s.stage(&m, &Base, true, |_, _| panic!()).unwrap(), 0);
    assert_eq!(s.activate(&Base).unwrap().version, v);
    s.confirm(&v).unwrap();
    assert_eq!(s.boot(&Base).unwrap().unwrap().version, v);
}
