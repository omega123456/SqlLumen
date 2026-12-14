use crate::ai::harness::ActivitySnapshot;
use crate::ai::harness::session::OperationId;
use crate::state::AppState;
#[cfg(not(coverage))]
use tauri::State;

pub fn assistant_activity_impl(state: &AppState) -> ActivitySnapshot {
    state.assistant.activity()
}

pub fn assistant_stop_operation_impl(state: &AppState, operation_id: &str) -> bool {
    state
        .assistant
        .stop_operation(&OperationId::from_text(operation_id))
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_activity(state: State<'_, AppState>) -> ActivitySnapshot {
    assistant_activity_impl(&state)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_stop_operation(operation_id: String, state: State<'_, AppState>) -> bool {
    assistant_stop_operation_impl(&state, &operation_id)
}
