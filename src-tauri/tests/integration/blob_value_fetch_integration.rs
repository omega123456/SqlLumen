//! Integration tests for `fetch_blob_value_impl` against the in-process MySQL mock.

#[cfg(not(coverage))]
mod fetch_blob_value_against_mock {
    use crate::common::blob_step_helpers::{
        byte_length_cell, byte_length_u64, connect_mock_pool, len_step, val_step,
    };
    use crate::common::mock_mysql_server::{MockCell, MockMySqlServer};
    use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
    use serde_json::json;
    use sqllumen_lib::mysql::table_data::{BLOB_FETCH_CAP, fetch_blob_value_impl};

    const LEN_SQL: &str =
        "SELECT OCTET_LENGTH(`photo`) AS `len` FROM `app_db`.`assets` WHERE `id` = ? LIMIT 1";
    const VAL_SQL: &str = "SELECT `photo` AS `val` FROM `app_db`.`assets` WHERE `id` = ? LIMIT 1";

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn fetches_bytes_as_base64_for_known_row() {
        let raw: &'static [u8] = b"\x89PNG\r\n\x1a\nhello-blob";
        let server = MockMySqlServer::start_script(vec![
            len_step(LEN_SQL, byte_length_cell(raw.len())),
            val_step(VAL_SQL, MockCell::Bytes(raw)),
        ])
        .await;
        let pool = connect_mock_pool(&server).await;

        let resp = fetch_blob_value_impl(
            &pool,
            &sqllumen_lib::mysql::table_data::FetchBlobValueRequest {
                connection_id: String::new(),
                database: "app_db".to_string(),
                table: "assets".to_string(),
                column: "photo".to_string(),
                primary_key_pairs: vec![("id".to_string(), json!(7))],
            },
        )
        .await
        .expect("fetch should succeed");

        pool.disconnect().await.expect("mock pool disconnects");

        assert_eq!(resp.base64, Some(B64.encode(raw)));
        assert_eq!(resp.byte_length, byte_length_u64(raw.len()));
        assert!(!resp.too_large);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn returns_null_base64_for_null_cell() {
        let server = MockMySqlServer::start_script(vec![len_step(LEN_SQL, MockCell::Null)]).await;
        let pool = connect_mock_pool(&server).await;

        let resp = fetch_blob_value_impl(
            &pool,
            &sqllumen_lib::mysql::table_data::FetchBlobValueRequest {
                connection_id: String::new(),
                database: "app_db".to_string(),
                table: "assets".to_string(),
                column: "photo".to_string(),
                primary_key_pairs: vec![("id".to_string(), json!(7))],
            },
        )
        .await
        .expect("fetch should succeed");

        pool.disconnect().await.expect("mock pool disconnects");

        assert_eq!(resp.base64, None);
        assert_eq!(resp.byte_length, 0);
        assert!(!resp.too_large);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn flags_too_large_without_transporting_bytes() {
        // Length exceeds the cap: only the length query runs; bytes are never fetched.
        let over_cap = BLOB_FETCH_CAP + 1;
        let server =
            MockMySqlServer::start_script(vec![len_step(LEN_SQL, byte_length_cell(over_cap))])
                .await;
        let pool = connect_mock_pool(&server).await;

        let resp = fetch_blob_value_impl(
            &pool,
            &sqllumen_lib::mysql::table_data::FetchBlobValueRequest {
                connection_id: String::new(),
                database: "app_db".to_string(),
                table: "assets".to_string(),
                column: "photo".to_string(),
                primary_key_pairs: vec![("id".to_string(), json!(7))],
            },
        )
        .await
        .expect("fetch should succeed");

        pool.disconnect().await.expect("mock pool disconnects");

        assert!(resp.too_large);
        assert_eq!(resp.base64, None);
        assert_eq!(resp.byte_length, byte_length_u64(over_cap));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn at_cap_boundary_still_returns_bytes() {
        // Exactly at the cap is allowed (cap is an exclusive upper bound check).
        let raw: &'static [u8] = b"boundary";
        let server = MockMySqlServer::start_script(vec![
            len_step(LEN_SQL, byte_length_cell(BLOB_FETCH_CAP)),
            val_step(VAL_SQL, MockCell::Bytes(raw)),
        ])
        .await;
        let pool = connect_mock_pool(&server).await;

        let resp = fetch_blob_value_impl(
            &pool,
            &sqllumen_lib::mysql::table_data::FetchBlobValueRequest {
                connection_id: String::new(),
                database: "app_db".to_string(),
                table: "assets".to_string(),
                column: "photo".to_string(),
                primary_key_pairs: vec![("id".to_string(), json!(7))],
            },
        )
        .await
        .expect("fetch should succeed");

        pool.disconnect().await.expect("mock pool disconnects");

        assert!(!resp.too_large);
        assert_eq!(resp.base64, Some(B64.encode(raw)));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn empty_pk_pairs_is_rejected() {
        let server = MockMySqlServer::start_script(vec![len_step(LEN_SQL, MockCell::Null)]).await;
        let pool = connect_mock_pool(&server).await;

        let err = fetch_blob_value_impl(
            &pool,
            &sqllumen_lib::mysql::table_data::FetchBlobValueRequest {
                connection_id: String::new(),
                database: "app_db".to_string(),
                table: "assets".to_string(),
                column: "photo".to_string(),
                primary_key_pairs: vec![],
            },
        )
        .await
        .expect_err("empty pk pairs should error");

        pool.disconnect().await.expect("mock pool disconnects");

        assert!(err.to_lowercase().contains("primary key"));
    }
}

mod blob_file_bytes_integration {
    use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
    use sqllumen_lib::mysql::table_data::{
        BLOB_FETCH_CAP, read_file_bytes_impl, write_file_bytes_impl,
    };

    fn temp_path(name: &str) -> std::path::PathBuf {
        let mut path = std::env::temp_dir();
        path.push(format!(
            "sqllumen-blob-bytes-{}-{}-{name}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        path
    }

    #[test]
    fn write_then_read_round_trips_arbitrary_binary() {
        let raw = b"\x89PNG\r\n\x1a\n\x00\x01\x02\xff\xfe";
        let path = temp_path("roundtrip.bin");
        let path_str = path.to_string_lossy().to_string();

        write_file_bytes_impl(&path_str, &B64.encode(raw)).expect("write should succeed");

        let on_disk = std::fs::read(&path).expect("file should exist");
        assert_eq!(on_disk, raw, "bytes must be written byte-for-byte");

        let read_b64 = read_file_bytes_impl(&path_str).expect("read should succeed");
        assert_eq!(B64.decode(read_b64).unwrap(), raw);

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn read_rejects_files_over_the_cap() {
        let path = temp_path("toobig.bin");
        let path_str = path.to_string_lossy().to_string();
        // One byte over the cap.
        let big = vec![0u8; BLOB_FETCH_CAP + 1];
        std::fs::write(&path, &big).expect("setup write should succeed");

        let err = read_file_bytes_impl(&path_str).expect_err("over-cap read should error");
        assert!(
            err.contains("10 MB"),
            "error should mention the limit: {err}"
        );

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn write_rejects_invalid_base64() {
        let path = temp_path("invalid.bin");
        let path_str = path.to_string_lossy().to_string();
        let err = write_file_bytes_impl(&path_str, "###not base64###")
            .expect_err("invalid base64 should error");
        assert!(err.to_lowercase().contains("base64"));
    }

    #[test]
    fn read_missing_file_errors() {
        let path = temp_path("does-not-exist.bin");
        let err =
            read_file_bytes_impl(&path.to_string_lossy()).expect_err("missing file should error");
        assert!(err.to_lowercase().contains("metadata") || err.to_lowercase().contains("read"));
    }

    #[test]
    fn command_wrappers_round_trip_through_impls() {
        use sqllumen_lib::commands::table_data::{read_file_bytes, write_file_bytes};
        let raw = b"\x00\x01\x02wrapper\xff";
        let path = temp_path("wrapper.bin");
        let path_str = path.to_string_lossy().to_string();

        let request = sqllumen_lib::mysql::table_data::WriteFileBytesRequest {
            path: path_str.clone(),
            base64: B64.encode(raw),
        };
        write_file_bytes(request).expect("wrapper write should succeed");
        let read_b64 = read_file_bytes(path_str).expect("wrapper read should succeed");
        assert_eq!(B64.decode(read_b64).unwrap(), raw);

        let _ = std::fs::remove_file(&path);
    }
}
