pub mod catalogue;
pub mod contracts;
pub mod database;
pub mod memory;
pub mod skills;
pub mod state_source;

pub use catalogue::{CapabilityRegistry, CatalogueEntry, ToolCatalogue};
pub use contracts::{
    AvailabilityScope, CapabilityProvider, ProviderOrigin, RemainingBudget, SearchMatching,
    SearchRequest, ToolInvocation, ToolKind, ToolOutcome, ToolPayload, ToolSpec, ToolStatus,
    ToolText, ValidatedInput, ValidationRequest, canonical_key,
};
