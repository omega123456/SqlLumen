use crate::common;
use crate::common::DEFAULT_PROFILE_ID;
use crate::common::mock_session::{MockSession, register_unreachable_session};

use sqllumen_lib::commands::helpers::resolve_session_profile;

#[test]
fn resolve_session_profile_returns_mapping_from_session_profile_map() {
    let state = common::test_app_state();
    common::map_session(&state, "sess-1", DEFAULT_PROFILE_ID);

    let resolved = resolve_session_profile(&state, "sess-1").expect("profile should resolve");
    assert_eq!(resolved, DEFAULT_PROFILE_ID);
}

#[test]
fn resolve_session_profile_returns_not_found_when_session_missing() {
    let state = common::test_app_state();
    let error = resolve_session_profile(&state, "missing-session").expect_err("must fail");
    assert!(
        error.contains("not found"),
        "expected missing-session error, got: {error}"
    );
}

#[tokio::test]
async fn resolve_session_profile_falls_back_to_registry_profile_id() {
    let state = common::test_app_state();
    register_unreachable_session(
        &state,
        MockSession {
            profile_id: "profile-from-registry",
            ..MockSession::new("sess-2")
        },
    );

    let resolved = resolve_session_profile(&state, "sess-2").expect("profile should resolve");
    assert_eq!(resolved, "profile-from-registry");
}

#[tokio::test]
async fn resolve_session_profile_ignores_poisoned_map_and_falls_back_to_registry() {
    let state = common::test_app_state();
    register_unreachable_session(
        &state,
        MockSession {
            profile_id: "profile-after-poison",
            ..MockSession::new("sess-3")
        },
    );

    common::poison_mutex(&state.session_profile_map);

    let resolved = resolve_session_profile(&state, "sess-3").expect("profile should resolve");
    assert_eq!(resolved, "profile-after-poison");
}
