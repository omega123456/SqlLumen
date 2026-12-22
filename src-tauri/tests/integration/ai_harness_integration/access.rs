use std::sync::Arc;

use serde_json::json;
use sqllumen_lib::ai::harness::access::{
    AccessBoard, AccessDefaults, AccessOverrides, AccessSetting, AccessWatch, StoredAccessSettings,
};
use sqllumen_lib::ai::harness::session::ChatId;

use super::fixture;

fn overrides(allow_select: AccessSetting, require_approval: AccessSetting) -> AccessOverrides {
    AccessOverrides {
        allow_select,
        require_approval,
    }
}

#[test]
fn chats_keep_the_defaults_they_were_created_with() {
    let board = AccessBoard::default();
    let opted_in = ChatId::from_text("chat-opted-in");
    let inheriting = ChatId::from_text("chat-inheriting");
    board.register_chat(&opted_in);
    board.register_chat(&inheriting);

    board.set_overrides(
        &opted_in,
        overrides(AccessSetting::On, AccessSetting::Inherit),
    );
    let before = [board.chat_access(&opted_in), board.chat_access(&inheriting)];
    board.set_defaults(AccessDefaults {
        allow_select: true,
        require_approval: false,
    });
    let after_defaults = [board.chat_access(&opted_in), board.chat_access(&inheriting)];
    board.set_overrides(&opted_in, overrides(AccessSetting::Off, AccessSetting::On));
    let after_off = board.chat_access(&opted_in);
    let created_later = ChatId::from_text("chat-created-later");
    board.register_chat(&created_later);

    assert_eq!(json!(before), fixture("accessBeforeDefaults"));
    assert_eq!(after_defaults, before);
    assert_eq!(
        json!(board.chat_access(&created_later)),
        fixture("accessAfterDefaults")
    );
    assert_eq!(json!(after_off), fixture("accessAfterOff"));
}

#[test]
fn forgotten_chats_have_no_permissions() {
    let board = AccessBoard::default();
    let chat = ChatId::from_text("chat-forgotten");
    board.register_chat(&chat);

    board.forget_chat(&chat);

    assert_eq!(board.permissions(&chat), None);
    assert_eq!(board.set_overrides(&chat, AccessOverrides::default()), None);
}

#[test]
fn defaults_are_read_from_stored_settings() {
    let stored = StoredAccessSettings {
        allow_select: Some("true"),
        require_approval: Some("false"),
    };
    let unreadable = StoredAccessSettings {
        allow_select: Some("maybe"),
        require_approval: None,
    };

    assert_eq!(
        AccessDefaults::from_settings(&stored),
        AccessDefaults {
            allow_select: true,
            require_approval: false
        }
    );
    assert_eq!(
        AccessDefaults::from_settings(&unreadable),
        AccessDefaults::default()
    );
    assert_eq!(
        AccessDefaults::default(),
        AccessDefaults {
            allow_select: false,
            require_approval: true
        }
    );
}

#[tokio::test]
async fn access_watch_notices_changes_after_a_snapshot() {
    let board = Arc::new(AccessBoard::default());
    let chat = ChatId::from_text("chat-watched");
    board.register_chat(&chat);
    let watch = AccessWatch::new(Arc::clone(&board), chat.clone());
    let snapshot = watch.current().expect("permissions");

    let waiting = watch.changed_since(&snapshot);
    let change = async {
        tokio::task::yield_now().await;
        board.set_overrides(&chat, overrides(AccessSetting::On, AccessSetting::Inherit));
    };
    tokio::join!(waiting, change);

    assert!(!watch.is_current(&snapshot));
    board.bump_global_revision();
    let latest = watch.current().expect("permissions");
    assert_eq!(json!(latest.revision), fixture("revisionAfterBump"));
}
