use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use futures::future::BoxFuture;
use serde_json::{Value, json};
use sqllumen_lib::ai::provider::capabilities::CAPABILITY_PROBE_TOOL;
use sqllumen_lib::ai::provider::{
    ModelProvider, ModelProviderFactory, ModelSettings, NativeToolCall, ProviderError,
    ProviderRound, RoundDelta, RoundOutput, RoundRequest,
};

const PROBE_CALL_ID: &str = "probe-call";
const PROBE_TOKEN: &str = "ready";

#[derive(Clone, Debug)]
pub enum ScriptedRound {
    Reply {
        thinking: Vec<String>,
        text: Vec<String>,
        tool_calls: Vec<NativeToolCall>,
    },
    Reported {
        text: String,
        prompt_tokens: usize,
    },
    CutOff {
        thinking: String,
        text: String,
    },
    Fail(ProviderError),
    WaitForCancel,
}

pub fn text_round(text: &str) -> ScriptedRound {
    ScriptedRound::Reply {
        thinking: Vec::new(),
        text: vec![text.to_string()],
        tool_calls: Vec::new(),
    }
}

pub fn cut_off_round(text: &str) -> ScriptedRound {
    ScriptedRound::CutOff {
        thinking: String::new(),
        text: text.to_string(),
    }
}

pub fn reported_text_round(text: &str, prompt_tokens: usize) -> ScriptedRound {
    ScriptedRound::Reported {
        text: text.to_string(),
        prompt_tokens,
    }
}

pub fn tool_round(tool_calls: Vec<NativeToolCall>) -> ScriptedRound {
    ScriptedRound::Reply {
        thinking: Vec::new(),
        text: Vec::new(),
        tool_calls,
    }
}

pub fn probe_round() -> ScriptedRound {
    tool_round(vec![native_call(
        PROBE_CALL_ID,
        CAPABILITY_PROBE_TOOL,
        json!({ "token": PROBE_TOKEN }),
    )])
}

pub fn native_call(id: &str, name: &str, arguments: Value) -> NativeToolCall {
    NativeToolCall {
        id: id.to_string(),
        name: name.to_string(),
        arguments,
    }
}

#[derive(Default)]
pub struct ScriptedModel {
    rounds: Mutex<VecDeque<ScriptedRound>>,
    requests: Mutex<Vec<RoundRequest>>,
}

impl ScriptedModel {
    pub fn push(&self, round: ScriptedRound) {
        self.rounds.lock().expect("script lock").push_back(round);
    }

    pub fn push_all(&self, rounds: Vec<ScriptedRound>) {
        rounds.into_iter().for_each(|round| self.push(round));
    }

    pub fn requests(&self) -> Vec<RoundRequest> {
        self.requests.lock().expect("request lock").clone()
    }

    pub fn remaining(&self) -> usize {
        self.rounds.lock().expect("script lock").len()
    }

    fn next_round(&self, request: &RoundRequest) -> Option<ScriptedRound> {
        self.requests
            .lock()
            .expect("request lock")
            .push(request.clone());
        self.rounds.lock().expect("script lock").pop_front()
    }
}

impl ModelProvider for ScriptedModel {
    fn stream_round<'a>(
        &'a self,
        round: ProviderRound<'a>,
    ) -> BoxFuture<'a, Result<RoundOutput, ProviderError>> {
        Box::pin(play_next(self, round))
    }
}

async fn play_next(
    model: &ScriptedModel,
    round: ProviderRound<'_>,
) -> Result<RoundOutput, ProviderError> {
    let Some(scripted) = model.next_round(round.request) else {
        return Err(ProviderError::invalid_response(
            "The script has no more rounds",
        ));
    };
    play(scripted, round).await
}

async fn play(
    scripted: ScriptedRound,
    round: ProviderRound<'_>,
) -> Result<RoundOutput, ProviderError> {
    match scripted {
        ScriptedRound::Fail(error) => Err(error),
        ScriptedRound::Reported {
            text,
            prompt_tokens,
        } => {
            (round.on_delta)(RoundDelta::Text(&text));
            Ok(RoundOutput {
                text,
                thinking: String::new(),
                tool_calls: Vec::new(),
                prompt_tokens: Some(prompt_tokens),
                reached_output_limit: false,
            })
        }
        ScriptedRound::WaitForCancel => {
            round.cancellation.cancelled().await;
            Err(ProviderError::cancelled())
        }
        ScriptedRound::Reply {
            thinking,
            text,
            tool_calls,
        } => {
            for delta in &thinking {
                (round.on_delta)(RoundDelta::Thinking(delta));
            }
            for delta in &text {
                (round.on_delta)(RoundDelta::Text(delta));
            }
            Ok(RoundOutput {
                text: text.concat(),
                thinking: thinking.concat(),
                tool_calls,
                prompt_tokens: None,
                reached_output_limit: false,
            })
        }
        ScriptedRound::CutOff { thinking, text } => {
            (round.on_delta)(RoundDelta::Text(&text));
            Ok(RoundOutput {
                text,
                thinking,
                tool_calls: Vec::new(),
                prompt_tokens: None,
                reached_output_limit: true,
            })
        }
    }
}

pub struct ScriptedModelFactory {
    pub model: Arc<ScriptedModel>,
    pub created_with: Mutex<Vec<ModelSettings>>,
}

impl ScriptedModelFactory {
    pub fn new(model: Arc<ScriptedModel>) -> Self {
        Self {
            model,
            created_with: Mutex::new(Vec::new()),
        }
    }
}

impl ModelProviderFactory for ScriptedModelFactory {
    fn create(&self, settings: &ModelSettings) -> Arc<dyn ModelProvider> {
        self.created_with
            .lock()
            .expect("factory lock")
            .push(settings.clone());
        Arc::clone(&self.model) as Arc<dyn ModelProvider>
    }
}
