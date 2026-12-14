use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};

use sqllumen_lib::ai::tool_results::{CleanupReport, ResultRoot};

const ABANDONED_INSTANCE: &str = "inst-abandoned";
const ABANDONED_STARTING_INSTANCE: &str = "init-abandoned";
const UNLEASED_INSTANCE: &str = "inst-without-lease";
const UNRELATED_DIRECTORY: &str = "notes";
const LEASE_FILE: &str = "lease";
const LEFTOVER_FILE: &str = "chat-old/res_leftover.txt";
const ABANDONED_COUNT: usize = 2;

fn assistant_directory(base: &Path) -> PathBuf {
    base.join("sqllumen").join("assistant")
}

fn abandoned_instance(base: &Path, name: &str) -> PathBuf {
    let instance = assistant_directory(base).join(name);
    fs::create_dir_all(instance.join("chat-old")).expect("abandoned chat directory");
    restrict(&instance);
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(instance.join(LEASE_FILE))
        .expect("abandoned lease");
    fs::write(instance.join(LEFTOVER_FILE), "old evidence").expect("leftover file");
    instance
}

#[cfg(unix)]
fn restrict(directory: &Path) {
    use std::os::unix::fs::PermissionsExt;
    const OWNER_ONLY: u32 = 0o700;
    fs::set_permissions(directory, fs::Permissions::from_mode(OWNER_ONLY)).expect("owner-only");
}

#[cfg(not(unix))]
fn restrict(_directory: &Path) {}

#[test]
fn startup_cleanup_removes_only_verified_abandoned_instances() {
    let base = tempfile::tempdir().expect("base");
    let current = ResultRoot::open(base.path()).expect("current instance");
    let live = ResultRoot::open(base.path()).expect("overlapping live instance");
    let abandoned = abandoned_instance(base.path(), ABANDONED_INSTANCE);
    let abandoned_starting = abandoned_instance(base.path(), ABANDONED_STARTING_INSTANCE);
    let unleased = assistant_directory(base.path()).join(UNLEASED_INSTANCE);
    fs::create_dir(&unleased).expect("unleased instance");
    restrict(&unleased);
    let unrelated = assistant_directory(base.path()).join(UNRELATED_DIRECTORY);
    fs::create_dir(&unrelated).expect("unrelated directory");

    let report = current.cleanup_abandoned();
    let report_from_live = live.cleanup_abandoned();

    assert_eq!(
        report,
        CleanupReport {
            removed: ABANDONED_COUNT,
            live: 1,
            unverified: 1
        }
    );
    assert_eq!(
        report_from_live,
        CleanupReport {
            removed: 0,
            live: 1,
            unverified: 1
        }
    );
    assert_eq!(
        (abandoned.exists(), abandoned_starting.exists()),
        (false, false)
    );
    assert_eq!((unleased.exists(), unrelated.exists()), (true, true));
    assert_eq!(
        (
            current.instance_directory().exists(),
            live.instance_directory().exists()
        ),
        (true, true)
    );
}

#[test]
fn dropping_a_root_removes_its_own_instance() {
    let base = tempfile::tempdir().expect("base");
    let root = ResultRoot::open(base.path()).expect("instance");
    let instance = root.instance_directory().to_path_buf();
    root.create_chat_store().expect("chat store");

    drop(root);

    assert!(!instance.exists());
}
