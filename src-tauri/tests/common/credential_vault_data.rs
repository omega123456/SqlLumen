use std::collections::BTreeMap;

use serde_json::{Value, json};

pub const OUR_BINARY: &str = "a0123456789bcdef";
pub const LEGACY: &str = "connection-passwords-v1";
pub const FIRST: &str = "connection-passwords-v1:g1-a0123456789bcdef";
pub const FIRST_PENDING: &str = "connection-passwords-v1:g1-a0123456789bcdef:pending";
pub const SECOND: &str = "connection-passwords-v1:g2-a0123456789bcdef";
pub const UNCLEARED_VERSION_FALLBACK: &str = "connection-passwords-v1:g9-4.7.1";
pub const TENTH: &str = "connection-passwords-v1:g10-a0123456789bcdef";
pub const UUID_ACCOUNT: &str = "54212abf-66b6-4188-a6a5-58df6e7fc279";
pub const INVALID_ACCOUNT: &str = "connection-passwords-v1:g99-not-a-binary-id";
pub const PROFILE: &str = "profile";
pub const PASSWORD: &str = "saved password";
pub const NEW_PROFILE: &str = "new-profile";
pub const NEW_PASSWORD: &str = "new password";
pub const INJECTED_FAILURE: &str = "Injected Keychain failure";
pub const VERIFICATION_MISMATCH: &str = "the vault copy does not match the source";

pub type Accounts = BTreeMap<String, Value>;

pub fn accounts<const ACCOUNT_COUNT: usize>(entries: [(&str, Value); ACCOUNT_COUNT]) -> Accounts {
    entries
        .into_iter()
        .map(|(name, vault)| (name.to_owned(), vault))
        .collect()
}

pub fn legacy_vault() -> Value {
    json!({ "version": 1, "passwords": { PROFILE: PASSWORD, "assistant:mcp:v1:server:slot": "saved grant" } })
}

pub fn profile_only_vault() -> Value {
    json!({ "version": 1, "passwords": { PROFILE: PASSWORD } })
}

pub fn new_profile_vault() -> Value {
    json!({ "version": 1, "passwords": { NEW_PROFILE: NEW_PASSWORD } })
}

pub fn both_profiles_vault() -> Value {
    json!({ "version": 1, "passwords": { PROFILE: PASSWORD, "assistant:mcp:v1:server:slot": "saved grant", NEW_PROFILE: NEW_PASSWORD } })
}

pub fn empty_vault() -> Value {
    json!({ "version": 1, "passwords": {} })
}

pub fn unsupported_vault() -> Value {
    json!({ "version": 2, "passwords": { PROFILE: PASSWORD } })
}

pub fn uuid_secret() -> Value {
    json!("untouched separate password")
}
