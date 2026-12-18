use std::fs::File;
use std::io::{self, BufRead, BufReader};
use std::sync::{LazyLock, Mutex};

use security_framework::base::Error;
use security_framework::item::{
    ItemClass, ItemSearchOptions, ItemUpdateOptions, Limit, SearchResult, update_item,
};
use security_framework::passwords::{
    PasswordOptions, delete_generic_password, generic_password, set_generic_password,
};
use sha2::{Digest, Sha256};
use tracing::warn;

use super::vault_rotation::{BINARY_ID_HEX_LENGTH, SharedVault, VaultAccess, VaultStore};
use super::{secure_storage_error, service_name};

const KEYCHAIN_ITEM_NOT_FOUND: i32 = -25300;
const KEYCHAIN_ACCOUNT_ATTRIBUTE: &str = "acct";
const HEX_DIGITS_PER_BYTE: usize = 2;
static MACOS_SHARED_VAULT_LOCK: Mutex<()> = Mutex::new(());
static BINARY_ID: LazyLock<String> = LazyLock::new(|| match executable_id() {
    Ok(binary_id) => binary_id,
    Err(error) => {
        warn!(%error, "failed to read executable for the shared password vault; using the app version");
        env!("CARGO_PKG_VERSION").to_owned()
    }
});

pub(super) fn with_vault<ResultValue>(
    operation: impl FnOnce(&mut VaultAccess<'_>) -> Result<ResultValue, String>,
) -> Result<ResultValue, String> {
    let _guard = MACOS_SHARED_VAULT_LOCK
        .lock()
        .expect("shared vault lock poisoned");
    let mut keychain = MacOsKeychain {
        service: service_name(),
    };
    operation(&mut VaultAccess::new(&mut keychain, &BINARY_ID))
}

fn executable_id() -> io::Result<String> {
    let executable = File::open(std::env::current_exe()?)?;
    let mut reader = BufReader::new(executable);
    let mut hasher = Sha256::new();
    loop {
        let bytes = reader.fill_buf()?;
        if bytes.is_empty() {
            break;
        }
        hasher.update(bytes);
        let bytes_read = bytes.len();
        reader.consume(bytes_read);
    }

    let digest = hasher.finalize();
    Ok(hex::encode(
        &digest[..BINARY_ID_HEX_LENGTH / HEX_DIGITS_PER_BYTE],
    ))
}

struct MacOsKeychain {
    service: &'static str,
}

impl MacOsKeychain {
    fn search(&self) -> ItemSearchOptions {
        let mut search = ItemSearchOptions::new();
        search
            .class(ItemClass::generic_password())
            .service(self.service);
        search
    }
}

impl VaultStore for MacOsKeychain {
    fn list_accounts(&mut self) -> Result<Vec<String>, String> {
        let mut search = self.search();
        search.load_attributes(true).limit(Limit::All);
        let results = keychain_result("list shared password vault accounts", search.search())?;
        results
            .into_iter()
            .flatten()
            .map(account_from_attributes)
            .collect()
    }

    fn read(&mut self, account: &str) -> Result<Option<SharedVault>, String> {
        let query = PasswordOptions::new_generic_password(self.service, account);
        let data = keychain_result("retrieve shared password vault", generic_password(query))?;
        data.as_deref().map(parse_vault).transpose()
    }

    fn write(&mut self, account: &str, vault: &SharedVault) -> Result<(), String> {
        let payload = serde_json::to_vec(vault)
            .map_err(|error| report_error("serialize shared password vault", error))?;
        set_generic_password(self.service, account, &payload)
            .map_err(|error| report_error("store shared password vault", error))
    }

    fn rename(&mut self, account: &str, new_account: &str) -> Result<(), String> {
        let mut search = self.search();
        search.account(account);
        let mut update = ItemUpdateOptions::new();
        update.set_account_name(new_account);
        update_item(&search, &update)
            .map_err(|error| report_error("publish shared password vault", error))
    }

    fn delete(&mut self, account: &str) -> Result<(), String> {
        keychain_result(
            "delete shared password vault",
            delete_generic_password(self.service, account),
        )?;
        Ok(())
    }
}

fn parse_vault(data: &[u8]) -> Result<SharedVault, String> {
    serde_json::from_slice(data).map_err(|error| {
        let location = format!(
            "invalid vault data at line {}, column {}",
            error.line(),
            error.column()
        );
        report_error("parse shared password vault", location)
    })
}

fn account_from_attributes(result: SearchResult) -> Result<String, String> {
    result
        .simplify_dict()
        .and_then(|mut attributes| attributes.remove(KEYCHAIN_ACCOUNT_ATTRIBUTE))
        .ok_or_else(|| {
            report_error(
                "list shared password vault accounts",
                "Keychain did not return an account name",
            )
        })
}

fn keychain_result<Value>(
    action: &str,
    result: Result<Value, Error>,
) -> Result<Option<Value>, String> {
    match result {
        Ok(value) => Ok(Some(value)),
        Err(error) if error.code() == KEYCHAIN_ITEM_NOT_FOUND => Ok(None),
        Err(error) => Err(report_error(action, error)),
    }
}

fn report_error(action: &str, error: impl std::fmt::Display) -> String {
    warn!(action, %error, "macOS Keychain operation failed");
    secure_storage_error(action, error)
}
