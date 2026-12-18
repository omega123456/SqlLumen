#[cfg(not(target_os = "macos"))]
use tracing::warn;

#[cfg(target_os = "macos")]
mod macos_keychain;
#[cfg(any(target_os = "macos", feature = "test-utils"))]
mod vault_rotation;

#[cfg(feature = "test-utils")]
pub use vault_rotation::{SharedVault, VaultAccess, VaultStore};

fn service_name() -> &'static str {
    if cfg!(debug_assertions) {
        return "sqllumen-dev";
    }

    "sqllumen"
}

#[cfg(any(test, feature = "test-utils"))]
#[derive(Clone, Copy)]
pub struct TestCredentialBackend {
    pub store_password: fn(&str, &str) -> Result<(), String>,
    pub get_password: fn(&str) -> Result<Option<String>, String>,
    pub delete_password: fn(&str) -> Result<(), String>,
}

#[cfg(any(test, feature = "test-utils"))]
static TEST_CREDENTIAL_BACKEND: std::sync::Mutex<Option<TestCredentialBackend>> =
    std::sync::Mutex::new(None);

#[cfg(any(test, feature = "test-utils"))]
pub fn set_test_credential_backend(backend: Option<TestCredentialBackend>) {
    let mut guard = TEST_CREDENTIAL_BACKEND
        .lock()
        .expect("test credential backend lock poisoned");
    *guard = backend;
}

#[cfg(target_os = "macos")]
const SECURE_STORAGE_DISPLAY_NAME: &str = "macOS Keychain";

#[cfg(target_os = "windows")]
const SECURE_STORAGE_DISPLAY_NAME: &str = "Windows Credential Manager";

#[cfg(target_os = "linux")]
const SECURE_STORAGE_DISPLAY_NAME: &str = "Linux Secret Service / keyring";

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
const SECURE_STORAGE_DISPLAY_NAME: &str = "secure storage";

#[cfg(target_os = "linux")]
const LINUX_UNAVAILABLE_GUIDANCE: &str = " Linux Secret Service / keyring is unavailable or locked. Unlock your keyring or install a Secret Service provider such as GNOME Keyring, then try again.";

#[cfg(not(target_os = "linux"))]
const LINUX_UNAVAILABLE_GUIDANCE: &str = "";

pub fn secure_storage_display_name() -> &'static str {
    SECURE_STORAGE_DISPLAY_NAME
}

fn linux_unavailable_guidance() -> &'static str {
    LINUX_UNAVAILABLE_GUIDANCE
}

fn secure_storage_error(action: &str, error: impl std::fmt::Display) -> String {
    format!(
        "Failed to {action} in {}: {error}{}",
        secure_storage_display_name(),
        linux_unavailable_guidance()
    )
}

fn secure_storage_missing_entry_error(action: &str) -> String {
    format!(
        "Failed to {action} in {}: No matching entry found in secure storage",
        secure_storage_display_name()
    )
}

pub fn store_password(profile_id: &str, password: &str) -> Result<(), String> {
    #[cfg(any(test, feature = "test-utils"))]
    if let Some(backend) = *TEST_CREDENTIAL_BACKEND
        .lock()
        .expect("test credential backend lock poisoned")
    {
        return (backend.store_password)(profile_id, password);
    }

    store_password_in_secure_storage(profile_id, password)
}

#[cfg(target_os = "macos")]
fn store_password_in_secure_storage(profile_id: &str, password: &str) -> Result<(), String> {
    macos_keychain::with_vault(|vault| vault.store_password(profile_id, password))
}

#[cfg(not(target_os = "macos"))]
fn store_password_in_secure_storage(profile_id: &str, password: &str) -> Result<(), String> {
    let entry = keyring::Entry::new(service_name(), profile_id).map_err(|error| {
        warn!(profile_id, error = %error, "failed to access secure-storage entry for password store");
        secure_storage_error("access secure storage", error)
    })?;

    entry.set_password(password).map_err(|error| {
        warn!(profile_id, error = %error, "failed to store password in secure storage");
        secure_storage_error("store password", error)
    })
}

pub fn get_password(profile_id: &str) -> Result<Option<String>, String> {
    #[cfg(any(test, feature = "test-utils"))]
    if let Some(backend) = *TEST_CREDENTIAL_BACKEND
        .lock()
        .expect("test credential backend lock poisoned")
    {
        return (backend.get_password)(profile_id);
    }

    get_password_from_secure_storage(profile_id)
}

#[cfg(target_os = "macos")]
fn get_password_from_secure_storage(profile_id: &str) -> Result<Option<String>, String> {
    macos_keychain::with_vault(|vault| vault.get_password(profile_id))
}

#[cfg(not(target_os = "macos"))]
fn get_password_from_secure_storage(profile_id: &str) -> Result<Option<String>, String> {
    let entry = keyring::Entry::new(service_name(), profile_id).map_err(|error| {
        warn!(profile_id, error = %error, "failed to access secure-storage entry for password retrieval");
        secure_storage_error("access secure storage", error)
    })?;

    match entry.get_password() {
        Ok(password) => Ok(Some(password)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => {
            warn!(profile_id, error = %error, "failed to retrieve password from secure storage");
            Err(secure_storage_error("retrieve password", error))
        }
    }
}

pub fn resolve_password(profile_id: &str, has_password: bool) -> Result<String, String> {
    if !has_password {
        return Ok(String::new());
    }

    get_password(profile_id)?.ok_or_else(|| secure_storage_missing_entry_error("retrieve password"))
}

pub fn delete_password(profile_id: &str) -> Result<(), String> {
    #[cfg(any(test, feature = "test-utils"))]
    if let Some(backend) = *TEST_CREDENTIAL_BACKEND
        .lock()
        .expect("test credential backend lock poisoned")
    {
        return (backend.delete_password)(profile_id);
    }

    delete_password_from_secure_storage(profile_id)
}

#[cfg(target_os = "macos")]
fn delete_password_from_secure_storage(profile_id: &str) -> Result<(), String> {
    macos_keychain::with_vault(|vault| vault.delete_password(profile_id))
}

#[cfg(not(target_os = "macos"))]
fn delete_password_from_secure_storage(profile_id: &str) -> Result<(), String> {
    let entry = keyring::Entry::new(service_name(), profile_id).map_err(|error| {
        warn!(profile_id, error = %error, "failed to access secure-storage entry for password deletion");
        secure_storage_error("access secure storage", error)
    })?;

    match entry.delete_credential() {
        Ok(()) => Ok(()),
        Err(error) => {
            warn!(profile_id, error = %error, "failed to delete password from secure storage");
            Err(secure_storage_error("delete password", error))
        }
    }
}
