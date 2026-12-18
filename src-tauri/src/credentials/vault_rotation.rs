use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use tracing::warn;

use super::{secure_storage_error, secure_storage_missing_entry_error};

const LEGACY_ACCOUNT: &str = "connection-passwords-v1";
const GENERATION_MARKER: &str = ":g";
const GENERATION_SEPARATOR: char = '-';
const PENDING_SUFFIX: &str = ":pending";
const VAULT_VERSION: u32 = 1;
pub(super) const BINARY_ID_HEX_LENGTH: usize = 16;

#[derive(PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "test-utils", derive(Debug))]
pub struct SharedVault {
    version: u32,
    passwords: HashMap<String, String>,
}

impl SharedVault {
    fn empty() -> Self {
        Self {
            version: VAULT_VERSION,
            passwords: HashMap::new(),
        }
    }
}

pub trait VaultStore {
    fn list_accounts(&mut self) -> Result<Vec<String>, String>;
    fn read(&mut self, account: &str) -> Result<Option<SharedVault>, String>;
    fn write(&mut self, account: &str, vault: &SharedVault) -> Result<(), String>;
    fn rename(&mut self, account: &str, new_account: &str) -> Result<(), String>;
    fn delete(&mut self, account: &str) -> Result<(), String>;
}

pub struct VaultAccess<'store> {
    store: &'store mut dyn VaultStore,
    binary_id: &'store str,
}

impl<'store> VaultAccess<'store> {
    pub fn new(store: &'store mut dyn VaultStore, binary_id: &'store str) -> Self {
        Self { store, binary_id }
    }

    pub fn get_password(&mut self, profile_id: &str) -> Result<Option<String>, String> {
        let active = resolve_active_vault(self.store, self.binary_id)?;
        Ok(active.and_then(|active| active.vault.passwords.get(profile_id).cloned()))
    }

    pub fn store_password(&mut self, profile_id: &str, password: &str) -> Result<(), String> {
        let mut active = resolve_active_vault(self.store, self.binary_id)?
            .unwrap_or_else(|| ActiveVault::first(self.binary_id));
        active
            .vault
            .passwords
            .insert(profile_id.to_owned(), password.to_owned());
        self.store.write(&active.account, &active.vault)
    }

    pub fn delete_password(&mut self, profile_id: &str) -> Result<(), String> {
        let Some(mut active) = resolve_active_vault(self.store, self.binary_id)? else {
            return Ok(());
        };

        if active.vault.passwords.remove(profile_id).is_none() {
            warn!(
                profile_id,
                "shared password vault did not contain requested profile during delete"
            );
            return Err(secure_storage_missing_entry_error("delete password"));
        }

        self.store.write(&active.account, &active.vault)
    }
}

struct ActiveVault {
    account: String,
    vault: SharedVault,
}

impl ActiveVault {
    fn first(binary_id: &str) -> Self {
        Self {
            account: generation_account(1, binary_id),
            vault: SharedVault::empty(),
        }
    }
}

struct VaultAccount<'account> {
    name: &'account str,
    generation: u64,
    binary_id: Option<&'account str>,
}

impl<'account> VaultAccount<'account> {
    fn parse(name: &'account str) -> Option<Self> {
        if name == LEGACY_ACCOUNT {
            return Some(Self {
                name,
                generation: 0,
                binary_id: None,
            });
        }

        let suffix = name
            .strip_prefix(LEGACY_ACCOUNT)?
            .strip_prefix(GENERATION_MARKER)?;
        let (generation_text, binary_id) = suffix.split_once(GENERATION_SEPARATOR)?;
        let generation = generation_text.parse::<u64>().ok()?;
        let is_canonical_generation = generation > 0 && generation.to_string() == generation_text;
        if !is_canonical_generation || !valid_binary_id(binary_id) {
            return None;
        }

        Some(Self {
            name,
            generation,
            binary_id: Some(binary_id),
        })
    }
}

fn valid_binary_id(binary_id: &str) -> bool {
    let is_digest = binary_id.len() == BINARY_ID_HEX_LENGTH
        && binary_id.bytes().all(|digit| digit.is_ascii_hexdigit());
    is_digest || semver::Version::parse(binary_id).is_ok()
}

fn generation_account(generation: u64, binary_id: &str) -> String {
    format!("{LEGACY_ACCOUNT}{GENERATION_MARKER}{generation}{GENERATION_SEPARATOR}{binary_id}")
}

fn resolve_active_vault(
    store: &mut dyn VaultStore,
    binary_id: &str,
) -> Result<Option<ActiveVault>, String> {
    let accounts = store.list_accounts()?;
    let mut vault_accounts: Vec<_> = accounts
        .iter()
        .filter_map(|name| VaultAccount::parse(name))
        .collect();
    vault_accounts.sort_unstable_by_key(|account| account.generation);
    let Some(highest) = vault_accounts.pop() else {
        return Ok(None);
    };

    if vault_accounts
        .last()
        .is_some_and(|account| account.generation == highest.generation)
    {
        return Err(rotation_error(
            "multiple vaults have the highest generation",
        ));
    }

    let vault = read_vault(store, highest.name)?;
    let account = match highest.binary_id {
        Some(owner) if owner == binary_id => highest.name.to_owned(),
        _ => {
            let generation = highest
                .generation
                .checked_add(1)
                .ok_or_else(|| rotation_error("vault generation limit reached"))?;
            let destination = generation_account(generation, binary_id);
            rotate_vault(store, &destination, &vault)?;
            vault_accounts.push(highest);
            destination
        }
    };

    for leftover in vault_accounts {
        delete_best_effort(store, leftover.name);
    }
    for leftover in accounts.iter().filter(|name| is_pending_account(name)) {
        delete_best_effort(store, leftover);
    }

    Ok(Some(ActiveVault { account, vault }))
}

fn is_pending_account(name: &str) -> bool {
    name.strip_suffix(PENDING_SUFFIX)
        .and_then(VaultAccount::parse)
        .is_some_and(|account| account.binary_id.is_some())
}

fn read_vault(store: &mut dyn VaultStore, account: &str) -> Result<SharedVault, String> {
    let vault = store
        .read(account)?
        .ok_or_else(|| rotation_error("vault disappeared after it was listed or written"))?;
    if vault.version != VAULT_VERSION {
        warn!(
            version = vault.version,
            "unsupported shared password vault version in secure storage"
        );
        return Err(format!(
            "Failed to parse shared password vault from {}: unsupported vault version {}",
            super::secure_storage_display_name(),
            vault.version
        ));
    }

    Ok(vault)
}

fn rotate_vault(
    store: &mut dyn VaultStore,
    destination: &str,
    source: &SharedVault,
) -> Result<(), String> {
    let pending = format!("{destination}{PENDING_SUFFIX}");
    let result = write_verified_copy(store, &pending, source)
        .and_then(|()| store.rename(&pending, destination));
    if result.is_err() {
        delete_best_effort(store, &pending);
    }
    result
}

fn write_verified_copy(
    store: &mut dyn VaultStore,
    pending: &str,
    source: &SharedVault,
) -> Result<(), String> {
    store.write(pending, source)?;
    if read_vault(store, pending)? != *source {
        return Err(rotation_error("the vault copy does not match the source"));
    }

    Ok(())
}

fn rotation_error(reason: &str) -> String {
    warn!(reason, "failed to resolve shared password vault");
    secure_storage_error("resolve shared password vault", reason)
}

fn delete_best_effort(store: &mut dyn VaultStore, account: &str) {
    if let Err(error) = store.delete(account) {
        warn!(account, %error, "failed to delete unused shared password vault");
    }
}
