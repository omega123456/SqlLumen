//! Integration tests for `RetrievalHints` serde round-trip and hint-based
//! score boosting in the extended search pipeline.

use sqllumen_lib::schema_index::search::{RetrievalHints, TableHint, TableRef};

const RECENT_WEIGHT: f64 = 0.9;
const ACCEPTED_WEIGHT: f64 = 0.5;
const WEIGHT_TOLERANCE: f64 = 1e-6;

#[test]
fn retrieval_hints_serde_round_trip() {
    let hints = RetrievalHints {
        recent_tables: vec![TableHint {
            db_name: "db1".to_string(),
            table_name: "users".to_string(),
            weight: RECENT_WEIGHT,
        }],
        editor_tables: vec![TableRef {
            db_name: "db1".to_string(),
            table_name: "orders".to_string(),
        }],
        accepted_tables: vec![TableHint {
            db_name: "db1".to_string(),
            table_name: "products".to_string(),
            weight: ACCEPTED_WEIGHT,
        }],
    };

    let json = serde_json::to_string(&hints).expect("serialize");
    let parsed: RetrievalHints = serde_json::from_str(&json).expect("deserialize");

    let recent: Vec<_> = parsed
        .recent_tables
        .iter()
        .map(|hint| {
            (
                hint.db_name.as_str(),
                hint.table_name.as_str(),
                (hint.weight - RECENT_WEIGHT).abs() < WEIGHT_TOLERANCE,
            )
        })
        .collect();
    assert_eq!(recent, vec![("db1", "users", true)]);

    let editor: Vec<_> = parsed
        .editor_tables
        .iter()
        .map(|table| (table.db_name.as_str(), table.table_name.as_str()))
        .collect();
    assert_eq!(editor, vec![("db1", "orders")]);

    let accepted: Vec<_> = parsed
        .accepted_tables
        .iter()
        .map(|hint| (hint.db_name.as_str(), hint.table_name.as_str(), hint.weight))
        .collect();
    assert_eq!(accepted, vec![("db1", "products", ACCEPTED_WEIGHT)]);
}

#[test]
fn retrieval_hints_default_is_empty() {
    let hints = RetrievalHints::default();
    assert!(hints.recent_tables.is_empty());
    assert!(hints.editor_tables.is_empty());
    assert!(hints.accepted_tables.is_empty());
}

#[test]
fn retrieval_hints_deserialize_from_camel_case() {
    let json = r#"{"recentTables":[{"dbName":"db","tableName":"t","weight":1.0}],"editorTables":[],"acceptedTables":[]}"#;
    let parsed: RetrievalHints = serde_json::from_str(json).expect("deserialize camelCase");
    let recent: Vec<_> = parsed
        .recent_tables
        .iter()
        .map(|hint| (hint.db_name.as_str(), hint.table_name.as_str(), hint.weight))
        .collect();
    assert_eq!(recent, vec![("db", "t", 1.0)]);
    assert!(parsed.editor_tables.is_empty());
    assert!(parsed.accepted_tables.is_empty());
}

#[test]
fn retrieval_hints_deserialize_missing_fields_uses_defaults() {
    let json = r#"{}"#;
    let parsed: RetrievalHints = serde_json::from_str(json).expect("deserialize empty");
    assert!(parsed.recent_tables.is_empty());
    assert!(parsed.editor_tables.is_empty());
    assert!(parsed.accepted_tables.is_empty());
}
