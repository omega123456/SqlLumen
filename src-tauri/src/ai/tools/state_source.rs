use std::sync::{Arc, Weak};

use tauri::Manager;

use crate::state::AppState;

#[derive(Clone)]
pub enum StateSource {
    Desktop(tauri::AppHandle),
    Shared(Weak<AppState>),
}

impl StateSource {
    pub fn shared(state: &Arc<AppState>) -> Self {
        Self::Shared(Arc::downgrade(state))
    }

    pub fn read<Output>(&self, read: impl FnOnce(&AppState) -> Output) -> Option<Output> {
        match self {
            Self::Desktop(app) => Some(read(&app.state::<AppState>())),
            Self::Shared(state) => state.upgrade().map(|found| read(&found)),
        }
    }
}
