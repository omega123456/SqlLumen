use crate::common::log_capture::LogCaptureGuard;
use crate::common::mock_mysql_server::{MOCK_SERVER_VERSION, MockMySqlServer, MockQueryStep};
use crate::common::mock_session::mock_connection_input;
use opensrv_mysql::ErrorKind;
use sqllumen_lib::mysql::logged_query::{LoggedStatement, fetch_first_decoded};
use sqllumen_lib::mysql::pool::{
    SERVER_VERSION_SQL, UNKNOWN_SERVER_VERSION, create_pool_reading_version,
};

const VERSION_QUERY_ERROR: &[u8] = b"version query rejected by mock server";

#[tokio::test]
async fn a_failed_version_query_keeps_the_validated_connection_usable() {
    let server = MockMySqlServer::start_script(Vec::new()).await;
    server.reply_once_to_text(MockQueryStep::error(
        SERVER_VERSION_SQL,
        ErrorKind::ER_UNKNOWN_ERROR,
        VERSION_QUERY_ERROR,
    ));
    let params = mock_connection_input(server.port);
    let diagnostics = LogCaptureGuard::start();

    let opened = create_pool_reading_version(&params)
        .await
        .expect("the login succeeds even if the version query fails");
    assert_eq!(opened.server_version, UNKNOWN_SERVER_VERSION);
    let expected = include_str!("../../fixtures/mysql/pool-version-diagnostic.txt").trim_end();
    assert!(diagnostics.contents().contains(expected));

    let mut connection = opened.pool.checkout().await.expect("checkout succeeds");
    let version = fetch_first_decoded(&mut connection, LoggedStatement::text(SERVER_VERSION_SQL))
        .await
        .expect("the next version query succeeds")
        .expect("the mock returns its version")
        .required_text(0)
        .expect("the version is text");
    assert_eq!(version, MOCK_SERVER_VERSION);
}
