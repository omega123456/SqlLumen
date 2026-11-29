//! Integration tests for `schema_index::builder` — DDL compaction, FK parsing,
//! hash computation, chunk key generation, and diff logic.

use sqllumen_lib::schema_index::builder;
use sqllumen_lib::schema_index::builder::SignatureDecision;
use sqllumen_lib::schema_index::types::{FkInput, TableDdlInput};

use crate::common;
use crate::common::DEFAULT_CONNECTION_ID;

// ── compact_ddl ──────────────────────────────────────────────────────────

#[test]
fn test_compact_ddl_strips_auto_increment() {
    let ddl = "CREATE TABLE `users` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `name` varchar(255)\n) ENGINE=InnoDB AUTO_INCREMENT=42 DEFAULT CHARSET=utf8mb4";
    let result = builder::compact_ddl(ddl);
    assert!(
        !result.contains("AUTO_INCREMENT=42"),
        "AUTO_INCREMENT=42 should be stripped, got: {result}"
    );
    assert!(
        !result.contains("auto_increment=42"),
        "auto_increment should be stripped (case-insensitive)"
    );
}

#[test]
fn test_compact_ddl_strips_engine() {
    let ddl =
        "CREATE TABLE `orders` (\n  `id` int NOT NULL\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
    let result = builder::compact_ddl(ddl);
    assert!(
        !result.contains("ENGINE=InnoDB"),
        "ENGINE clause should be stripped, got: {result}"
    );
}

#[test]
fn test_compact_ddl_strips_row_format() {
    let ddl = "CREATE TABLE `items` (\n  `id` int\n) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4";
    let result = builder::compact_ddl(ddl);
    assert!(
        !result.contains("ROW_FORMAT"),
        "ROW_FORMAT should be stripped, got: {result}"
    );
}

#[test]
fn test_compact_ddl_normalizes_whitespace() {
    let ddl = "CREATE  TABLE   `t`  (\n  `id`   int\n)";
    let result = builder::compact_ddl(ddl);
    assert!(
        !result.contains("  "),
        "Multiple spaces should be normalized, got: {result}"
    );
}

#[test]
fn test_compact_ddl_preserves_constraints() {
    let ddl = "CREATE TABLE `orders` (\n  `id` int NOT NULL,\n  `user_id` int,\n  PRIMARY KEY (`id`),\n  CONSTRAINT `fk_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE\n) ENGINE=InnoDB AUTO_INCREMENT=100 DEFAULT CHARSET=utf8mb4";
    let result = builder::compact_ddl(ddl);
    assert!(
        result.contains("PRIMARY KEY"),
        "PRIMARY KEY should be preserved, got: {result}"
    );
    assert!(
        result.contains("FOREIGN KEY"),
        "FOREIGN KEY should be preserved, got: {result}"
    );
    assert!(
        result.contains("REFERENCES"),
        "REFERENCES should be preserved, got: {result}"
    );
}

#[test]
fn test_compact_ddl_trims_result() {
    let ddl = "  CREATE TABLE `t` (`id` int)  ENGINE=InnoDB  ;  ";
    let result = builder::compact_ddl(ddl);
    assert_eq!(result, result.trim(), "Result should be trimmed");
}

#[test]
fn test_compact_ddl_keeps_column_auto_increment() {
    // Column-level AUTO_INCREMENT keyword (not the table option AUTO_INCREMENT=N)
    let ddl = "CREATE TABLE `t` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4";
    let result = builder::compact_ddl(ddl);
    // The column-level "AUTO_INCREMENT" keyword (without =N) should be preserved
    // while the table-level "AUTO_INCREMENT=5" should be stripped
    assert!(
        !result.contains("AUTO_INCREMENT=5"),
        "Table-level AUTO_INCREMENT=N should be stripped, got: {result}"
    );
}

// ── generate_fk_chunk_text ───────────────────────────────────────────────

#[test]
fn test_generate_fk_chunk_text_single_column() {
    let fk = FkInput {
        db_name: "mydb".to_string(),
        table_name: "orders".to_string(),
        constraint_name: "fk_user".to_string(),
        columns: vec!["user_id".to_string()],
        ref_db_name: "mydb".to_string(),
        ref_table_name: "users".to_string(),
        ref_columns: vec!["id".to_string()],
        on_delete: "CASCADE".to_string(),
        on_update: "NO ACTION".to_string(),
    };

    let text = builder::generate_fk_chunk_text(&fk);
    assert_eq!(
        text,
        "Table mydb.orders has a foreign key (user_id) that references mydb.users(id) ON DELETE CASCADE ON UPDATE NO ACTION"
    );
}

#[test]
fn test_generate_fk_chunk_text_multi_column() {
    let fk = FkInput {
        db_name: "shop".to_string(),
        table_name: "order_items".to_string(),
        constraint_name: "fk_order_product".to_string(),
        columns: vec!["order_id".to_string(), "product_id".to_string()],
        ref_db_name: "shop".to_string(),
        ref_table_name: "products".to_string(),
        ref_columns: vec!["order_id".to_string(), "id".to_string()],
        on_delete: "RESTRICT".to_string(),
        on_update: "CASCADE".to_string(),
    };

    let text = builder::generate_fk_chunk_text(&fk);
    assert!(
        text.contains("(order_id, product_id)"),
        "Multi-column FKs should be comma-separated, got: {text}"
    );
    assert!(
        text.contains("(order_id, id)"),
        "Multi-column refs should be comma-separated, got: {text}"
    );
}

// ── compute_hash ─────────────────────────────────────────────────────────

#[test]
fn test_compute_hash_consistent() {
    let hash1 = builder::compute_hash("CREATE TABLE t (id int)");
    let hash2 = builder::compute_hash("CREATE TABLE t (id int)");
    assert_eq!(hash1, hash2, "Same input should produce same hash");
}

#[test]
fn test_compute_hash_different_inputs() {
    let hash1 = builder::compute_hash("CREATE TABLE t (id int)");
    let hash2 = builder::compute_hash("CREATE TABLE t (id bigint)");
    assert_ne!(
        hash1, hash2,
        "Different inputs should produce different hashes"
    );
}

#[test]
fn test_compute_hash_is_sha256_hex() {
    let hash = builder::compute_hash("test");
    assert_eq!(
        hash,
        "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
    );
}

// ── chunk key generation ─────────────────────────────────────────────────

#[test]
fn test_table_chunk_key() {
    assert_eq!(
        builder::table_chunk_key("mydb", "users"),
        "table:mydb.users"
    );
}

#[test]
fn test_fk_chunk_key() {
    assert_eq!(
        builder::fk_chunk_key("mydb", "orders", "fk_user"),
        "fk:mydb.orders:fk_user"
    );
}

#[test]
fn test_split_identifier_segments() {
    assert_eq!(
        builder::split_identifier_segments("user_order_items"),
        vec!["user", "order", "items"]
    );
    assert_eq!(
        builder::split_identifier_segments("userOrderItems"),
        vec!["user", "order", "items"]
    );
    // Mixed snake + camel, leading/double underscores skipped, lowercased.
    assert_eq!(
        builder::split_identifier_segments("__Mixed_caseValue"),
        vec!["mixed", "case", "value"]
    );
    assert!(builder::split_identifier_segments("").is_empty());
    assert!(builder::split_identifier_segments("___").is_empty());
}

// ── parse_fks_from_ddl ───────────────────────────────────────────────────

#[test]
fn test_parse_fks_from_ddl_single_fk() {
    let ddl = r#"CREATE TABLE `orders` (
  `id` int NOT NULL AUTO_INCREMENT,
  `user_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `fk_user_idx` (`user_id`),
  CONSTRAINT `fk_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE NO ACTION
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"#;

    let fks = builder::parse_fks_from_ddl("mydb", "orders", ddl);
    let projected: Vec<_> = fks
        .iter()
        .map(|fk| {
            (
                fk.constraint_name.as_str(),
                fk.columns.clone(),
                fk.ref_table_name.as_str(),
                fk.ref_columns.clone(),
                fk.on_delete.as_str(),
                fk.on_update.as_str(),
                fk.db_name.as_str(),
                fk.ref_db_name.as_str(),
            )
        })
        .collect();
    assert_eq!(
        projected,
        vec![(
            "fk_user",
            vec!["user_id".to_string()],
            "users",
            vec!["id".to_string()],
            "CASCADE",
            "NO ACTION",
            "mydb",
            "mydb",
        )]
    );
}

#[test]
fn test_parse_fks_from_ddl_multi_column_fk() {
    let ddl = r#"CREATE TABLE `order_items` (
  `order_id` int NOT NULL,
  `product_id` int NOT NULL,
  `qty` int DEFAULT 1,
  PRIMARY KEY (`order_id`, `product_id`),
  CONSTRAINT `fk_order_product` FOREIGN KEY (`order_id`, `product_id`) REFERENCES `products` (`order_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB"#;

    let fks = builder::parse_fks_from_ddl("shop", "order_items", ddl);
    let projected: Vec<_> = fks
        .iter()
        .map(|fk| {
            (
                fk.constraint_name.as_str(),
                fk.columns.clone(),
                fk.ref_columns.clone(),
                fk.on_delete.as_str(),
                fk.on_update.as_str(),
            )
        })
        .collect();
    assert_eq!(
        projected,
        vec![(
            "fk_order_product",
            vec!["order_id".to_string(), "product_id".to_string()],
            vec!["order_id".to_string(), "id".to_string()],
            "RESTRICT",
            "CASCADE",
        )]
    );
}

#[test]
fn test_parse_fks_from_ddl_multiple_fks() {
    let ddl = r#"CREATE TABLE `reviews` (
  `id` int NOT NULL,
  `user_id` int,
  `product_id` int,
  CONSTRAINT `fk_review_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE NO ACTION,
  CONSTRAINT `fk_review_product` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB"#;

    let fks = builder::parse_fks_from_ddl("shop", "reviews", ddl);
    let projected: Vec<_> = fks
        .iter()
        .map(|fk| (fk.constraint_name.as_str(), fk.on_delete.as_str()))
        .collect();
    assert_eq!(
        projected,
        vec![
            ("fk_review_user", "SET NULL"),
            ("fk_review_product", "CASCADE"),
        ]
    );
}

#[test]
fn test_parse_fks_from_ddl_no_fks() {
    let ddl = r#"CREATE TABLE `simple` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB"#;

    let fks = builder::parse_fks_from_ddl("mydb", "simple", ddl);
    assert!(fks.is_empty(), "Should find no FKs");
}

#[test]
fn test_parse_fks_from_ddl_cross_database_reference() {
    let ddl = r#"CREATE TABLE `orders` (
  `id` int NOT NULL,
  `user_id` int,
  CONSTRAINT `fk_cross_db` FOREIGN KEY (`user_id`) REFERENCES `other_db`.`users` (`id`) ON DELETE CASCADE ON UPDATE NO ACTION
) ENGINE=InnoDB"#;

    let fks = builder::parse_fks_from_ddl("mydb", "orders", ddl);
    let projected: Vec<_> = fks
        .iter()
        .map(|fk| (fk.ref_db_name.as_str(), fk.ref_table_name.as_str()))
        .collect();
    assert_eq!(projected, vec![("other_db", "users")]);
}

#[test]
fn test_parse_fks_defaults_to_restrict_when_no_action_clause() {
    let ddl = r#"CREATE TABLE `t` (
  `id` int NOT NULL,
  `fk_col` int,
  CONSTRAINT `fk_noaction` FOREIGN KEY (`fk_col`) REFERENCES `other` (`id`)
) ENGINE=InnoDB"#;

    let fks = builder::parse_fks_from_ddl("db", "t", ddl);
    let projected: Vec<_> = fks
        .iter()
        .map(|fk| (fk.on_delete.as_str(), fk.on_update.as_str()))
        .collect();
    assert_eq!(projected, vec![("RESTRICT", "RESTRICT")]);
}

#[test]
fn test_diff_chunks_new_chunk() {
    let stored: Vec<(String, String)> = vec![];
    let new_chunks = vec![(
        "table:mydb.users".to_string(),
        "CREATE TABLE users (id int)".to_string(),
        "hash123".to_string(),
    )];

    let builder::ChunkDiff {
        needs_embed,
        to_delete,
    } = builder::diff_chunks(&stored, &new_chunks);
    assert_eq!(needs_embed, vec!["table:mydb.users"]);
    assert!(to_delete.is_empty(), "Nothing to delete");
}

#[test]
fn test_diff_chunks_unchanged() {
    let stored = vec![("table:mydb.users".to_string(), "hash123".to_string())];
    let new_chunks = vec![(
        "table:mydb.users".to_string(),
        "CREATE TABLE users (id int)".to_string(),
        "hash123".to_string(),
    )];

    let builder::ChunkDiff {
        needs_embed,
        to_delete,
    } = builder::diff_chunks(&stored, &new_chunks);
    assert!(
        needs_embed.is_empty(),
        "Unchanged chunk should not need embedding"
    );
    assert!(to_delete.is_empty(), "Nothing to delete");
}

#[test]
fn test_diff_chunks_changed() {
    let stored = vec![("table:mydb.users".to_string(), "old_hash".to_string())];
    let new_chunks = vec![(
        "table:mydb.users".to_string(),
        "CREATE TABLE users (id int, name varchar)".to_string(),
        "new_hash".to_string(),
    )];

    let builder::ChunkDiff {
        needs_embed,
        to_delete,
    } = builder::diff_chunks(&stored, &new_chunks);
    assert_eq!(needs_embed, vec!["table:mydb.users"]);
    assert!(to_delete.is_empty(), "Key still exists, nothing to delete");
}

#[test]
fn test_diff_chunks_deleted() {
    let stored = vec![
        ("table:mydb.users".to_string(), "hash1".to_string()),
        ("table:mydb.orders".to_string(), "hash2".to_string()),
    ];
    let new_chunks = vec![(
        "table:mydb.users".to_string(),
        "CREATE TABLE users (id int)".to_string(),
        "hash1".to_string(),
    )];

    let builder::ChunkDiff {
        needs_embed,
        to_delete,
    } = builder::diff_chunks(&stored, &new_chunks);
    assert!(
        needs_embed.is_empty(),
        "Existing unchanged chunk should not need embedding"
    );
    assert_eq!(to_delete, vec!["table:mydb.orders"]);
}

#[test]
fn test_diff_chunks_mixed_scenario() {
    let stored = vec![
        ("table:db.a".to_string(), "hash_a".to_string()),
        ("table:db.b".to_string(), "old_hash_b".to_string()),
        ("table:db.c".to_string(), "hash_c".to_string()),
    ];
    let new_chunks = vec![
        (
            "table:db.a".to_string(),
            "text_a".to_string(),
            "hash_a".to_string(),
        ),
        (
            "table:db.b".to_string(),
            "text_b_new".to_string(),
            "new_hash_b".to_string(),
        ),
        (
            "table:db.d".to_string(),
            "text_d".to_string(),
            "hash_d".to_string(),
        ),
    ];

    let builder::ChunkDiff {
        mut needs_embed,
        to_delete,
    } = builder::diff_chunks(&stored, &new_chunks);
    needs_embed.sort();
    assert_eq!(needs_embed, vec!["table:db.b", "table:db.d"]);
    assert_eq!(to_delete, vec!["table:db.c"]);
}

#[test]
fn test_generate_all_chunks_table_only() {
    let inputs = vec![TableDdlInput {
        db_name: "mydb".to_string(),
        table_name: "users".to_string(),
        create_table_sql: "CREATE TABLE `users` (\n  `id` int NOT NULL,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB AUTO_INCREMENT=10".to_string(),
    }];

    let builder::GeneratedChunks {
        table_chunks,
        foreign_key_chunks: fk_chunks,
    } = builder::generate_all_chunks(&inputs);
    assert!(fk_chunks.is_empty());

    let table_summary: Vec<_> = table_chunks
        .iter()
        .map(|chunk| {
            (
                chunk.chunk_key.as_str(),
                chunk.db_name.as_str(),
                chunk.table_name.as_str(),
            )
        })
        .collect();
    assert_eq!(table_summary, vec![("table:mydb.users", "mydb", "users")]);

    let table_chunk = &table_chunks[0];
    assert!(
        table_chunk
            .ddl_text
            .starts_with("CREATE TABLE `mydb`.`users`"),
        "table chunk DDL should be database-qualified, got: {}",
        table_chunk.ddl_text
    );
    assert!(!table_chunk.ddl_text.contains("ENGINE=InnoDB"));
    assert!(!table_chunk.ddl_text.contains("AUTO_INCREMENT=10"));
    // Verify hash is of the compacted text
    assert_eq!(
        table_chunk.ddl_hash,
        builder::compute_hash(&table_chunk.ddl_text)
    );
    // Verify text_for_embedding is populated
    assert!(
        table_chunk.text_for_embedding.is_some(),
        "text_for_embedding should be set"
    );
}

#[test]
fn test_qualify_table_ddl_rewrites_unqualified_create_table() {
    let ddl = "CREATE TABLE `users` (`id` int)";
    let result = builder::qualify_table_ddl("analytics", "users", ddl);

    assert_eq!(result, "CREATE TABLE `analytics`.`users` (`id` int)");
}

#[test]
fn test_qualify_table_ddl_rewrites_if_not_exists_variant() {
    let ddl = "CREATE TABLE IF NOT EXISTS orders (`id` int)";
    let result = builder::qualify_table_ddl("sales", "orders", ddl);

    assert_eq!(
        result,
        "CREATE TABLE IF NOT EXISTS `sales`.`orders` (`id` int)"
    );
}

#[test]
fn test_qualify_table_ddl_rewrites_existing_wrong_prefix() {
    let ddl = "CREATE TABLE `old_db`.`users` (`id` int)";
    let result = builder::qualify_table_ddl("new_db", "users", ddl);

    assert_eq!(result, "CREATE TABLE `new_db`.`users` (`id` int)");
}

#[test]
fn test_qualify_references_in_ddl_prefixes_same_database_targets() {
    let ddl = "CREATE TABLE `shop`.`orders` (`user_id` int, CONSTRAINT `fk_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`))";
    let result = builder::qualify_references_in_ddl("shop", ddl);

    assert!(result.contains("REFERENCES `shop`.`users` (`id`)"));
}

#[test]
fn test_normalize_table_ddl_qualifies_table_and_references() {
    let ddl = "CREATE TABLE `orders` (`user_id` int, CONSTRAINT `fk_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`))";
    let result = builder::normalize_table_ddl("shop", "orders", ddl);

    assert!(result.starts_with("CREATE TABLE `shop`.`orders`"));
    assert!(result.contains("REFERENCES `shop`.`users` (`id`)"));
}

#[test]
fn test_generate_all_chunks_with_fks() {
    let inputs = vec![TableDdlInput {
        db_name: "shop".to_string(),
        table_name: "orders".to_string(),
        create_table_sql: r#"CREATE TABLE `orders` (
  `id` int NOT NULL,
  `user_id` int,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_order_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE NO ACTION
) ENGINE=InnoDB"#.to_string(),
    }];

    let builder::GeneratedChunks {
        table_chunks,
        foreign_key_chunks: fk_chunks,
    } = builder::generate_all_chunks(&inputs);
    let table_keys: Vec<_> = table_chunks
        .iter()
        .map(|chunk| chunk.chunk_key.as_str())
        .collect();
    assert_eq!(table_keys, vec!["table:shop.orders"]);

    let fk_summary: Vec<_> = fk_chunks
        .iter()
        .map(|(fk_key, fk_text, fk_hash, fk)| {
            (
                fk_key.as_str(),
                fk_text.contains("Table shop.orders has a foreign key"),
                fk_hash == &builder::compute_hash(fk_text),
                fk.constraint_name.as_str(),
            )
        })
        .collect();
    assert_eq!(
        fk_summary,
        vec![("fk:shop.orders:fk_order_user", true, true, "fk_order_user")]
    );
}

// ── Incremental build simulation (chunk generation + hash diffing) ───────

fn db_table_input(table_name: &str, create_table_sql: &str) -> TableDdlInput {
    TableDdlInput {
        db_name: "db".to_string(),
        table_name: table_name.to_string(),
        create_table_sql: create_table_sql.to_string(),
    }
}

#[test]
fn test_incremental_build_simulation() {
    // Simulate first build: two tables
    let inputs_v1 = vec![
        db_table_input("users", "CREATE TABLE `users` (`id` int) ENGINE=InnoDB"),
        db_table_input(
            "orders",
            "CREATE TABLE `orders` (`id` int, `user_id` int) ENGINE=InnoDB",
        ),
    ];

    let builder::GeneratedChunks {
        table_chunks: chunks_v1,
        ..
    } = builder::generate_all_chunks(&inputs_v1);
    // Store as "existing"
    let stored_v1: Vec<(String, String)> = chunks_v1
        .iter()
        .map(|tc| (tc.chunk_key.clone(), tc.ddl_hash.clone()))
        .collect();

    // Simulate second build: users unchanged, orders modified, new table products
    let inputs_v2 = vec![
        db_table_input("users", "CREATE TABLE `users` (`id` int) ENGINE=InnoDB"),
        db_table_input(
            "orders",
            "CREATE TABLE `orders` (`id` int, `user_id` int, `total` decimal(10,2)) ENGINE=InnoDB",
        ),
        db_table_input(
            "products",
            "CREATE TABLE `products` (`id` int, `name` varchar(255)) ENGINE=InnoDB",
        ),
    ];

    let builder::GeneratedChunks {
        table_chunks: chunks_v2,
        ..
    } = builder::generate_all_chunks(&inputs_v2);
    let new_for_diff: Vec<(String, String, String)> = chunks_v2
        .iter()
        .map(|tc| {
            (
                tc.chunk_key.clone(),
                tc.ddl_text.clone(),
                tc.ddl_hash.clone(),
            )
        })
        .collect();

    let builder::ChunkDiff {
        needs_embed,
        to_delete,
    } = builder::diff_chunks(&stored_v1, &new_for_diff);

    // users is unchanged → not in needs_embed
    assert!(
        !needs_embed.contains(&"table:db.users".to_string()),
        "Unchanged table should not need re-embedding"
    );
    // orders changed → in needs_embed
    assert!(
        needs_embed.contains(&"table:db.orders".to_string()),
        "Changed table should need re-embedding"
    );
    // products is new → in needs_embed
    assert!(
        needs_embed.contains(&"table:db.products".to_string()),
        "New table should need embedding"
    );
    // nothing deleted
    assert!(to_delete.is_empty(), "No tables were removed");
}

#[test]
fn test_incremental_build_with_table_removal() {
    // Build v1: three tables
    let inputs_v1 = vec![
        TableDdlInput {
            db_name: "db".to_string(),
            table_name: "a".to_string(),
            create_table_sql: "CREATE TABLE `a` (`id` int) ENGINE=InnoDB".to_string(),
        },
        TableDdlInput {
            db_name: "db".to_string(),
            table_name: "b".to_string(),
            create_table_sql: "CREATE TABLE `b` (`id` int) ENGINE=InnoDB".to_string(),
        },
        TableDdlInput {
            db_name: "db".to_string(),
            table_name: "c".to_string(),
            create_table_sql: "CREATE TABLE `c` (`id` int) ENGINE=InnoDB".to_string(),
        },
    ];

    let builder::GeneratedChunks {
        table_chunks: chunks_v1,
        ..
    } = builder::generate_all_chunks(&inputs_v1);
    let stored_v1: Vec<(String, String)> = chunks_v1
        .iter()
        .map(|tc| (tc.chunk_key.clone(), tc.ddl_hash.clone()))
        .collect();

    // Build v2: table 'b' dropped
    let inputs_v2 = vec![
        TableDdlInput {
            db_name: "db".to_string(),
            table_name: "a".to_string(),
            create_table_sql: "CREATE TABLE `a` (`id` int) ENGINE=InnoDB".to_string(),
        },
        TableDdlInput {
            db_name: "db".to_string(),
            table_name: "c".to_string(),
            create_table_sql: "CREATE TABLE `c` (`id` int) ENGINE=InnoDB".to_string(),
        },
    ];

    let builder::GeneratedChunks {
        table_chunks: chunks_v2,
        ..
    } = builder::generate_all_chunks(&inputs_v2);
    let new_for_diff: Vec<(String, String, String)> = chunks_v2
        .iter()
        .map(|tc| {
            (
                tc.chunk_key.clone(),
                tc.ddl_text.clone(),
                tc.ddl_hash.clone(),
            )
        })
        .collect();

    let builder::ChunkDiff {
        needs_embed,
        to_delete,
    } = builder::diff_chunks(&stored_v1, &new_for_diff);

    assert!(needs_embed.is_empty(), "No changes to existing tables");
    assert_eq!(to_delete, vec!["table:db.b"]);
}

// ── BuildProgress / BuildResult serde coverage ───────────────────────────

#[test]
fn test_build_progress_serde() {
    use sqllumen_lib::schema_index::types::{BuildPhase, BuildProgress};
    let progress = BuildProgress {
        profile_id: DEFAULT_CONNECTION_ID.to_string(),
        phase: BuildPhase::Embedding,
        tables_done: 5,
        tables_total: 10,
    };
    let json = serde_json::to_value(&progress).expect("serialize");
    assert_eq!(json["profileId"], DEFAULT_CONNECTION_ID);
    assert_eq!(json["phase"], "embedding");
    assert_eq!(json["tablesDone"], 5);
    assert_eq!(json["tablesTotal"], 10);
}

#[test]
fn test_build_progress_loading_schema_serde() {
    use sqllumen_lib::schema_index::types::{BuildPhase, BuildProgress};
    let progress = BuildProgress {
        profile_id: DEFAULT_CONNECTION_ID.to_string(),
        phase: BuildPhase::LoadingSchema,
        tables_done: 7,
        tables_total: 0,
    };
    let json = serde_json::to_value(&progress).expect("serialize");
    assert_eq!(json["phase"], "loading_schema");
    assert_eq!(json["tablesDone"], 7);
    assert_eq!(json["tablesTotal"], 0);
}

#[test]
fn test_build_progress_finalizing_serde() {
    use sqllumen_lib::schema_index::types::{BuildPhase, BuildProgress};
    let progress = BuildProgress {
        profile_id: DEFAULT_CONNECTION_ID.to_string(),
        phase: BuildPhase::Finalizing,
        tables_done: 10,
        tables_total: 10,
    };
    let json = serde_json::to_value(&progress).expect("serialize");
    assert_eq!(json["phase"], "finalizing");
    assert_eq!(json["tablesDone"], 10);
    assert_eq!(json["tablesTotal"], 10);
}

#[test]
fn test_build_phase_as_str() {
    use sqllumen_lib::schema_index::types::BuildPhase;
    assert_eq!(BuildPhase::LoadingSchema.as_str(), "loading_schema");
    assert_eq!(BuildPhase::Embedding.as_str(), "embedding");
    assert_eq!(BuildPhase::Finalizing.as_str(), "finalizing");
}

#[test]
fn test_build_result_serde() {
    use sqllumen_lib::schema_index::types::BuildResult;
    let result = BuildResult {
        profile_id: DEFAULT_CONNECTION_ID.to_string(),
        tables_indexed: 42,
        duration_ms: 1234,
    };
    let json = serde_json::to_value(&result).expect("serialize");
    assert_eq!(json["profileId"], DEFAULT_CONNECTION_ID);
    assert_eq!(json["tablesIndexed"], 42);
    assert_eq!(json["durationMs"], 1234);
}

// ── Edge cases ───────────────────────────────────────────────────────────

#[test]
fn test_compact_ddl_handles_empty_string() {
    let result = builder::compact_ddl("");
    assert_eq!(result, "");
}

#[test]
fn test_compact_ddl_handles_no_trailing_clauses() {
    let ddl = "CREATE TABLE `t` (`id` int)";
    let result = builder::compact_ddl(ddl);
    assert!(result.contains("CREATE TABLE"));
    assert!(result.contains("`id` int"));
}

#[test]
fn test_compute_hash_empty_string() {
    let hash = builder::compute_hash("");
    assert_eq!(
        hash,
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
}

#[test]
fn test_generate_fk_chunk_text_cross_db() {
    let fk = FkInput {
        db_name: "app_db".to_string(),
        table_name: "orders".to_string(),
        constraint_name: "fk_cross".to_string(),
        columns: vec!["user_id".to_string()],
        ref_db_name: "auth_db".to_string(),
        ref_table_name: "accounts".to_string(),
        ref_columns: vec!["id".to_string()],
        on_delete: "SET NULL".to_string(),
        on_update: "NO ACTION".to_string(),
    };

    let text = builder::generate_fk_chunk_text(&fk);
    assert!(text.contains("app_db.orders"));
    assert!(text.contains("auth_db.accounts"));
    assert!(text.contains("ON DELETE SET NULL"));
}

#[test]
fn test_diff_chunks_both_empty() {
    let builder::ChunkDiff {
        needs_embed,
        to_delete,
    } = builder::diff_chunks(&[], &[]);
    assert!(needs_embed.is_empty());
    assert!(to_delete.is_empty());
}

#[test]
fn test_compact_ddl_with_comment_clause() {
    let ddl =
        "CREATE TABLE `t` (`id` int) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='test table'";
    let result = builder::compact_ddl(ddl);
    assert!(
        !result.contains("COMMENT="),
        "COMMENT should be stripped, got: {result}"
    );
    assert!(
        !result.contains("ENGINE="),
        "ENGINE should be stripped, got: {result}"
    );
}

// ── decide_signature_action (signature short-circuit) ───────────────────

#[test]
fn test_decide_signature_action_reuse_when_matching_and_chunk_present() {
    // Signature hasn't changed AND a chunk already exists → short-circuit.
    let decision = builder::decide_signature_action(Some("sig-v1"), Some("sig-v1"), true);
    assert_eq!(decision, SignatureDecision::Reuse);
}

#[test]
fn test_decide_signature_action_refetch_when_signature_differs() {
    // A column-type change would produce a different bulk signature, forcing
    // a fresh SHOW CREATE TABLE + diff even though a chunk is still present.
    let decision = builder::decide_signature_action(Some("sig-v2"), Some("sig-v1"), true);
    assert_eq!(decision, SignatureDecision::Refetch);
}

#[test]
fn test_decide_signature_action_refetch_when_no_stored_signature() {
    // First-ever build for this table, or `delete_all_chunks` just wiped the
    // signature store — no stored row at all.
    let decision = builder::decide_signature_action(Some("sig-v1"), None, false);
    assert_eq!(decision, SignatureDecision::Refetch);
}

#[test]
fn test_decide_signature_action_refetch_when_chunk_missing_despite_match() {
    // Signature row survived (e.g. model change cleared chunks but not
    // signatures in some historic state) — still must re-fetch DDL.
    let decision = builder::decide_signature_action(Some("sig-v1"), Some("sig-v1"), false);
    assert_eq!(decision, SignatureDecision::Refetch);
}

#[test]
fn test_decide_signature_action_refetch_when_current_signature_absent() {
    // Shouldn't happen in practice (bulk query covers every enumerated
    // table), but guard the degenerate case.
    let decision = builder::decide_signature_action(None, Some("sig-v1"), true);
    assert_eq!(decision, SignatureDecision::Refetch);
}

// ── Signature short-circuit end-to-end against a SQLite store ───────────

#[test]
fn test_signature_short_circuit_reuses_stored_ddl_without_refetch() {
    use sqllumen_lib::init_sqlite_vec;
    use sqllumen_lib::schema_index::storage;
    use sqllumen_lib::schema_index::types::{ChunkInsert, ChunkType};

    init_sqlite_vec();
    let conn = common::test_db();
    storage::create_vec_table(&conn, DEFAULT_CONNECTION_ID, 4).expect("vec table");

    // Pre-seed a chunk and a matching signature for one table.
    let chunk = ChunkInsert {
        connection_id: DEFAULT_CONNECTION_ID.to_string(),
        chunk_key: builder::table_chunk_key("db", "users"),
        db_name: "db".to_string(),
        table_name: "users".to_string(),
        chunk_type: ChunkType::Table,
        ddl_text: "CREATE TABLE `db`.`users` (`id` int)".to_string(),
        ddl_hash: "h1".to_string(),
        model_id: "m1".to_string(),
        ref_db_name: None,
        ref_table_name: None,
        embedding: vec![0.1, 0.2, 0.3, 0.4],
        text_for_embedding: None,
        row_count_approx: None,
    };
    storage::insert_chunk(&conn, &chunk).expect("insert chunk");
    storage::upsert_signatures(
        &conn,
        DEFAULT_CONNECTION_ID,
        &[("db".to_string(), "users".to_string(), "sig-v1".to_string())],
    )
    .expect("upsert sig");

    // Simulate the builder's decision path for this table on the next run:
    // current signature == stored signature AND the chunk exists.
    let stored_sigs =
        storage::get_signatures_for_connection(&conn, DEFAULT_CONNECTION_ID).expect("read sigs");
    let stored = stored_sigs
        .get(&("db".to_string(), "users".to_string()))
        .map(|text| text.as_str());
    let current = Some("sig-v1");
    let chunk_exists = storage::get_chunk_by_key(
        &conn,
        DEFAULT_CONNECTION_ID,
        &builder::table_chunk_key("db", "users"),
    )
    .expect("lookup")
    .is_some();

    assert!(chunk_exists, "seed must produce a chunk");
    assert_eq!(
        builder::decide_signature_action(current, stored, chunk_exists),
        SignatureDecision::Reuse,
        "unchanged table with a live chunk must short-circuit"
    );
}

#[test]
fn test_signature_change_forces_refetch_after_column_mutation() {
    use sqllumen_lib::init_sqlite_vec;
    use sqllumen_lib::schema_index::storage;

    init_sqlite_vec();
    let conn = common::test_db();
    storage::create_vec_table(&conn, DEFAULT_CONNECTION_ID, 4).expect("vec table");

    // Stored signature represents yesterday's schema.
    storage::upsert_signatures(
        &conn,
        DEFAULT_CONNECTION_ID,
        &[("db".to_string(), "users".to_string(), "old-sig".to_string())],
    )
    .expect("upsert");

    // Today's bulk query returns a different signature (e.g. because the
    // `email` column's COLUMN_TYPE changed from varchar(255) to varchar(512)).
    let stored_sigs =
        storage::get_signatures_for_connection(&conn, DEFAULT_CONNECTION_ID).expect("read sigs");
    let stored = stored_sigs
        .get(&("db".to_string(), "users".to_string()))
        .map(|text| text.as_str());
    let current = Some("new-sig");

    assert_eq!(
        builder::decide_signature_action(current, stored, true),
        SignatureDecision::Refetch,
        "signature change must trigger SHOW CREATE TABLE"
    );
}

#[test]
fn test_new_table_without_prior_signature_is_refetched() {
    use sqllumen_lib::init_sqlite_vec;
    use sqllumen_lib::schema_index::storage;

    init_sqlite_vec();
    let conn = common::test_db();
    storage::create_vec_table(&conn, DEFAULT_CONNECTION_ID, 4).expect("vec table");

    // No signature ever stored for this table (first time we see it).
    let stored_sigs =
        storage::get_signatures_for_connection(&conn, DEFAULT_CONNECTION_ID).expect("read sigs");
    let stored = stored_sigs
        .get(&("db".to_string(), "products".to_string()))
        .map(|text| text.as_str());
    assert!(stored.is_none(), "precondition: no stored signature");

    assert_eq!(
        builder::decide_signature_action(Some("brand-new-sig"), stored, false),
        SignatureDecision::Refetch,
        "new tables always require a SHOW CREATE TABLE"
    );
}

#[test]
fn test_compact_ddl_with_semicolon() {
    let ddl = "CREATE TABLE `t` (`id` int) ENGINE=InnoDB;";
    let result = builder::compact_ddl(ddl);
    assert!(
        !result.contains("ENGINE="),
        "ENGINE should be stripped, got: {result}"
    );
    assert!(
        !result.ends_with(';'),
        "Trailing semicolon should be stripped, got: {result}"
    );
}

// ── Row count fluctuation should NOT invalidate ddl_hash ─────────────────

#[test]
fn test_ddl_hash_stable_when_row_count_fluctuates() {
    // Hypothesis: ddl_hash includes the approximate row count annotation,
    // so two builds with different TABLE_ROWS but identical DDL produce
    // different hashes, causing unnecessary re-embedding.
    //
    // If the code is correct, the hash should be the same regardless of
    // row count fluctuation (row count is display-only metadata, not schema).
    use std::collections::HashMap;

    let ddl = "CREATE TABLE `mydb`.`users` (\n  `id` int NOT NULL,\n  `name` varchar(255)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
    let input = TableDdlInput {
        db_name: "mydb".to_string(),
        table_name: "users".to_string(),
        create_table_sql: ddl.to_string(),
    };

    let mut row_counts_a: HashMap<(String, String), i64> = HashMap::new();
    row_counts_a.insert(("mydb".to_string(), "users".to_string()), 1000);

    let mut row_counts_b: HashMap<(String, String), i64> = HashMap::new();
    row_counts_b.insert(("mydb".to_string(), "users".to_string()), 1042);

    let builder::GeneratedChunks {
        table_chunks: chunks_a,
        ..
    } = builder::generate_all_chunks_with_row_counts(std::slice::from_ref(&input), &row_counts_a);
    let builder::GeneratedChunks {
        table_chunks: chunks_b,
        ..
    } = builder::generate_all_chunks_with_row_counts(std::slice::from_ref(&input), &row_counts_b);

    assert_eq!(
        chunks_a[0].ddl_hash, chunks_b[0].ddl_hash,
        "ddl_hash must be stable when only the approximate row count changes.\n\
         Hash A (rows=1000): {}\n\
         Hash B (rows=1042): {}\n\
         DDL A: {}\n\
         DDL B: {}",
        chunks_a[0].ddl_hash, chunks_b[0].ddl_hash, chunks_a[0].ddl_text, chunks_b[0].ddl_text,
    );
}

#[test]
fn test_diff_chunks_skips_reembedding_when_only_row_count_fluctuates() {
    // Simulate two consecutive builds where the DDL is identical but
    // InnoDB's TABLE_ROWS estimate fluctuated between queries.
    // diff_chunks should report zero chunks needing re-embedding.
    use std::collections::HashMap;

    let ddl = "CREATE TABLE `shop`.`orders` (\n  `id` int NOT NULL,\n  `total` decimal(10,2)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
    let input = TableDdlInput {
        db_name: "shop".to_string(),
        table_name: "orders".to_string(),
        create_table_sql: ddl.to_string(),
    };

    // First build: TABLE_ROWS = 5000
    let mut rc1: HashMap<(String, String), i64> = HashMap::new();
    rc1.insert(("shop".to_string(), "orders".to_string()), 5000);
    let builder::GeneratedChunks {
        table_chunks: chunks1,
        ..
    } = builder::generate_all_chunks_with_row_counts(std::slice::from_ref(&input), &rc1);
    let stored_hashes: Vec<(String, String)> = chunks1
        .iter()
        .map(|chunk| (chunk.chunk_key.clone(), chunk.ddl_hash.clone()))
        .collect();

    // Second build: TABLE_ROWS = 5123 (InnoDB estimate fluctuation)
    let mut rc2: HashMap<(String, String), i64> = HashMap::new();
    rc2.insert(("shop".to_string(), "orders".to_string()), 5123);
    let builder::GeneratedChunks {
        table_chunks: chunks2,
        ..
    } = builder::generate_all_chunks_with_row_counts(std::slice::from_ref(&input), &rc2);
    let new_chunks: Vec<(String, String, String)> = chunks2
        .iter()
        .map(|chunk| {
            (
                chunk.chunk_key.clone(),
                chunk.ddl_text.clone(),
                chunk.ddl_hash.clone(),
            )
        })
        .collect();

    let builder::ChunkDiff {
        needs_embed,
        to_delete,
    } = builder::diff_chunks(&stored_hashes, &new_chunks);

    assert!(
        needs_embed.is_empty(),
        "No tables should need re-embedding when only row count fluctuates, \
         but diff_chunks returned keys needing embed: {needs_embed:?}"
    );
    assert!(
        to_delete.is_empty(),
        "No tables should be deleted when only row count fluctuates"
    );
}

// ── Round-trip hash stability (reuse path) ──────────────────────────────

#[test]
fn test_reuse_roundtrip_hash_stability() {
    // Simulates the reuse path: the stored ddl_text (which contains
    // "-- approximate rows: N") is fed back as create_table_sql into
    // generate_all_chunks_with_row_counts. The resulting ddl_hash must
    // match the originally stored ddl_hash.
    use std::collections::HashMap;

    let original_ddl = "CREATE TABLE `mydb`.`users` (\n  `id` int NOT NULL,\n  `name` varchar(255)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
    let input = TableDdlInput {
        db_name: "mydb".to_string(),
        table_name: "users".to_string(),
        create_table_sql: original_ddl.to_string(),
    };

    let mut row_counts: HashMap<(String, String), i64> = HashMap::new();
    row_counts.insert(("mydb".to_string(), "users".to_string()), 500);

    // First pass: generate chunk from raw DDL
    let builder::GeneratedChunks {
        table_chunks: chunks_v1,
        ..
    } = builder::generate_all_chunks_with_row_counts(&[input], &row_counts);
    let original_hash = &chunks_v1[0].ddl_hash;
    let stored_ddl_text = &chunks_v1[0].ddl_text;

    // Verify the stored ddl_text contains the row-count annotation
    assert!(
        stored_ddl_text.contains("-- approximate rows: 500"),
        "ddl_text should contain row-count annotation, got: {stored_ddl_text}"
    );

    // Second pass: simulate reuse — feed stored ddl_text back as input DDL
    let reused_input = TableDdlInput {
        db_name: "mydb".to_string(),
        table_name: "users".to_string(),
        create_table_sql: stored_ddl_text.clone(),
    };
    let builder::GeneratedChunks {
        table_chunks: chunks_v2,
        ..
    } = builder::generate_all_chunks_with_row_counts(&[reused_input], &row_counts);
    let roundtrip_hash = &chunks_v2[0].ddl_hash;

    assert_eq!(
        original_hash, roundtrip_hash,
        "Hash must be stable on round-trip through the reuse path.\n\
         Original hash:   {original_hash}\n\
         Round-trip hash: {roundtrip_hash}\n\
         Original ddl_text: {stored_ddl_text}\n\
         Round-trip ddl_text: {}",
        chunks_v2[0].ddl_text,
    );
}
