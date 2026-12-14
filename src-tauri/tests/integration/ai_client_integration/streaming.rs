use sqllumen_lib::ai::provider::{ProviderErrorKind, SseEvent, SseLineReader};

const MULTIBYTE_LINE: &str = "data: {\"delta\":\"Größe ✓\"}\n";
const SPLIT_AT: usize = 22;
const OVERSIZED_LINE_BYTES: usize = 4 * 1024 * 1024 + 1;
const INVALID_UTF8: [u8; 3] = [b'd', 0xff, b'\n'];

fn event(event_type: Option<&str>, data: &str) -> SseEvent {
    SseEvent {
        event: event_type.map(str::to_string),
        data: data.to_string(),
    }
}

#[test]
fn lines_split_inside_a_multibyte_character_are_reassembled() {
    let mut reader = SseLineReader::default();
    let bytes = MULTIBYTE_LINE.as_bytes();

    let first = reader.push(&bytes[..SPLIT_AT]).expect("first half");
    let second = reader.push(&bytes[SPLIT_AT..]).expect("second half");

    assert_eq!(first, Vec::new());
    assert_eq!(second, vec![event(None, "{\"delta\":\"Größe ✓\"}")]);
}

#[test]
fn event_names_comments_and_residual_lines_are_handled() {
    let mut reader = SseLineReader::default();

    let parsed = reader
        .push(b": keep-alive\nevent: response.created\ndata: {\"a\":1}\n\ndata: {\"b\":2}")
        .expect("valid stream");
    let residual = reader.finish().expect("residual line");

    assert_eq!(parsed, vec![event(Some("response.created"), "{\"a\":1}")]);
    assert_eq!(residual, vec![event(None, "{\"b\":2}")]);
}

#[test]
fn invalid_utf8_and_oversized_lines_are_rejected() {
    let mut invalid_reader = SseLineReader::default();
    let mut oversized_reader = SseLineReader::default();
    let oversized = vec![b'x'; OVERSIZED_LINE_BYTES];

    let invalid = invalid_reader
        .push(&INVALID_UTF8)
        .expect_err("invalid UTF-8");
    let too_long = oversized_reader
        .push(&oversized)
        .expect_err("oversized line");

    assert_eq!(invalid.kind, ProviderErrorKind::InvalidResponse);
    assert_eq!(too_long.kind, ProviderErrorKind::InvalidResponse);
}
