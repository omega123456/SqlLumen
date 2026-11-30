//! serde's `rc` feature must serialize `Arc` rows exactly like plain `Vec` rows, in JSON and MessagePack.

use std::sync::Arc;

use serde_json::{Value, json};

fn sample_rows() -> Vec<Vec<Value>> {
    vec![
        vec![
            json!(1),
            json!("alice"),
            json!(true),
            json!(1.25),
            Value::Null,
        ],
        vec![
            json!(-42),
            json!("bob"),
            json!(false),
            json!(0.0),
            json!("not-null"),
        ],
        vec![
            json!(9_223_372_036_854_775_807i64),
            json!(""),
            json!(true),
            json!(1.5e-10),
            Value::Null,
        ],
    ]
}

#[test]
fn arc_json_serialization_matches_plain_vec() {
    let rows = sample_rows();
    let arc_rows = Arc::new(rows.clone());

    let plain_value = serde_json::to_value(&rows).expect("serialize plain Vec");
    let arc_value = serde_json::to_value(&arc_rows).expect("serialize Arc");

    assert_eq!(
        arc_value, plain_value,
        "Arc<rows> JSON must be identical to plain Vec JSON"
    );

    let expected_json = Value::Array(rows.into_iter().map(Value::Array).collect());
    assert_eq!(
        plain_value, expected_json,
        "rows JSON should preserve the array-of-arrays shape"
    );
}

#[test]
fn arc_msgpack_roundtrip_reproduces_rows_exactly() {
    let rows = sample_rows();
    let arc_rows = Arc::new(rows.clone());

    let bytes = rmp_serde::to_vec_named(&arc_rows).expect("msgpack serialize Arc");
    let decoded: Arc<Vec<Vec<Value>>> =
        rmp_serde::from_slice(&bytes).expect("msgpack deserialize into Arc");

    assert_eq!(
        *decoded, rows,
        "Arc msgpack round-trip must reproduce rows exactly"
    );
}

#[test]
fn arc_and_plain_vec_msgpack_bytes_are_identical() {
    let rows = sample_rows();
    let arc_rows = Arc::new(rows.clone());

    let plain_bytes = rmp_serde::to_vec_named(&rows).expect("msgpack serialize plain Vec");
    let arc_bytes = rmp_serde::to_vec_named(&arc_rows).expect("msgpack serialize Arc");

    assert_eq!(
        arc_bytes, plain_bytes,
        "Arc<rows> MessagePack bytes must be identical to plain Vec bytes"
    );
}

#[test]
fn wire_cross_compatibility_both_directions() {
    let rows = sample_rows();

    let plain_json = serde_json::to_vec(&rows).expect("json serialize plain Vec");
    let arc_from_plain: Arc<Vec<Vec<Value>>> =
        serde_json::from_slice(&plain_json).expect("json deserialize plain into Arc");
    assert_eq!(*arc_from_plain, rows, "JSON plain -> Arc must match");

    let arc_rows = Arc::new(rows.clone());
    let arc_json = serde_json::to_vec(&arc_rows).expect("json serialize Arc");
    let plain_from_arc: Vec<Vec<Value>> =
        serde_json::from_slice(&arc_json).expect("json deserialize Arc into plain");
    assert_eq!(plain_from_arc, rows, "JSON Arc -> plain must match");

    let plain_mp = rmp_serde::to_vec_named(&rows).expect("msgpack serialize plain Vec");
    let arc_from_plain_mp: Arc<Vec<Vec<Value>>> =
        rmp_serde::from_slice(&plain_mp).expect("msgpack deserialize plain into Arc");
    assert_eq!(
        *arc_from_plain_mp, rows,
        "MessagePack plain -> Arc must match"
    );

    let arc_mp = rmp_serde::to_vec_named(&arc_rows).expect("msgpack serialize Arc");
    let plain_from_arc_mp: Vec<Vec<Value>> =
        rmp_serde::from_slice(&arc_mp).expect("msgpack deserialize Arc into plain");
    assert_eq!(
        plain_from_arc_mp, rows,
        "MessagePack Arc -> plain must match"
    );
}

fn sample_shared_rows() -> sqllumen_lib::mysql::query_executor::SharedRows {
    crate::common::shared_rows(sample_rows())
}

#[test]
fn shared_row_json_and_msgpack_bytes_match_plain_vec() {
    let rows = sample_rows();
    let shared = sample_shared_rows();

    assert_eq!(
        serde_json::to_vec(&shared).expect("json serialize shared rows"),
        serde_json::to_vec(&rows).expect("json serialize plain Vec"),
        "SharedRows JSON bytes must equal plain Vec JSON bytes"
    );
    assert_eq!(
        rmp_serde::to_vec_named(&shared).expect("msgpack serialize shared rows"),
        rmp_serde::to_vec_named(&rows).expect("msgpack serialize plain Vec"),
        "SharedRows MessagePack bytes must equal plain Vec bytes"
    );
}

#[test]
fn shared_row_msgpack_roundtrip_reproduces_rows() {
    let rows = sample_rows();
    let bytes = rmp_serde::to_vec_named(&rows).expect("msgpack serialize plain Vec");

    let decoded: sqllumen_lib::mysql::query_executor::SharedRows =
        rmp_serde::from_slice(&bytes).expect("msgpack deserialize into SharedRows");

    let decoded_plain: Vec<Vec<Value>> = decoded.iter().map(|row| row.to_vec()).collect();
    assert_eq!(decoded_plain, rows);
}
