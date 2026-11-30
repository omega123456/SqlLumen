use std::path::PathBuf;

const FIXTURE_DIRECTORY: &str = "tests/fixtures/tls";

#[cfg(not(coverage))]
mod mock_server_tls;

#[cfg(not(coverage))]
pub use mock_server_tls::{ClientCertificates, ServerCertificate, server_tls_config};

pub fn fixture_path(file_name: &str) -> String {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join(FIXTURE_DIRECTORY)
        .join(file_name)
        .to_string_lossy()
        .into_owned()
}
