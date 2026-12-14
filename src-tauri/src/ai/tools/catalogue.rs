use std::collections::BTreeMap;
use std::sync::{Arc, PoisonError, RwLock};

use super::contracts::{AvailabilityScope, CapabilityProvider, ProviderOrigin, ToolKind, ToolSpec};
use crate::ai::harness::session::{ChatKey, ConnectedSessionId};
use crate::ai::provider::{ToolDefinition, is_valid_tool_name};

#[derive(Clone)]
pub struct CatalogueEntry {
    pub spec: ToolSpec,
    pub provider: Arc<dyn CapabilityProvider>,
}

#[derive(Clone, Default)]
pub struct ToolCatalogue {
    entries: BTreeMap<String, CatalogueEntry>,
}

impl ToolCatalogue {
    pub fn get(&self, name: &str) -> Option<&CatalogueEntry> {
        self.entries.get(name)
    }

    pub fn names(&self) -> Vec<String> {
        self.entries.keys().cloned().collect()
    }

    pub fn kinds(&self) -> impl Iterator<Item = ToolKind> + '_ {
        self.entries.values().map(|entry| entry.spec.kind)
    }

    pub fn entries_of_kind(&self, kind: ToolKind) -> impl Iterator<Item = String> + '_ {
        self.entries
            .iter()
            .filter(move |(_, entry)| entry.spec.kind == kind)
            .map(|(name, _)| name.clone())
    }

    pub fn definitions(&self) -> Vec<ToolDefinition> {
        self.entries
            .values()
            .map(|entry| entry.spec.definition.clone())
            .collect()
    }

    fn admit(&mut self, spec: ToolSpec, provider: &Arc<dyn CapabilityProvider>) {
        let name = spec.definition.name.clone();
        if !is_valid_tool_name(&name) {
            tracing::warn!("skipping a tool with an invalid native name");
            return;
        }
        if self.entries.contains_key(&name) {
            tracing::warn!(tool = %name, "skipping a tool whose name is already registered");
            return;
        }
        let entry = CatalogueEntry {
            spec,
            provider: Arc::clone(provider),
        };
        self.entries.insert(name, entry);
    }
}

#[derive(Default)]
pub struct CapabilityRegistry {
    providers: RwLock<Vec<Arc<dyn CapabilityProvider>>>,
}

impl CapabilityRegistry {
    pub fn register(&self, provider: Arc<dyn CapabilityProvider>) {
        self.providers
            .write()
            .unwrap_or_else(PoisonError::into_inner)
            .push(provider);
    }

    pub fn catalogue(&self, scope: &AvailabilityScope<'_>) -> ToolCatalogue {
        let providers = self
            .providers
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .clone();
        let mut catalogue = ToolCatalogue::default();
        for origin in [ProviderOrigin::BuiltIn, ProviderOrigin::Remote] {
            admit_from_origin(&mut catalogue, &providers, AdmissionPass { origin, scope });
        }
        catalogue
    }

    pub fn forget_chat(&self, key: &ChatKey) {
        let providers = self
            .providers
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .clone();
        for provider in providers {
            provider.forget_chat(key);
        }
    }

    pub fn forget_session(&self, session: &ConnectedSessionId) {
        let providers = self
            .providers
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .clone();
        for provider in providers {
            provider.forget_session(session);
        }
    }
}

struct AdmissionPass<'a> {
    origin: ProviderOrigin,
    scope: &'a AvailabilityScope<'a>,
}

fn admit_from_origin(
    catalogue: &mut ToolCatalogue,
    providers: &[Arc<dyn CapabilityProvider>],
    pass: AdmissionPass<'_>,
) {
    let matching = providers
        .iter()
        .filter(|provider| provider.origin() == pass.origin);
    for provider in matching {
        for spec in provider.tools(pass.scope) {
            catalogue.admit(spec, provider);
        }
    }
}
