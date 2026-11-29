//! Command-layer settings `_impl` functions (`commands/settings.rs`).

use crate::common;

use sqllumen_lib::commands::settings::{get_all_settings_impl, get_setting_impl, set_setting_impl};

#[test]
fn test_get_setting_impl_returns_none_for_missing() {
    let state = common::test_app_state();
    let result = get_setting_impl(&state, "nonexistent").expect("should not error");
    assert_eq!(result, None);
}

#[test]
fn test_set_and_get_setting_impl() {
    let state = common::test_app_state();
    set_setting_impl(
        &state,
        &sqllumen_lib::commands::settings::SetSettingRequest {
            key: "theme".to_string(),
            value: "dark".to_string(),
        },
    )
    .expect("should set");
    let result = get_setting_impl(&state, "theme").expect("should get");
    assert_eq!(result, Some("dark".to_string()));
}

#[test]
fn test_set_setting_impl_upserts() {
    let state = common::test_app_state();
    set_setting_impl(
        &state,
        &sqllumen_lib::commands::settings::SetSettingRequest {
            key: "theme".to_string(),
            value: "light".to_string(),
        },
    )
    .expect("should set");
    set_setting_impl(
        &state,
        &sqllumen_lib::commands::settings::SetSettingRequest {
            key: "theme".to_string(),
            value: "dark".to_string(),
        },
    )
    .expect("should upsert");
    let result = get_setting_impl(&state, "theme").expect("should get");
    assert_eq!(result, Some("dark".to_string()));
}

#[test]
fn test_get_all_settings_impl_empty() {
    let state = common::test_app_state();
    let all = get_all_settings_impl(&state).expect("should get all");
    assert!(all.is_empty());
}

#[test]
fn test_get_all_settings_impl_with_values() {
    let state = common::test_app_state();
    set_setting_impl(
        &state,
        &sqllumen_lib::commands::settings::SetSettingRequest {
            key: "theme".to_string(),
            value: "dark".to_string(),
        },
    )
    .expect("set theme");
    set_setting_impl(
        &state,
        &sqllumen_lib::commands::settings::SetSettingRequest {
            key: "font".to_string(),
            value: "mono".to_string(),
        },
    )
    .expect("set font");
    let all = get_all_settings_impl(&state).expect("should get all");
    let expected: std::collections::HashMap<String, String> = [("theme", "dark"), ("font", "mono")]
        .into_iter()
        .map(|(key, value)| (key.to_string(), value.to_string()))
        .collect();
    assert_eq!(all, expected);
}

#[test]
fn test_set_setting_impl_handles_log_level_key() {
    let state = common::test_app_state();

    set_setting_impl(
        &state,
        &sqllumen_lib::commands::settings::SetSettingRequest {
            key: sqllumen_lib::logging::LOG_LEVEL_SETTING_KEY.to_string(),
            value: "debug".to_string(),
        },
    )
    .expect("should set log level");

    let result = get_setting_impl(&state, sqllumen_lib::logging::LOG_LEVEL_SETTING_KEY)
        .expect("should get log level");
    assert_eq!(result, Some("debug".to_string()));
}

#[test]
fn test_settings_impls_surface_poisoned_db_lock_errors() {
    common::ensure_fake_backend_once();
    let state = common::test_app_state_with_db(common::poisoned_db());

    let get_error = get_setting_impl(&state, "theme").expect_err("get should fail");
    assert!(
        get_error.contains("poison"),
        "unexpected error: {get_error}"
    );

    let set_error = set_setting_impl(
        &state,
        &sqllumen_lib::commands::settings::SetSettingRequest {
            key: "theme".to_string(),
            value: "dark".to_string(),
        },
    )
    .expect_err("set should fail");
    assert!(
        set_error.contains("poison"),
        "unexpected error: {set_error}"
    );

    let get_all_error = get_all_settings_impl(&state).expect_err("get_all should fail");
    assert!(
        get_all_error.contains("poison"),
        "unexpected error: {get_all_error}"
    );
}

#[test]
fn test_set_setting_impl_ignores_poisoned_log_reload_mutex() {
    common::ensure_fake_backend_once();
    let state = common::test_app_state();

    std::thread::scope(|scope| {
        let reload_mutex = &state.log_filter_reload;
        let handle = scope.spawn(move || {
            let _guard = reload_mutex.lock().expect("poison lock should succeed");
            panic!("poison log reload mutex");
        });
        assert!(
            handle.join().is_err(),
            "thread should panic to poison mutex"
        );
    });

    let result = set_setting_impl(
        &state,
        &sqllumen_lib::commands::settings::SetSettingRequest {
            key: sqllumen_lib::logging::LOG_LEVEL_SETTING_KEY.to_string(),
            value: "info".to_string(),
        },
    );
    assert!(result.is_ok(), "set should ignore poisoned reload path");
}

#[test]
fn test_set_setting_impl_updates_result_cache_ttl() {
    let state = common::test_app_state();

    assert_eq!(state.result_cache.ttl_seconds(), 1800);

    set_setting_impl(
        &state,
        &sqllumen_lib::commands::settings::SetSettingRequest {
            key: "results.cacheTTL".to_string(),
            value: "900".to_string(),
        },
    )
    .expect("should set ttl");

    assert_eq!(state.result_cache.ttl_seconds(), 900);
    let persisted = get_setting_impl(&state, "results.cacheTTL").expect("should get ttl");
    assert_eq!(persisted, Some("900".to_string()));
}

#[test]
fn test_set_setting_impl_ignores_unparseable_result_cache_ttl() {
    let state = common::test_app_state();

    assert_eq!(state.result_cache.ttl_seconds(), 1800);

    set_setting_impl(
        &state,
        &sqllumen_lib::commands::settings::SetSettingRequest {
            key: "results.cacheTTL".to_string(),
            value: "not-a-number".to_string(),
        },
    )
    .expect("should persist invalid ttl string");

    assert_eq!(state.result_cache.ttl_seconds(), 1800);
    let persisted = get_setting_impl(&state, "results.cacheTTL").expect("should get ttl");
    assert_eq!(persisted, Some("not-a-number".to_string()));
}

#[test]
fn test_set_setting_impl_updates_result_row_ceiling_with_clamping() {
    let state = common::test_app_state();
    assert_eq!(state.result_cache.row_ceiling(), 100_000);

    set_setting_impl(
        &state,
        &sqllumen_lib::commands::settings::SetSettingRequest {
            key: "results.maxRows".to_string(),
            value: "250000".to_string(),
        },
    )
    .expect("valid value");
    assert_eq!(state.result_cache.row_ceiling(), 250_000);

    set_setting_impl(
        &state,
        &sqllumen_lib::commands::settings::SetSettingRequest {
            key: "results.maxRows".to_string(),
            value: "10".to_string(),
        },
    )
    .expect("too low is clamped");
    assert_eq!(state.result_cache.row_ceiling(), 1_000);

    set_setting_impl(
        &state,
        &sqllumen_lib::commands::settings::SetSettingRequest {
            key: "results.maxRows".to_string(),
            value: "9000000".to_string(),
        },
    )
    .expect("too high is clamped");
    assert_eq!(state.result_cache.row_ceiling(), 1_000_000);

    set_setting_impl(
        &state,
        &sqllumen_lib::commands::settings::SetSettingRequest {
            key: "results.maxRows".to_string(),
            value: "lots".to_string(),
        },
    )
    .expect("unparseable is persisted");
    assert_eq!(
        state.result_cache.row_ceiling(),
        1_000_000,
        "an unparseable value leaves the ceiling unchanged"
    );
    let persisted = get_setting_impl(&state, "results.maxRows").expect("should get value");
    assert_eq!(persisted, Some("lots".to_string()));
}
