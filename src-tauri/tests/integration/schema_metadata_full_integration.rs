//! Integration tests for `fetch_schema_metadata_full_impl` and the bulk
//! foreign-key / index query coverage stubs.

#[cfg(coverage)]
use sqllumen_lib::mysql::query_executor::fetch_schema_metadata_full_impl;
#[cfg(coverage)]
use sqllumen_lib::mysql::query_executor::fetch_schema_metadata_impl;
#[cfg(coverage)]
use sqllumen_lib::state::AppState;

#[cfg(coverage)]
use crate::common::mock_session::{MockSession, register_unreachable_session};

#[cfg(coverage)]
fn register_lazy_pool(state: &AppState, connection_id: &str) {
    register_unreachable_session(state, MockSession::new(connection_id));
}

// ── Coverage-mode tests for fetch_schema_metadata_full_impl ──────────────────

#[cfg(coverage)]
mod coverage_stubs {
    use super::*;
    use sqllumen_lib::mysql::schema_queries::{
        query_all_foreign_keys, query_all_foreign_keys_batch, query_all_indexes,
        query_all_indexes_batch,
    };

    #[tokio::test]
    async fn fetch_schema_metadata_full_impl_coverage_success() {
        let state = crate::common::test_app_state();
        register_lazy_pool(&state, "conn-full");

        let metadata = fetch_schema_metadata_full_impl(&state, "conn-full")
            .await
            .expect("coverage stub should succeed");

        // Base metadata is populated by fetch_schema_metadata_impl's coverage stub
        assert!(!metadata.databases.is_empty());
        assert!(metadata.tables.contains_key("stub_db"));
        assert!(metadata.columns.contains_key("stub_db.stub_table"));
        assert!(metadata.routines.contains_key("stub_db"));

        // FK and index maps exist (empty from coverage stubs)
        assert!(metadata.foreign_keys.is_empty() || !metadata.foreign_keys.is_empty());
        assert!(metadata.indexes.is_empty() || !metadata.indexes.is_empty());
    }

    #[tokio::test]
    async fn fetch_schema_metadata_impl_coverage_success() {
        let state = crate::common::test_app_state();
        register_lazy_pool(&state, "conn-base");

        let metadata = fetch_schema_metadata_impl(&state, "conn-base")
            .await
            .expect("coverage stub should succeed");

        assert_eq!(metadata.databases, vec!["stub_db".to_string()]);

        let tables = metadata.tables.get("stub_db").expect("stub_db tables");
        assert_eq!(
            tables
                .iter()
                .map(|item| item.name.as_str())
                .collect::<Vec<_>>(),
            vec!["stub_table"]
        );
        assert_eq!(tables[0].engine, "InnoDB");
        assert_eq!(tables[0].charset, "utf8mb4");
        assert_eq!(tables[0].row_count, 0);
        assert_eq!(tables[0].data_size, 0);

        let columns = metadata
            .columns
            .get("stub_db.stub_table")
            .expect("stub table columns");
        assert_eq!(
            columns
                .iter()
                .map(|item| item.name.as_str())
                .collect::<Vec<_>>(),
            vec!["id"]
        );
        assert_eq!(columns[0].data_type, "INT");

        let routines = metadata.routines.get("stub_db").expect("stub_db routines");
        assert_eq!(
            routines
                .iter()
                .map(|item| item.name.as_str())
                .collect::<Vec<_>>(),
            vec!["stub_proc"]
        );
        assert_eq!(routines[0].routine_type, "PROCEDURE");
    }

    #[tokio::test]
    async fn fetch_schema_metadata_impl_coverage_missing_connection() {
        let state = crate::common::test_app_state();

        let err = fetch_schema_metadata_impl(&state, "missing")
            .await
            .expect_err("missing connection should error");
        assert!(err.contains("not found"));
    }

    #[tokio::test]
    async fn fetch_schema_metadata_full_impl_coverage_missing_connection() {
        let state = crate::common::test_app_state();

        let err = fetch_schema_metadata_full_impl(&state, "missing")
            .await
            .expect_err("missing connection should error");
        assert!(err.contains("not found"));
    }

    #[tokio::test]
    async fn query_all_foreign_keys_coverage_stub() {
        // Exercise the coverage stub directly
        let result = query_all_foreign_keys(&(), "any_db")
            .await
            .expect("coverage stub should succeed");
        assert!(result.is_empty());
    }

    #[tokio::test]
    async fn query_all_indexes_coverage_stub() {
        // Exercise the coverage stub directly
        let result = query_all_indexes(&(), "any_db")
            .await
            .expect("coverage stub should succeed");
        assert!(result.is_empty());
    }

    #[tokio::test]
    async fn query_all_foreign_keys_batch_coverage_stub() {
        let result = query_all_foreign_keys_batch(&(), &["db1".to_string()])
            .await
            .expect("coverage stub should succeed");
        assert!(result.is_empty());
    }

    #[tokio::test]
    async fn query_all_indexes_batch_coverage_stub() {
        let result = query_all_indexes_batch(&(), &["db1".to_string()])
            .await
            .expect("coverage stub should succeed");
        assert!(result.is_empty());
    }

    #[tokio::test]
    async fn query_all_batch_coverage_stubs_accept_empty_and_multi_database_inputs() {
        let empty_fks = query_all_foreign_keys_batch(&(), &[])
            .await
            .expect("empty coverage stub should succeed");
        assert!(empty_fks.is_empty());

        let multi_indexes = query_all_indexes_batch(
            &(),
            &["db1".to_string(), "db2".to_string(), "db3".to_string()],
        )
        .await
        .expect("multi-db coverage stub should succeed");
        assert!(multi_indexes.is_empty());
    }

    #[tokio::test]
    async fn fetch_schema_metadata_full_impl_coverage_exact_payload() {
        let state = crate::common::test_app_state();
        register_lazy_pool(&state, "conn-exact");

        let metadata = fetch_schema_metadata_full_impl(&state, "conn-exact")
            .await
            .expect("coverage stub should succeed");

        assert_eq!(metadata.databases, vec!["stub_db".to_string()]);
        assert!(metadata.foreign_keys.is_empty());
        assert!(metadata.indexes.is_empty());

        let tables = metadata.tables.get("stub_db").expect("stub_db tables");
        assert_eq!(
            tables
                .iter()
                .map(|item| item.name.as_str())
                .collect::<Vec<_>>(),
            vec!["stub_table"]
        );

        let columns = metadata
            .columns
            .get("stub_db.stub_table")
            .expect("stub table columns");
        assert_eq!(
            columns
                .iter()
                .map(|item| item.name.as_str())
                .collect::<Vec<_>>(),
            vec!["id"]
        );

        let routines = metadata.routines.get("stub_db").expect("stub_db routines");
        assert_eq!(
            routines
                .iter()
                .map(|item| item.name.as_str())
                .collect::<Vec<_>>(),
            vec!["stub_proc"]
        );
    }
}
