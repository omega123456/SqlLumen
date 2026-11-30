use crate::common;
use crate::common::DEFAULT_PROFILE_ID;

use sqllumen_lib::commands::schema_cache::{
    load_schema_cache_snapshot_impl, save_schema_cache_snapshot_impl,
};
use sqllumen_lib::db::schema_cache;
use sqllumen_lib::state::AppState;

fn test_app_state() -> AppState {
    common::test_app_state()
}

#[test]
fn load_schema_cache_snapshot_returns_none_when_missing() {
    let conn = common::migrated_test_db_without_foreign_keys();

    let snapshot = schema_cache::load_schema_cache_snapshot(&conn, "missing-profile")
        .expect("load should succeed");

    assert_eq!(snapshot, None);
}

#[test]
fn save_and_load_schema_cache_snapshot_round_trips_json() {
    let conn = common::migrated_test_db_without_foreign_keys();
    let json = r#"{"databases":["app"],"tables":{"app":[{"name":"users"}]},"columns":{},"routines":{},"foreignKeys":{},"indexes":{}}"#;

    schema_cache::save_schema_cache_snapshot(&conn, DEFAULT_PROFILE_ID, json)
        .expect("save should work");
    let loaded = schema_cache::load_schema_cache_snapshot(&conn, DEFAULT_PROFILE_ID)
        .expect("load should work");

    assert_eq!(loaded, Some(json.to_string()));
}

#[test]
fn save_schema_cache_snapshot_upserts_existing_profile() {
    let conn = common::migrated_test_db_without_foreign_keys();

    schema_cache::save_schema_cache_snapshot(&conn, DEFAULT_PROFILE_ID, r#"{"databases":["old"]}"#)
        .expect("initial save should work");
    schema_cache::save_schema_cache_snapshot(&conn, DEFAULT_PROFILE_ID, r#"{"databases":["new"]}"#)
        .expect("upsert should work");

    let loaded = schema_cache::load_schema_cache_snapshot(&conn, DEFAULT_PROFILE_ID)
        .expect("load should work");
    assert_eq!(loaded, Some(r#"{"databases":["new"]}"#.to_string()));
}

#[test]
fn load_schema_cache_snapshot_impl_returns_none_when_missing() {
    let state = test_app_state();

    let snapshot = load_schema_cache_snapshot_impl(&state, "missing-profile")
        .expect("load impl should succeed");

    assert_eq!(snapshot, None);
}

#[test]
fn save_and_load_schema_cache_snapshot_impl_round_trip() {
    let state = test_app_state();
    let json = r#"{"databases":["app"],"tables":{"app":[{"name":"users"}]},"columns":{},"routines":{},"foreignKeys":{},"indexes":{}}"#;

    save_schema_cache_snapshot_impl(
        &state,
        &sqllumen_lib::commands::schema_cache::SaveSchemaCacheSnapshotRequest {
            connection_id: DEFAULT_PROFILE_ID.to_string(),
            snapshot_json: json.to_string(),
        },
    )
    .expect("save impl should work");

    let loaded =
        load_schema_cache_snapshot_impl(&state, DEFAULT_PROFILE_ID).expect("load impl should work");

    assert_eq!(loaded, Some(json.to_string()));
}

#[test]
fn save_schema_cache_snapshot_impl_upserts_existing_profile() {
    let state = test_app_state();

    save_schema_cache_snapshot_impl(
        &state,
        &sqllumen_lib::commands::schema_cache::SaveSchemaCacheSnapshotRequest {
            connection_id: DEFAULT_PROFILE_ID.to_string(),
            snapshot_json: r#"{"databases":["old"]}"#.to_string(),
        },
    )
    .expect("initial save impl should work");
    save_schema_cache_snapshot_impl(
        &state,
        &sqllumen_lib::commands::schema_cache::SaveSchemaCacheSnapshotRequest {
            connection_id: DEFAULT_PROFILE_ID.to_string(),
            snapshot_json: r#"{"databases":["new"]}"#.to_string(),
        },
    )
    .expect("upsert save impl should work");

    let loaded =
        load_schema_cache_snapshot_impl(&state, DEFAULT_PROFILE_ID).expect("load impl should work");

    assert_eq!(loaded, Some(r#"{"databases":["new"]}"#.to_string()));
}

#[test]
fn save_schema_cache_snapshot_impl_surfaces_repository_errors() {
    let state = test_app_state();
    {
        let conn = state.db.lock().expect("db lock should succeed");
        conn.execute("DROP TABLE schema_cache_snapshots", [])
            .expect("drop table should succeed");
    }

    let error = save_schema_cache_snapshot_impl(
        &state,
        &sqllumen_lib::commands::schema_cache::SaveSchemaCacheSnapshotRequest {
            connection_id: DEFAULT_PROFILE_ID.to_string(),
            snapshot_json: r#"{"databases":[]}"#.to_string(),
        },
    )
    .expect_err("save impl should propagate db errors");

    assert!(
        error.contains("no such table"),
        "unexpected error: {error}"
    );
}

#[test]
fn load_schema_cache_snapshot_impl_surfaces_repository_errors() {
    let state = test_app_state();
    {
        let conn = state.db.lock().expect("db lock should succeed");
        conn.execute("DROP TABLE schema_cache_snapshots", [])
            .expect("drop table should succeed");
    }

    let error = load_schema_cache_snapshot_impl(&state, DEFAULT_PROFILE_ID)
        .expect_err("load impl should propagate db errors");

    assert!(
        error.contains("no such table"),
        "unexpected error: {error}"
    );
}

#[test]
fn schema_cache_impls_surface_poisoned_db_lock_errors() {
    common::ensure_fake_backend_once();
    let state = common::test_app_state_with_db(common::poisoned_db());

    let load_error = load_schema_cache_snapshot_impl(&state, DEFAULT_PROFILE_ID)
        .expect_err("load impl should fail on poisoned mutex");
    assert!(
        load_error.contains("poison"),
        "unexpected poisoned lock error: {load_error}"
    );

    let save_error = save_schema_cache_snapshot_impl(
        &state,
        &sqllumen_lib::commands::schema_cache::SaveSchemaCacheSnapshotRequest {
            connection_id: DEFAULT_PROFILE_ID.to_string(),
            snapshot_json: r#"{"databases":[]}"#.to_string(),
        },
    )
    .expect_err("save impl should fail on poisoned mutex");
    assert!(
        save_error.contains("poison"),
        "unexpected poisoned lock error: {save_error}"
    );
}
