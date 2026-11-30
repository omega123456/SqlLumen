use sqllumen_lib::export::sql_import::parse_sql_statements;
use sqllumen_lib::state::{ImportError, ImportJobProgress, ImportJobStatus};

const RUNNING_JOB_ID: &str = "test-123";
const RUNNING_STATEMENTS_TOTAL: usize = 10;
const RUNNING_STATEMENTS_DONE: usize = 5;
const RUNNING_ERROR_INDEX: usize = 2;

const ROUND_TRIP_ERROR_INDEX: usize = 42;
const COMPLETED_JOB_ID: &str = "imp-456";
const COMPLETED_STATEMENTS_TOTAL: usize = 100;
const COMPLETED_ERROR_INDEX: usize = 50;

#[test]
fn parse_simple_statements() {
    let input = "SELECT 1;\nSELECT 2;\nSELECT 3;";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["SELECT 1", "SELECT 2", "SELECT 3"]);
}

#[test]
fn parse_empty_input() {
    let statements = parse_sql_statements("");
    assert!(statements.is_empty());
}

#[test]
fn parse_whitespace_only() {
    let statements = parse_sql_statements("   \n\n  \t  ");
    assert!(statements.is_empty());
}

#[test]
fn parse_no_trailing_semicolon() {
    let input = "SELECT 1;\nSELECT 2";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["SELECT 1", "SELECT 2"]);
}

#[test]
fn parse_delimiter_directive() {
    let input = "\
DELIMITER //
CREATE PROCEDURE test_proc()
BEGIN
  SELECT 1;
END //
DELIMITER ;
SELECT 2;";
    let statements = parse_sql_statements(input);
    assert_eq!(
        statements,
        vec![
            "CREATE PROCEDURE test_proc()\nBEGIN\n  SELECT 1;\nEND",
            "SELECT 2",
        ]
    );
}

#[test]
fn parse_string_with_semicolons() {
    let input = "INSERT INTO t VALUES ('hello; world');";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["INSERT INTO t VALUES ('hello; world')"]);
}

#[test]
fn parse_double_quoted_string_with_semicolons() {
    let input = r#"INSERT INTO t VALUES ("hello; world");"#;
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec![r#"INSERT INTO t VALUES ("hello; world")"#]);
}

#[test]
fn parse_single_line_comments_dash_dash() {
    let input = "-- This is a comment\nSELECT 1;\n-- Another comment\nSELECT 2;";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["SELECT 1", "SELECT 2"]);
}

#[test]
fn parse_single_line_comments_hash() {
    let input = "# This is a comment\nSELECT 1;\n# Another\nSELECT 2;";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["SELECT 1", "SELECT 2"]);
}

#[test]
fn parse_multi_line_comments() {
    let input = "/* This is\na multi-line comment */\nSELECT 1;\n/* Another */SELECT 2;";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["SELECT 1", "SELECT 2"]);
}

#[test]
fn parse_backtick_identifiers() {
    let input = "SELECT `col;name` FROM `table;name`;";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["SELECT `col;name` FROM `table;name`"]);
}

#[test]
fn parse_escaped_backtick() {
    let input = "SELECT `col``name` FROM t;";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["SELECT `col``name` FROM t"]);
}

#[test]
fn parse_escaped_single_quote() {
    let input = "INSERT INTO t VALUES ('it''s a test');";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["INSERT INTO t VALUES ('it''s a test')"]);
}

#[test]
fn parse_backslash_escaped_quote() {
    let input = "INSERT INTO t VALUES ('it\\'s a test');";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["INSERT INTO t VALUES ('it\\'s a test')"]);
}

#[test]
fn parse_multiple_delimiter_changes() {
    let input = "\
DELIMITER $$
CREATE FUNCTION f1() RETURNS INT
BEGIN
  RETURN 1;
END $$
DELIMITER //
CREATE PROCEDURE p1()
BEGIN
  SELECT 2;
END //
DELIMITER ;
SELECT 3;";
    let statements = parse_sql_statements(input);
    assert_eq!(
        statements,
        vec![
            "CREATE FUNCTION f1() RETURNS INT\nBEGIN\n  RETURN 1;\nEND",
            "CREATE PROCEDURE p1()\nBEGIN\n  SELECT 2;\nEND",
            "SELECT 3",
        ]
    );
}

#[test]
fn parse_delimiter_case_insensitive() {
    let input = "delimiter //\nSELECT 1 //\ndelimiter ;\nSELECT 2;";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["SELECT 1", "SELECT 2"]);
}

#[test]
fn parse_comment_only_input() {
    let input = "-- Just a comment\n/* And another */";
    let statements = parse_sql_statements(input);
    assert!(statements.is_empty());
}

#[test]
fn parse_mixed_comments_and_statements() {
    let input = "-- header\nSELECT 1; /* inline */ SELECT 2;\n# footer";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["SELECT 1", "SELECT 2"]);
}

#[test]
fn parse_create_table_with_semicolons_in_default() {
    let input = "CREATE TABLE t (\n  name VARCHAR(255) DEFAULT 'hello;world'\n);";
    let statements = parse_sql_statements(input);
    assert_eq!(
        statements,
        vec!["CREATE TABLE t (\n  name VARCHAR(255) DEFAULT 'hello;world'\n)"]
    );
}

#[test]
fn parse_windows_line_endings() {
    let input = "SELECT 1;\r\nSELECT 2;\r\n";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["SELECT 1", "SELECT 2"]);
}

#[test]
fn import_progress_types_serialize() {
    let progress = ImportJobProgress {
        job_id: RUNNING_JOB_ID.to_string(),
        status: ImportJobStatus::Running,
        statements_total: RUNNING_STATEMENTS_TOTAL,
        statements_done: RUNNING_STATEMENTS_DONE,
        errors: vec![ImportError {
            statement_index: RUNNING_ERROR_INDEX,
            sql_preview: "SELECT bad".to_string(),
            error_message: "syntax error".to_string(),
        }],
        stop_on_error: false,
        cancel_requested: false,
        completed_at: None,
    };

    let json = serde_json::to_value(&progress).expect("should serialize");
    assert_eq!(
        json,
        serde_json::json!({
            "jobId": RUNNING_JOB_ID,
            "status": "running",
            "statementsTotal": RUNNING_STATEMENTS_TOTAL,
            "statementsDone": RUNNING_STATEMENTS_DONE,
            "errors": [{
                "statementIndex": RUNNING_ERROR_INDEX,
                "sqlPreview": "SELECT bad",
                "errorMessage": "syntax error",
            }],
            "stopOnError": false,
            "cancelRequested": false,
        })
    );
}

#[test]
fn import_job_status_variants_serialize() {
    let serialized = [
        ImportJobStatus::Running,
        ImportJobStatus::Completed,
        ImportJobStatus::Failed,
        ImportJobStatus::Cancelled,
    ]
    .map(|status| serde_json::to_string(&status).expect("status serializes"));
    assert_eq!(
        serialized,
        [
            "\"running\"",
            "\"completed\"",
            "\"failed\"",
            "\"cancelled\""
        ]
    );
}

#[test]
fn parse_conditional_comment_preserved_as_executable() {
    let input = "/*!40101 SET NAMES utf8 */;";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["40101 SET NAMES utf8"]);
}

#[test]
fn parse_conditional_comment_interleaved_with_statements() {
    let input = "/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;\nSELECT 1;\n/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;";
    let statements = parse_sql_statements(input);
    assert_eq!(
        statements,
        vec![
            "40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT",
            "SELECT 1",
            "40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT",
        ]
    );
}

#[test]
fn parse_conditional_comment_with_semicolons_inside() {
    let input = "/*!50003 CREATE FUNCTION f1() RETURNS INT\nBEGIN RETURN 1; END */;";
    let statements = parse_sql_statements(input);
    assert_eq!(
        statements,
        vec!["50003 CREATE FUNCTION f1() RETURNS INT\nBEGIN RETURN 1; END"]
    );
}

#[test]
fn parse_dollar_dollar_delimiter() {
    let input = "\
DELIMITER $$
CREATE TRIGGER tr1 BEFORE INSERT ON t FOR EACH ROW
BEGIN
  SET NEW.created_at = NOW();
END $$
DELIMITER ;
SELECT 1;";
    let statements = parse_sql_statements(input);
    assert_eq!(
        statements,
        vec![
            "CREATE TRIGGER tr1 BEFORE INSERT ON t FOR EACH ROW\nBEGIN\n  SET NEW.created_at = NOW();\nEND",
            "SELECT 1",
        ]
    );
}

#[test]
fn parse_mixed_delimiter_and_conditional_comments() {
    let input = "\
/*!40101 SET NAMES utf8 */;
DELIMITER //
CREATE PROCEDURE p1()
BEGIN
  SELECT 1;
END //
DELIMITER ;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD */;";
    let statements = parse_sql_statements(input);
    assert_eq!(
        statements,
        vec![
            "40101 SET NAMES utf8",
            "CREATE PROCEDURE p1()\nBEGIN\n  SELECT 1;\nEND",
            "40101 SET CHARACTER_SET_CLIENT=@OLD",
        ]
    );
}

#[test]
fn parse_cr_only_line_endings() {
    let input = "SELECT 1;\rSELECT 2;\r";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["SELECT 1", "SELECT 2"]);
}

#[test]
fn parse_mixed_line_endings() {
    let input = "SELECT 1;\r\nSELECT 2;\nSELECT 3;\rSELECT 4;";
    let statements = parse_sql_statements(input);
    assert_eq!(
        statements,
        vec!["SELECT 1", "SELECT 2", "SELECT 3", "SELECT 4"]
    );
}

#[test]
fn parse_block_comment_before_delimiter_directive() {
    let input = "/* setup */\nDELIMITER //\nSELECT 1; //\nDELIMITER ;\nSELECT 2;";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["SELECT 1;", "SELECT 2"]);
}

#[test]
fn parse_only_delimiters_no_statements() {
    let input = "DELIMITER //\nDELIMITER ;";
    let statements = parse_sql_statements(input);
    assert!(statements.is_empty());
}

#[test]
fn parse_no_trailing_newline_after_delimiter() {
    let input = "DELIMITER //\nSELECT 1 //";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["SELECT 1"]);
}

#[test]
fn parse_delimiter_with_trailing_spaces() {
    let input = "DELIMITER //   \nSELECT 1 //\nDELIMITER ;   \nSELECT 2;";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["SELECT 1", "SELECT 2"]);
}

#[test]
fn parse_double_quoted_with_backslash_escape() {
    let input = r#"INSERT INTO t VALUES ("he said \"hi\"");"#;
    let statements = parse_sql_statements(input);
    assert_eq!(
        statements,
        vec![r#"INSERT INTO t VALUES ("he said \"hi\"")"#]
    );
}

#[test]
fn parse_single_statement_without_semicolon() {
    let input = "SELECT NOW()";
    let statements = parse_sql_statements(input);
    assert_eq!(statements, vec!["SELECT NOW()"]);
}

#[test]
fn import_error_serde_round_trip() {
    let error = ImportError {
        statement_index: ROUND_TRIP_ERROR_INDEX,
        sql_preview: "INSERT INTO broken...".to_string(),
        error_message: "Unknown column 'x'".to_string(),
    };

    let json = serde_json::to_value(&error).expect("serialize");
    assert_eq!(
        json,
        serde_json::json!({
            "statementIndex": ROUND_TRIP_ERROR_INDEX,
            "sqlPreview": "INSERT INTO broken...",
            "errorMessage": "Unknown column 'x'",
        })
    );

    let round_trip: ImportError = serde_json::from_value(json).expect("deserialize");
    assert_eq!(round_trip.statement_index, ROUND_TRIP_ERROR_INDEX);
    assert_eq!(round_trip.sql_preview, "INSERT INTO broken...");
    assert_eq!(round_trip.error_message, "Unknown column 'x'");
}

#[test]
fn import_job_progress_serde_round_trip() {
    let progress = ImportJobProgress {
        job_id: COMPLETED_JOB_ID.to_string(),
        status: ImportJobStatus::Completed,
        statements_total: COMPLETED_STATEMENTS_TOTAL,
        statements_done: COMPLETED_STATEMENTS_TOTAL,
        errors: vec![ImportError {
            statement_index: COMPLETED_ERROR_INDEX,
            sql_preview: "bad sql".to_string(),
            error_message: "syntax error".to_string(),
        }],
        stop_on_error: true,
        cancel_requested: false,
        completed_at: None,
    };

    let json = serde_json::to_value(&progress).expect("serialize");
    assert_eq!(
        json,
        serde_json::json!({
            "jobId": COMPLETED_JOB_ID,
            "status": "completed",
            "statementsTotal": COMPLETED_STATEMENTS_TOTAL,
            "statementsDone": COMPLETED_STATEMENTS_TOTAL,
            "errors": [{
                "statementIndex": COMPLETED_ERROR_INDEX,
                "sqlPreview": "bad sql",
                "errorMessage": "syntax error",
            }],
            "stopOnError": true,
            "cancelRequested": false,
        })
    );

    let round_trip: ImportJobProgress = serde_json::from_value(json).expect("deserialize");
    assert_eq!(round_trip.job_id, COMPLETED_JOB_ID);
    assert!(round_trip.stop_on_error);
    assert_eq!(round_trip.statements_total, COMPLETED_STATEMENTS_TOTAL);
    assert_eq!(round_trip.statements_done, COMPLETED_STATEMENTS_TOTAL);
}
