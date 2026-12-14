use serde_json::{Value, json};
use sqllumen_lib::ai::provider::reasoning::{reasoning_off_fields, reasoning_on_fields};
use sqllumen_lib::ai::provider::thinking::{
    HIGH_THINKING_BUDGET_TOKENS, LOW_THINKING_BUDGET_TOKENS, MAX_THINKING_BUDGET_TOKENS,
    MEDIUM_THINKING_BUDGET_TOKENS, MIN_THINKING_BUDGET_TOKENS, ReasoningLevel, Thinking,
    XHIGH_THINKING_BUDGET_TOKENS, parse_budget_override,
};

#[test]
fn reasoning_on_tier_zero_carries_level_effort_and_budget() {
    let cases = [
        (ReasoningLevel::Low, "low", LOW_THINKING_BUDGET_TOKENS),
        (
            ReasoningLevel::Medium,
            "medium",
            MEDIUM_THINKING_BUDGET_TOKENS,
        ),
        (ReasoningLevel::High, "high", HIGH_THINKING_BUDGET_TOKENS),
        (ReasoningLevel::Xhigh, "xhigh", XHIGH_THINKING_BUDGET_TOKENS),
    ];

    for (level, expected_effort, expected_budget) in cases {
        let thinking = Thinking::from_level(level, None);
        let fields = Value::Object(reasoning_on_fields(thinking, 0));

        assert_eq!(fields["reasoning_effort"], json!(expected_effort));
        assert_eq!(
            fields["reasoning"],
            json!({ "enabled": true, "effort": expected_effort })
        );
        assert_eq!(
            fields["thinking"],
            json!({ "type": "enabled", "budget_tokens": expected_budget })
        );
        assert_eq!(fields["enable_thinking"], json!(true));
        assert_eq!(fields["think"], json!(true));
        assert_eq!(fields["thinking_budget"], json!(expected_budget));
        assert_eq!(fields["reasoning_budget"], json!(expected_budget));
        assert_eq!(fields["thinking_budget_tokens"], json!(expected_budget));
        assert_eq!(
            fields["chat_template_kwargs"],
            json!({ "enable_thinking": true, "thinking": true, "reasoning_effort": expected_effort })
        );
        assert_eq!(
            fields["google"],
            json!({ "thinking_config": { "thinking_budget": expected_budget, "include_thoughts": true } })
        );
    }
}

#[test]
fn xhigh_widely_supported_tiers_map_effort_to_high_while_keeping_budget() {
    let thinking = Thinking::from_level(ReasoningLevel::Xhigh, None);

    let tier_one = Value::Object(reasoning_on_fields(thinking, 1));
    let tier_two = Value::Object(reasoning_on_fields(thinking, 2));
    let tier_three = Value::Object(reasoning_on_fields(thinking, 3));
    let tier_four = Value::Object(reasoning_on_fields(thinking, 4));

    assert_eq!(tier_one["reasoning_effort"], json!("high"));
    assert_eq!(
        tier_one["thinking"],
        json!({ "type": "enabled", "budget_tokens": XHIGH_THINKING_BUDGET_TOKENS })
    );
    assert_eq!(tier_two, json!({ "reasoning_effort": "xhigh" }));
    assert_eq!(tier_three, json!({ "reasoning_effort": "high" }));
    assert_eq!(tier_four, json!({}));
}

#[test]
fn reasoning_off_tiers_step_down_to_empty() {
    let full = Value::Object(reasoning_off_fields(0));
    let none = Value::Object(reasoning_off_fields(1));
    let low = Value::Object(reasoning_off_fields(2));
    let empty = Value::Object(reasoning_off_fields(3));

    assert_eq!(full["reasoning_effort"], json!("none"));
    assert_eq!(full["enable_thinking"], json!(false));
    assert_eq!(full["think"], json!(false));
    assert_eq!(
        full["thinking"],
        json!({ "type": "disabled", "budget_tokens": 0 })
    );
    assert_eq!(
        full["chat_template_kwargs"],
        json!({ "enable_thinking": false, "thinking": false, "reasoning": false })
    );
    assert_eq!(none, json!({ "reasoning_effort": "none" }));
    assert_eq!(low, json!({ "reasoning_effort": "low" }));
    assert_eq!(empty, json!({}));
}

#[test]
fn budget_override_and_level_helpers_validate_bounds() {
    assert_eq!(ReasoningLevel::None.budget_tokens(Some(8_192)), 0);
    assert_eq!(ReasoningLevel::Low.budget_tokens(Some(8_192)), 8_192);
    assert_eq!(
        ReasoningLevel::Medium.budget_tokens(None),
        MEDIUM_THINKING_BUDGET_TOKENS
    );
    assert_eq!(parse_budget_override(""), Ok(None));
    assert_eq!(parse_budget_override("   "), Ok(None));
    assert_eq!(
        parse_budget_override(&MIN_THINKING_BUDGET_TOKENS.to_string()),
        Ok(Some(MIN_THINKING_BUDGET_TOKENS))
    );
    assert_eq!(
        parse_budget_override(&MAX_THINKING_BUDGET_TOKENS.to_string()),
        Ok(Some(MAX_THINKING_BUDGET_TOKENS))
    );
    assert!(parse_budget_override("1023").is_err());
    assert!(parse_budget_override("131073").is_err());
    assert!(parse_budget_override("not-a-number").is_err());
}
