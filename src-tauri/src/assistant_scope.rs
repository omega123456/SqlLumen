use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AssistantScope {
    Connection,
    Group,
    Global,
}

impl AssistantScope {
    pub fn as_str(&self) -> &'static str {
        match self {
            AssistantScope::Connection => "connection",
            AssistantScope::Group => "group",
            AssistantScope::Global => "global",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "connection" => Some(AssistantScope::Connection),
            "group" => Some(AssistantScope::Group),
            "global" => Some(AssistantScope::Global),
            _ => None,
        }
    }

    pub fn broadest_first() -> [AssistantScope; 3] {
        [
            AssistantScope::Global,
            AssistantScope::Group,
            AssistantScope::Connection,
        ]
    }
}
