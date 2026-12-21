use refinery::Target;
use serde::Deserialize;
use sqllumen_lib::db::{
    migrations::run_migrations,
    settings::{get_setting, set_setting},
};

use super::{LATEST_MAIN_MIGRATION, STRUCTURED_MEMORY_MIGRATION, embedded_main};
use crate::common::unmigrated_test_conn;

const LEGACY_SETTING: &str = "ai.assistant.readTimeoutSeconds";
const MINUTES_SETTING: &str = "ai.assistant.readTimeoutMinutes";

#[derive(Deserialize)]
struct TimeoutConversion {
    seconds: String,
    minutes: String,
}

#[test]
fn v20_rounds_saved_read_timeouts_up_to_whole_minutes() {
    let conversions: Vec<TimeoutConversion> =
        serde_json::from_str(include_str!("../../fixtures/read-timeout-migration.json"))
            .expect("load timeout conversion cases");
    for conversion in conversions {
        let mut conn = unmigrated_test_conn();
        embedded_main::migrations::runner()
            .set_target(Target::Version(STRUCTURED_MEMORY_MIGRATION))
            .run(&mut conn)
            .expect("run to V19");
        set_setting(&conn, LEGACY_SETTING, &conversion.seconds).expect("save seconds");

        assert_eq!(
            run_migrations(&mut conn).expect("run V20"),
            vec![LATEST_MAIN_MIGRATION]
        );
        assert_eq!(
            get_setting(&conn, LEGACY_SETTING).expect("read old setting"),
            None
        );
        assert_eq!(
            get_setting(&conn, MINUTES_SETTING).expect("read new setting"),
            Some(conversion.minutes),
        );
    }
}
