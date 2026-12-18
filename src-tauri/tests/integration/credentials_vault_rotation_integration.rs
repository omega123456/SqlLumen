use sqllumen_lib::credentials::{SharedVault, VaultAccess, VaultStore};

use crate::common::credential_vault_data as data;
use data::{
    FIRST, FIRST_PENDING, INJECTED_FAILURE, LEGACY, OUR_BINARY, PASSWORD, PROFILE, accounts,
};

#[derive(Debug, PartialEq, Eq)]
enum Call<Account> {
    List,
    Read(Account),
    Write(Account),
    Rename { from: Account, to: Account },
    Delete(Account),
}

impl Call<&str> {
    fn into_owned(self) -> Call<String> {
        match self {
            Self::List => Call::List,
            Self::Read(account) => Call::Read(account.to_owned()),
            Self::Write(account) => Call::Write(account.to_owned()),
            Self::Rename { from, to } => Call::Rename {
                from: from.to_owned(),
                to: to.to_owned(),
            },
            Self::Delete(account) => Call::Delete(account.to_owned()),
        }
    }
}

#[derive(Default)]
struct FakeStore {
    accounts: data::Accounts,
    calls: Vec<Call<String>>,
    failures: Vec<Call<String>>,
    wrong_readback: bool,
}

impl FakeStore {
    fn new(accounts: data::Accounts) -> Self {
        Self {
            accounts,
            ..Self::default()
        }
    }

    fn access(&mut self) -> VaultAccess<'_> {
        VaultAccess::new(self, OUR_BINARY)
    }

    fn fail_once(&mut self, call: Call<&str>) {
        self.failures.push(call.into_owned());
    }

    fn record(&mut self, call: Call<&str>) -> Result<(), String> {
        let call = call.into_owned();
        let failure = self.failures.iter().position(|failure| *failure == call);
        self.calls.push(call);
        if let Some(position) = failure {
            self.failures.remove(position);
            return Err(INJECTED_FAILURE.to_owned());
        }
        Ok(())
    }

    fn assert_calls(&self, calls: impl IntoIterator<Item = Call<&'static str>>) {
        let expected: Vec<_> = calls.into_iter().map(Call::into_owned).collect();
        assert_eq!(self.calls, expected);
    }
}

impl VaultStore for FakeStore {
    fn list_accounts(&mut self) -> Result<Vec<String>, String> {
        self.record(Call::List)?;
        Ok(self.accounts.keys().cloned().collect())
    }

    fn read(&mut self, account: &str) -> Result<Option<SharedVault>, String> {
        self.record(Call::Read(account))?;
        let substitute_readback = self.wrong_readback && account == FIRST_PENDING;
        if substitute_readback {
            return serde_json::from_value(data::empty_vault())
                .map(Some)
                .map_err(|error| error.to_string());
        }
        self.accounts
            .get(account)
            .cloned()
            .map(serde_json::from_value)
            .transpose()
            .map_err(|error| error.to_string())
    }

    fn write(&mut self, account: &str, vault: &SharedVault) -> Result<(), String> {
        self.record(Call::Write(account))?;
        let payload = serde_json::to_value(vault).unwrap();
        self.accounts.insert(account.to_owned(), payload);
        Ok(())
    }

    fn rename(&mut self, account: &str, new_account: &str) -> Result<(), String> {
        self.record(Call::Rename {
            from: account,
            to: new_account,
        })?;
        assert!(!self.accounts.contains_key(new_account));
        let vault = self.accounts.remove(account).unwrap();
        self.accounts.insert(new_account.to_owned(), vault);
        Ok(())
    }

    fn delete(&mut self, account: &str) -> Result<(), String> {
        self.record(Call::Delete(account))?;
        self.accounts.remove(account);
        Ok(())
    }
}

#[test]
fn empty_store_creates_the_first_vault_only_on_write() {
    let mut store = FakeStore::default();

    assert_eq!(store.access().get_password(PROFILE), Ok(None));
    assert_eq!(store.access().delete_password(PROFILE), Ok(()));
    assert_eq!(store.accounts, accounts([]));
    assert_eq!(store.access().store_password(PROFILE, PASSWORD), Ok(()));

    assert_eq!(
        store.accounts,
        accounts([(FIRST, data::profile_only_vault())])
    );
    store.assert_calls([Call::List, Call::List, Call::List, Call::Write(FIRST)]);
}

#[test]
fn legacy_vault_is_published_after_readback_and_unrelated_items_stay_intact() {
    let mut store = FakeStore::new(accounts([
        (LEGACY, data::legacy_vault()),
        (data::UUID_ACCOUNT, data::uuid_secret()),
        (data::INVALID_ACCOUNT, data::uuid_secret()),
    ]));

    assert_eq!(
        store.access().get_password(PROFILE),
        Ok(Some(PASSWORD.to_owned()))
    );

    assert_eq!(
        store.accounts,
        accounts([
            (FIRST, data::legacy_vault()),
            (data::UUID_ACCOUNT, data::uuid_secret()),
            (data::INVALID_ACCOUNT, data::uuid_secret()),
        ])
    );
    store.assert_calls([
        Call::List,
        Call::Read(LEGACY),
        Call::Write(FIRST_PENDING),
        Call::Read(FIRST_PENDING),
        Call::Rename {
            from: FIRST_PENDING,
            to: FIRST,
        },
        Call::Delete(LEGACY),
    ]);
}

#[test]
fn highest_owned_generation_wins_after_an_interruption_after_publication() {
    let mut store = FakeStore::new(accounts([
        (LEGACY, data::legacy_vault()),
        (FIRST, data::profile_only_vault()),
        (data::SECOND, data::new_profile_vault()),
    ]));

    assert_eq!(store.access().get_password(PROFILE), Ok(None));

    assert_eq!(
        store.accounts,
        accounts([(data::SECOND, data::new_profile_vault())])
    );
    store.assert_calls([
        Call::List,
        Call::Read(data::SECOND),
        Call::Delete(LEGACY),
        Call::Delete(FIRST),
    ]);
}

#[test]
fn denied_source_read_does_not_touch_either_generation() {
    let mut store = FakeStore::new(accounts([
        (LEGACY, data::legacy_vault()),
        (FIRST, data::profile_only_vault()),
    ]));
    store.fail_once(Call::Read(FIRST));

    assert_eq!(
        store.access().get_password(PROFILE),
        Err(INJECTED_FAILURE.to_owned())
    );

    assert_eq!(
        store.accounts,
        accounts([
            (LEGACY, data::legacy_vault()),
            (FIRST, data::profile_only_vault())
        ])
    );
    store.assert_calls([Call::List, Call::Read(FIRST)]);
}

#[test]
fn unsupported_vault_version_does_not_fall_back_or_write() {
    let mut store = FakeStore::new(accounts([
        (LEGACY, data::legacy_vault()),
        (FIRST, data::unsupported_vault()),
    ]));

    assert!(store.access().get_password(PROFILE).is_err());

    assert_eq!(
        store.accounts,
        accounts([
            (LEGACY, data::legacy_vault()),
            (FIRST, data::unsupported_vault())
        ])
    );
    store.assert_calls([Call::List, Call::Read(FIRST)]);
}

#[test]
fn failed_copy_write_leaves_the_source_intact() {
    let mut store = FakeStore::new(accounts([(LEGACY, data::legacy_vault())]));
    store.fail_once(Call::Write(FIRST_PENDING));

    assert_eq!(
        store.access().get_password(PROFILE),
        Err(INJECTED_FAILURE.to_owned())
    );

    assert_eq!(store.accounts, accounts([(LEGACY, data::legacy_vault())]));
    store.assert_calls([
        Call::List,
        Call::Read(LEGACY),
        Call::Write(FIRST_PENDING),
        Call::Delete(FIRST_PENDING),
    ]);
}

#[test]
fn mismatched_readback_deletes_the_copy_but_not_the_source() {
    let mut store = FakeStore::new(accounts([(LEGACY, data::legacy_vault())]));
    store.wrong_readback = true;

    let error = store.access().get_password(PROFILE).unwrap_err();

    assert!(error.contains(data::VERIFICATION_MISMATCH));
    assert_eq!(store.accounts, accounts([(LEGACY, data::legacy_vault())]));
    store.assert_calls([
        Call::List,
        Call::Read(LEGACY),
        Call::Write(FIRST_PENDING),
        Call::Read(FIRST_PENDING),
        Call::Delete(FIRST_PENDING),
    ]);
}

#[test]
fn abandoned_copy_is_never_active_after_restart() {
    let mut store = FakeStore::new(accounts([
        (LEGACY, data::legacy_vault()),
        (FIRST_PENDING, data::empty_vault()),
    ]));
    store.fail_once(Call::Delete(FIRST_PENDING));
    store.fail_once(Call::Rename {
        from: FIRST_PENDING,
        to: FIRST,
    });

    assert_eq!(
        store.access().get_password(PROFILE),
        Err(INJECTED_FAILURE.to_owned())
    );
    assert_eq!(
        store.accounts,
        accounts([
            (LEGACY, data::legacy_vault()),
            (FIRST_PENDING, data::legacy_vault())
        ])
    );

    store.fail_once(Call::Read(LEGACY));
    assert_eq!(
        store.access().get_password(PROFILE),
        Err(INJECTED_FAILURE.to_owned())
    );
    assert_eq!(
        store.accounts,
        accounts([
            (LEGACY, data::legacy_vault()),
            (FIRST_PENDING, data::legacy_vault())
        ])
    );

    assert_eq!(
        store.access().get_password(PROFILE),
        Ok(Some(PASSWORD.to_owned()))
    );
    assert_eq!(store.accounts, accounts([(FIRST, data::legacy_vault())]));
}

#[test]
fn numeric_generation_order_and_version_fallback_survive_a_failed_cleanup() {
    let mut store = FakeStore::new(accounts([
        (FIRST, data::profile_only_vault()),
        (data::UNCLEARED_VERSION_FALLBACK, data::legacy_vault()),
    ]));
    store.fail_once(Call::Delete(data::UNCLEARED_VERSION_FALLBACK));

    assert_eq!(
        store.access().get_password(PROFILE),
        Ok(Some(PASSWORD.to_owned()))
    );
    assert_eq!(
        store.accounts,
        accounts([
            (data::UNCLEARED_VERSION_FALLBACK, data::legacy_vault()),
            (data::TENTH, data::legacy_vault()),
        ])
    );

    assert_eq!(
        store.access().get_password(PROFILE),
        Ok(Some(PASSWORD.to_owned()))
    );
    assert_eq!(
        store.accounts,
        accounts([(data::TENTH, data::legacy_vault())])
    );
}

#[test]
fn store_can_rotate_and_preserve_other_credentials_in_the_same_call() {
    let mut store = FakeStore::new(accounts([(LEGACY, data::legacy_vault())]));

    assert_eq!(
        store
            .access()
            .store_password(data::NEW_PROFILE, data::NEW_PASSWORD),
        Ok(())
    );

    assert_eq!(
        store.accounts,
        accounts([(FIRST, data::both_profiles_vault())])
    );
}

#[test]
fn deleting_the_last_password_prevents_resurrection_from_a_leftover() {
    let mut store = FakeStore::new(accounts([
        (LEGACY, data::legacy_vault()),
        (FIRST, data::profile_only_vault()),
    ]));
    store.fail_once(Call::Delete(LEGACY));
    store.fail_once(Call::Delete(LEGACY));

    assert_eq!(store.access().delete_password(PROFILE), Ok(()));
    assert_eq!(
        store.accounts,
        accounts([(LEGACY, data::legacy_vault()), (FIRST, data::empty_vault())])
    );
    assert_eq!(store.access().get_password(PROFILE), Ok(None));
    assert_eq!(
        store.accounts,
        accounts([(LEGACY, data::legacy_vault()), (FIRST, data::empty_vault())])
    );
}
