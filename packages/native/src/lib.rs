mod expression;

use expression::{compile_class_binding, compile_expression, compile_style_binding};
use napi::{Error, Result};
use napi_derive::napi;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Deserialize)]
struct CompileInput {
    root: FrontendRoot,
    styles: Vec<String>,
    #[serde(default)]
    components: HashMap<String, String>,
    #[serde(default = "default_native_tags", rename = "nativeTags")]
    native_tags: HashSet<String>,
}

fn default_native_tags() -> HashSet<String> {
    [
        "view", "text", "button", "image", "input", "textarea", "slot",
    ]
    .into_iter()
    .map(str::to_string)
    .collect()
}

#[derive(Debug, Deserialize)]
struct FrontendRoot {
    children: Vec<FrontendNode>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum FrontendNode {
    Element {
        tag: String,
        props: Vec<FrontendProp>,
        children: Vec<FrontendNode>,
        #[serde(default)]
        loc: Option<SourceLocation>,
    },
    Text {
        content: String,
        #[serde(default)]
        loc: Option<SourceLocation>,
    },
    Interpolation {
        expression: String,
        #[serde(default)]
        loc: Option<SourceLocation>,
    },
}

#[derive(Debug, Deserialize)]
struct SourceLocation {
    start: SourcePosition,
}

#[derive(Debug, Deserialize)]
struct SourcePosition {
    line: usize,
    column: usize,
}

impl FrontendNode {
    fn location(&self) -> Option<&SourceLocation> {
        match self {
            Self::Element { loc, .. }
            | Self::Text { loc, .. }
            | Self::Interpolation { loc, .. } => loc.as_ref(),
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum FrontendProp {
    Attribute {
        name: String,
        value: Option<String>,
    },
    Directive {
        name: String,
        argument: Option<String>,
        expression: Option<String>,
        modifiers: Vec<String>,
    },
}

#[derive(Debug, Serialize)]
struct CompileOutput {
    wxml: String,
    wxss: String,
    bindings: Vec<String>,
    events: Vec<EventBinding>,
    models: Vec<ModelBinding>,
}

#[derive(Debug, Serialize)]
struct EventBinding {
    id: String,
    handler: String,
    arguments: Vec<EventArgument>,
    component: bool,
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum EventArgument {
    Dataset { key: String },
    Literal { value: serde_json::Value },
    Event,
}

#[derive(Debug, Serialize)]
struct ModelBinding {
    id: String,
    path: String,
    modifiers: Vec<String>,
}

struct ForScope {
    source: String,
    item: String,
    index: String,
}

struct ParsedEvent {
    handler: String,
    arguments: Vec<ParsedEventArgument>,
}

enum ParsedEventArgument {
    Path(String),
    Literal(serde_json::Value),
    Event,
}

#[derive(Default)]
struct WechatCodegen {
    bindings: Vec<String>,
    events: Vec<EventBinding>,
    models: Vec<ModelBinding>,
    components: HashMap<String, String>,
    native_tags: HashSet<String>,
    locals: Vec<Vec<String>>,
}

impl WechatCodegen {
    fn compile(mut self, input: CompileInput) -> std::result::Result<CompileOutput, String> {
        let CompileInput {
            root,
            styles,
            components,
            native_tags,
        } = input;
        self.components = components;
        self.native_tags = native_tags;
        let mut wxml = String::new();
        for node in &root.children {
            self.emit_node(node, &mut wxml)?;
        }

        Ok(CompileOutput {
            wxml,
            wxss: styles.join("\n"),
            bindings: self.bindings,
            events: self.events,
            models: self.models,
        })
    }

    fn emit_node(
        &mut self,
        node: &FrontendNode,
        output: &mut String,
    ) -> std::result::Result<(), String> {
        self.emit_node_inner(node, output)
            .map_err(|error| attach_location(error, node.location()))
    }

    fn emit_node_inner(
        &mut self,
        node: &FrontendNode,
        output: &mut String,
    ) -> std::result::Result<(), String> {
        match node {
            FrontendNode::Text { content, .. } => {
                if !content.trim().is_empty() {
                    output.push_str(&escape_text(content.trim()));
                }
            }
            FrontendNode::Interpolation { expression, .. } => {
                let compiled = self.compile_expression_bindings(expression)?;
                output.push_str("{{");
                output.push_str(&compiled.value);
                output.push_str("}}");
            }
            FrontendNode::Element {
                tag,
                props,
                children,
                ..
            } => {
                let for_scope = find_for_scope(props)?;
                if let Some(scope) = &for_scope {
                    self.add_binding(&scope.source);
                    self.locals
                        .push(vec![scope.item.clone(), scope.index.clone()]);
                }

                let output_tag = self.output_tag(tag)?;
                output.push('<');
                output.push_str(&output_tag);

                self.emit_props(tag, props, output)?;

                output.push('>');
                for child in children {
                    self.emit_node(child, output)?;
                }
                output.push_str("</");
                output.push_str(&output_tag);
                output.push('>');

                if for_scope.is_some() {
                    self.locals.pop();
                }
            }
        }

        Ok(())
    }

    fn emit_props(
        &mut self,
        tag: &str,
        props: &[FrontendProp],
        output: &mut String,
    ) -> std::result::Result<(), String> {
        let mut class_parts: Vec<(String, bool)> = Vec::new();
        let mut style_parts: Vec<(String, bool)> = Vec::new();
        let mut show_expression: Option<String> = None;
        let for_scope = find_for_scope(props)?;

        for prop in props {
            match prop {
                FrontendProp::Directive {
                    name,
                    argument,
                    expression,
                    modifiers,
                } if name == "bind" && argument.as_deref() == Some("key") => {
                    if !modifiers.is_empty() {
                        return Err("v-bind:key modifiers are not supported".to_string());
                    }
                    let expression = expression
                        .as_deref()
                        .ok_or_else(|| "v-bind:key requires an expression".to_string())?;
                    let scope = for_scope.as_ref().ok_or_else(|| {
                        "v-bind:key is only supported on v-for elements".to_string()
                    })?;
                    let key = if expression == scope.item {
                        "*this"
                    } else {
                        let prefix = format!("{}.", scope.item);
                        let property = expression.strip_prefix(&prefix).ok_or_else(|| {
                            "v-bind:key must reference the v-for item or one of its direct properties"
                                .to_string()
                        })?;
                        if property.contains('.') {
                            return Err(
                                "v-bind:key only supports direct v-for item properties".to_string()
                            );
                        }
                        validate_identifier(property)?;
                        property
                    };
                    output.push_str(" wx:key=\"");
                    output.push_str(key);
                    output.push('"');
                }
                FrontendProp::Attribute { name, value } if name == "class" => {
                    class_parts.push((value.clone().unwrap_or_default(), false));
                }
                FrontendProp::Attribute { name, value } if name == "style" => {
                    let mut value = value.clone().unwrap_or_default();
                    if !value.trim().is_empty() && !value.trim_end().ends_with(';') {
                        value.push(';');
                    }
                    style_parts.push((value, false));
                }
                FrontendProp::Directive {
                    name,
                    argument,
                    expression,
                    modifiers,
                } if name == "bind" && argument.as_deref() == Some("class") => {
                    if !modifiers.is_empty() {
                        return Err("v-bind:class modifiers are not supported".to_string());
                    }
                    let expression = expression
                        .as_deref()
                        .ok_or_else(|| "v-bind:class requires an expression".to_string())?;
                    let binding = compile_class_binding(expression)?;
                    for dependency in binding.dependencies {
                        self.add_binding(&dependency);
                    }
                    class_parts.push((binding.value, true));
                }
                FrontendProp::Directive {
                    name,
                    argument,
                    expression,
                    modifiers,
                } if name == "bind" && argument.as_deref() == Some("style") => {
                    if !modifiers.is_empty() {
                        return Err("v-bind:style modifiers are not supported".to_string());
                    }
                    let expression = expression
                        .as_deref()
                        .ok_or_else(|| "v-bind:style requires an expression".to_string())?;
                    let binding = compile_style_binding(expression)?;
                    for dependency in binding.dependencies {
                        self.add_binding(&dependency);
                    }
                    style_parts.push((binding.value, true));
                }
                FrontendProp::Directive {
                    name,
                    argument,
                    expression,
                    modifiers,
                } if name == "show" => {
                    if argument.is_some() || !modifiers.is_empty() {
                        return Err("v-show does not support arguments or modifiers".to_string());
                    }
                    let expression = expression
                        .as_deref()
                        .ok_or_else(|| "v-show requires an expression".to_string())?;
                    let compiled = self.compile_expression_bindings(expression)?;
                    show_expression = Some(compiled.operand_value());
                }
                _ => self.emit_prop(tag, prop, output)?,
            }
        }

        if let Some(expression) = show_expression {
            style_parts.push((
                format!("{{{{{expression} ? '' : 'display: none;'}}}}"),
                true,
            ));
        }

        if !class_parts.is_empty() {
            output.push_str(" class=\"");
            for (index, (value, is_expression)) in class_parts.iter().enumerate() {
                if index > 0 {
                    output.push(' ');
                }
                if *is_expression {
                    output.push_str(value);
                } else {
                    output.push_str(&escape_attribute(value));
                }
            }
            output.push('"');
        }
        if !style_parts.is_empty() {
            output.push_str(" style=\"");
            for (index, (value, is_expression)) in style_parts.iter().enumerate() {
                if index > 0 {
                    output.push(' ');
                }
                if *is_expression {
                    output.push_str(value);
                } else {
                    output.push_str(&escape_attribute(value));
                }
            }
            output.push('"');
        }
        Ok(())
    }

    fn emit_prop(
        &mut self,
        tag: &str,
        prop: &FrontendProp,
        output: &mut String,
    ) -> std::result::Result<(), String> {
        match prop {
            FrontendProp::Attribute { name, value } => {
                output.push(' ');
                output.push_str(name);
                if let Some(value) = value {
                    output.push_str("=\"");
                    output.push_str(&escape_attribute(value));
                    output.push('"');
                }
            }
            FrontendProp::Directive {
                name,
                argument,
                expression,
                modifiers,
            } if name == "on" => {
                let argument = argument
                    .as_deref()
                    .ok_or_else(|| "v-on requires a static event name".to_string())?;
                let expression = expression
                    .as_deref()
                    .ok_or_else(|| format!("event {argument} requires a handler"))?;
                let parsed = parse_event_expression(expression)?;
                if self.is_local_path(&parsed.handler) {
                    return Err("loop-local event handlers are not supported yet".to_string());
                }

                if modifiers
                    .iter()
                    .any(|modifier| !matches!(modifier.as_str(), "stop" | "capture"))
                {
                    return Err(format!(
                        "event {argument} only supports the .stop and .capture modifiers"
                    ));
                }

                let component = self.components.contains_key(tag);
                let event_name = if !component && argument == "click" {
                    "tap"
                } else {
                    argument
                };
                let stopped = modifiers.iter().any(|modifier| modifier == "stop");
                let captured = modifiers.iter().any(|modifier| modifier == "capture");
                let prefix = match (captured, stopped) {
                    (true, true) => "capture-catch:",
                    (true, false) => "capture-bind:",
                    (false, true) => "catch",
                    (false, false) => "bind",
                };
                let id = format!("e{}", self.events.len());

                output.push(' ');
                output.push_str(prefix);
                output.push_str(event_name);
                output.push_str("=\"__e\" data-eid=\"");
                output.push_str(&id);
                output.push('"');

                let mut event_arguments = Vec::new();
                for (index, event_argument) in parsed.arguments.into_iter().enumerate() {
                    match event_argument {
                        ParsedEventArgument::Path(path) => {
                            self.add_binding(&path);
                            let key = format!("ea{index}");
                            output.push_str(" data-");
                            output.push_str(&key);
                            output.push_str("=\"{{");
                            output.push_str(&path);
                            output.push_str("}}\"");
                            event_arguments.push(EventArgument::Dataset { key });
                        }
                        ParsedEventArgument::Literal(value) => {
                            event_arguments.push(EventArgument::Literal { value });
                        }
                        ParsedEventArgument::Event => {
                            event_arguments.push(EventArgument::Event);
                        }
                    }
                }

                self.events.push(EventBinding {
                    id,
                    handler: parsed.handler,
                    arguments: event_arguments,
                    component,
                });
            }
            FrontendProp::Directive {
                name,
                argument,
                expression,
                modifiers,
            } if name == "bind" => {
                if !modifiers.is_empty() {
                    return Err("v-bind modifiers are not supported in the MVP".to_string());
                }
                let argument = argument
                    .as_deref()
                    .ok_or_else(|| "v-bind requires a static attribute name".to_string())?;
                let expression = expression
                    .as_deref()
                    .ok_or_else(|| format!("v-bind:{argument} requires an expression"))?;
                let compiled = self.compile_expression_bindings(expression)?;

                output.push(' ');
                output.push_str(argument);
                output.push_str("=\"{{");
                output.push_str(&compiled.value);
                output.push_str("}}\"");
            }
            FrontendProp::Directive {
                name, expression, ..
            } if name == "if" || name == "else-if" => {
                let expression = expression
                    .as_deref()
                    .ok_or_else(|| format!("v-{name} requires an expression"))?;
                let compiled = self.compile_expression_bindings(expression)?;
                let directive = if name == "if" { "wx:if" } else { "wx:elif" };

                output.push(' ');
                output.push_str(directive);
                output.push_str("=\"{{");
                output.push_str(&compiled.value);
                output.push_str("}}\"");
            }
            FrontendProp::Directive { name, .. } if name == "else" => {
                output.push_str(" wx:else");
            }
            FrontendProp::Directive {
                name, expression, ..
            } if name == "for" => {
                let expression = expression
                    .as_deref()
                    .ok_or_else(|| "v-for requires an expression".to_string())?;
                let scope = parse_v_for(expression)?;

                output.push_str(" wx:for=\"{{");
                output.push_str(&scope.source);
                output.push_str("}}\" wx:for-item=\"");
                output.push_str(&scope.item);
                output.push_str("\" wx:for-index=\"");
                output.push_str(&scope.index);
                output.push('"');
            }
            FrontendProp::Directive {
                name,
                argument,
                expression,
                modifiers,
            } if name == "model" => {
                if !matches!(tag, "input" | "textarea") {
                    return Err("v-model is only supported on <input> and <textarea>".to_string());
                }
                if argument.is_some() {
                    return Err("v-model arguments are not supported yet".to_string());
                }
                if modifiers
                    .iter()
                    .any(|modifier| !matches!(modifier.as_str(), "trim" | "number" | "lazy"))
                {
                    return Err("v-model only supports .trim, .number and .lazy".to_string());
                }
                let path = expression
                    .as_deref()
                    .ok_or_else(|| "v-model requires an expression".to_string())?;
                validate_path(path)?;
                if self.is_local_path(path) {
                    return Err("v-model on loop-local values is not supported yet".to_string());
                }
                self.add_binding(path);
                let id = format!("m{}", self.models.len());
                let event = if modifiers.iter().any(|modifier| modifier == "lazy") {
                    "change"
                } else {
                    "input"
                };

                output.push_str(" value=\"{{");
                output.push_str(path);
                output.push_str("}}\" bind");
                output.push_str(event);
                output.push_str("=\"__m\" data-mid=\"");
                output.push_str(&id);
                output.push('"');

                self.models.push(ModelBinding {
                    id,
                    path: path.to_string(),
                    modifiers: modifiers.clone(),
                });
            }
            FrontendProp::Directive {
                name,
                argument,
                expression,
                ..
            } if name == "slot" => {
                if tag != "template" {
                    return Err("v-slot is only supported on <template>".to_string());
                }
                if expression.is_some() {
                    return Err("scoped slots are not supported yet".to_string());
                }
                let slot = argument.as_deref().unwrap_or("default");
                validate_identifier(slot)?;
                if slot != "default" {
                    output.push_str(" slot=\"");
                    output.push_str(slot);
                    output.push('"');
                }
            }
            FrontendProp::Directive { name, .. } => {
                return Err(format!("directive v-{name} is not supported in the MVP"));
            }
        }

        Ok(())
    }

    fn add_binding(&mut self, expression: &str) {
        if self.is_local_path(expression) {
            return;
        }
        if !self.bindings.iter().any(|binding| binding == expression) {
            self.bindings.push(expression.to_string());
        }
    }

    fn compile_expression_bindings(
        &mut self,
        expression: &str,
    ) -> std::result::Result<expression::CompiledExpression, String> {
        let compiled = compile_expression(expression)?;
        for dependency in &compiled.dependencies {
            self.add_binding(dependency);
        }
        Ok(compiled)
    }

    fn is_local_path(&self, expression: &str) -> bool {
        let root = expression.split('.').next().unwrap_or_default();
        self.locals
            .iter()
            .rev()
            .any(|scope| scope.iter().any(|local| local == root))
    }

    fn output_tag(&self, tag: &str) -> std::result::Result<String, String> {
        if self.native_tags.contains(tag) {
            return Ok(tag.to_string());
        }
        if tag == "template" {
            return Ok("view".to_string());
        }
        if let Some(output_tag) = self.components.get(tag) {
            validate_custom_tag(output_tag)?;
            return Ok(output_tag.clone());
        }
        Err(format!("component <{tag}> is not supported in the MVP"))
    }
}

fn parse_event_expression(expression: &str) -> std::result::Result<ParsedEvent, String> {
    let expression = expression.trim();
    let Some(open) = expression.find('(') else {
        validate_path(expression)?;
        return Ok(ParsedEvent {
            handler: expression.to_string(),
            arguments: Vec::new(),
        });
    };
    if !expression.ends_with(')') {
        return Err("event calls must end with `)`".to_string());
    }

    let handler = expression[..open].trim();
    validate_path(handler)?;
    let arguments = split_event_arguments(&expression[open + 1..expression.len() - 1])?
        .into_iter()
        .map(|argument| parse_event_argument(&argument))
        .collect::<std::result::Result<Vec<_>, _>>()?;

    Ok(ParsedEvent {
        handler: handler.to_string(),
        arguments,
    })
}

fn split_event_arguments(arguments: &str) -> std::result::Result<Vec<String>, String> {
    if arguments.trim().is_empty() {
        return Ok(Vec::new());
    }

    let mut result = Vec::new();
    let mut start = 0;
    let mut quote = None;
    let mut escaped = false;
    for (index, character) in arguments.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        if quote.is_some() && character == '\\' {
            escaped = true;
            continue;
        }
        if let Some(active_quote) = quote {
            if character == active_quote {
                quote = None;
            }
            continue;
        }
        match character {
            '\'' | '"' => quote = Some(character),
            ',' => {
                result.push(arguments[start..index].trim().to_string());
                start = index + character.len_utf8();
            }
            '(' | ')' => return Err("nested event calls are not supported yet".to_string()),
            _ => {}
        }
    }
    if quote.is_some() {
        return Err("unterminated string in event arguments".to_string());
    }
    result.push(arguments[start..].trim().to_string());
    if result.iter().any(|argument| argument.is_empty()) {
        return Err("event arguments cannot be empty".to_string());
    }
    Ok(result)
}

fn parse_event_argument(argument: &str) -> std::result::Result<ParsedEventArgument, String> {
    if argument == "$event" {
        return Ok(ParsedEventArgument::Event);
    }
    if argument.starts_with('"') && argument.ends_with('"') {
        let value: String = serde_json::from_str(argument)
            .map_err(|error| format!("invalid event string argument: {error}"))?;
        return Ok(ParsedEventArgument::Literal(serde_json::Value::String(
            value,
        )));
    }
    if argument.starts_with('\'') && argument.ends_with('\'') {
        let value = parse_single_quoted(&argument[1..argument.len() - 1])?;
        return Ok(ParsedEventArgument::Literal(serde_json::Value::String(
            value,
        )));
    }
    if matches!(argument, "true" | "false" | "null") {
        return serde_json::from_str(argument)
            .map(ParsedEventArgument::Literal)
            .map_err(|error| format!("invalid event literal: {error}"));
    }
    if let Ok(value) = serde_json::from_str::<serde_json::Value>(argument) {
        if value.is_number() {
            return Ok(ParsedEventArgument::Literal(value));
        }
    }
    validate_path(argument)?;
    Ok(ParsedEventArgument::Path(argument.to_string()))
}

fn parse_single_quoted(value: &str) -> std::result::Result<String, String> {
    let mut result = String::new();
    let mut characters = value.chars();
    while let Some(character) = characters.next() {
        if character != '\\' {
            result.push(character);
            continue;
        }
        let escaped = characters
            .next()
            .ok_or_else(|| "unterminated escape in event string argument".to_string())?;
        result.push(match escaped {
            '\\' => '\\',
            '\'' => '\'',
            'n' => '\n',
            'r' => '\r',
            't' => '\t',
            _ => return Err(format!("unsupported event string escape \\{escaped}")),
        });
    }
    Ok(result)
}

fn find_for_scope(props: &[FrontendProp]) -> std::result::Result<Option<ForScope>, String> {
    for prop in props {
        if let FrontendProp::Directive {
            name, expression, ..
        } = prop
        {
            if name == "for" {
                let expression = expression
                    .as_deref()
                    .ok_or_else(|| "v-for requires an expression".to_string())?;
                return parse_v_for(expression).map(Some);
            }
        }
    }
    Ok(None)
}

fn parse_v_for(expression: &str) -> std::result::Result<ForScope, String> {
    let (aliases, source) = expression
        .split_once(" in ")
        .or_else(|| expression.split_once(" of "))
        .ok_or_else(|| "v-for must use `item in items` syntax".to_string())?;
    let aliases = aliases.trim().trim_start_matches('(').trim_end_matches(')');
    let mut aliases = aliases.split(',').map(str::trim);
    let item = aliases
        .next()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "v-for requires an item alias".to_string())?;
    let index = aliases.next().unwrap_or("index");
    if aliases.next().is_some() {
        return Err("v-for supports at most item and index aliases".to_string());
    }
    validate_identifier(item)?;
    validate_identifier(index)?;
    let source = source.trim();
    validate_path(source)?;

    Ok(ForScope {
        source: source.to_string(),
        item: item.to_string(),
        index: index.to_string(),
    })
}

fn validate_custom_tag(tag: &str) -> std::result::Result<(), String> {
    if tag.contains('-')
        && tag
            .chars()
            .all(|ch| ch == '-' || ch.is_ascii_lowercase() || ch.is_ascii_digit())
    {
        Ok(())
    } else {
        Err(format!("{tag:?} is not a valid custom component tag"))
    }
}

fn validate_identifier(value: &str) -> std::result::Result<(), String> {
    let mut chars = value.chars();
    let Some(first) = chars.next() else {
        return Err("identifier cannot be empty".to_string());
    };
    if !(first == '_' || first == '$' || first.is_ascii_alphabetic())
        || !chars.all(|ch| ch == '_' || ch == '$' || ch.is_ascii_alphanumeric())
    {
        return Err(format!("{value:?} must be a simple identifier in the MVP"));
    }
    Ok(())
}

fn validate_path(value: &str) -> std::result::Result<(), String> {
    for segment in value.split('.') {
        validate_identifier(segment)?;
    }
    Ok(())
}

fn attach_location(error: String, location: Option<&SourceLocation>) -> String {
    if error.starts_with("at ") {
        return error;
    }
    match location {
        Some(location) => format!(
            "at {}:{}: {error}",
            location.start.line, location.start.column
        ),
        None => error,
    }
}

fn escape_text(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn escape_attribute(value: &str) -> String {
    escape_text(value).replace('"', "&quot;")
}

fn compile(input: &str) -> std::result::Result<String, String> {
    let input: CompileInput =
        serde_json::from_str(input).map_err(|error| format!("invalid compiler input: {error}"))?;
    let output = WechatCodegen::default().compile(input)?;
    serde_json::to_string(&output).map_err(|error| format!("cannot serialize output: {error}"))
}

#[napi]
pub fn compile_template(input: String) -> Result<String> {
    compile(&input).map_err(Error::from_reason)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compiles_interpolation_and_event_to_wechat_markup() {
        let input = r#"{
          "root": {
            "children": [{
              "kind": "element",
              "tag": "view",
              "props": [{"kind":"attribute","name":"class","value":"page"}],
              "children": [
                {"kind":"interpolation","expression":"count"},
                {
                  "kind":"element",
                  "tag":"button",
                  "props":[{
                    "kind":"directive",
                    "name":"on",
                    "argument":"tap",
                    "expression":"counter.increment",
                    "modifiers":[]
                  }],
                  "children":[{"kind":"text","content":"增加"}]
                }
              ]
            }]
          },
          "styles":[".page { padding: 24rpx; }"]
        }"#;

        let output: serde_json::Value = serde_json::from_str(&compile(input).unwrap()).unwrap();
        assert_eq!(
            output["wxml"],
            r#"<view class="page">{{count}}<button bindtap="__e" data-eid="e0">增加</button></view>"#
        );
        assert_eq!(output["bindings"], serde_json::json!(["count"]));
        assert_eq!(
            output["events"],
            serde_json::json!([{
                "id":"e0",
                "handler":"counter.increment",
                "arguments":[],
                "component":false
            }])
        );
    }

    #[test]
    fn rejects_browser_elements() {
        let input = r#"{
          "root":{"children":[{"kind":"element","tag":"div","props":[],"children":[]}]},
          "styles":[]
        }"#;

        assert_eq!(
            compile(input).unwrap_err(),
            "component <div> is not supported in the MVP"
        );
    }

    #[test]
    fn reports_vue_source_location_for_template_errors() {
        let input = r#"{
          "root":{"children":[{
            "kind":"element","tag":"view","props":[],
            "loc":{"start":{"line":1,"column":1,"offset":0},"end":{"line":3,"column":8,"offset":31}},
            "children":[{
              "kind":"element","tag":"div","props":[],"children":[],
              "loc":{"start":{"line":2,"column":3,"offset":9},"end":{"line":2,"column":14,"offset":20}}
            }]
          }]},
          "styles":[]
        }"#;

        assert_eq!(
            compile(input).unwrap_err(),
            "at 2:3: component <div> is not supported in the MVP"
        );
    }

    #[test]
    fn compiles_conditions_loops_models_and_components() {
        let input = r#"{
          "root":{"children":[{
            "kind":"element","tag":"view",
            "props":[{"kind":"directive","name":"if","argument":null,"expression":"visible","modifiers":[]}],
            "children":[
              {"kind":"element","tag":"input","props":[{"kind":"directive","name":"model","argument":null,"expression":"name","modifiers":["trim"]}],"children":[]},
              {"kind":"element","tag":"view","props":[
                {"kind":"directive","name":"for","argument":null,"expression":"(item, rowIndex) in items","modifiers":[]},
                {"kind":"directive","name":"bind","argument":"key","expression":"item.id","modifiers":[]}
              ],"children":[
                {"kind":"interpolation","expression":"item.title"},
                {"kind":"interpolation","expression":"rowIndex"}
              ]},
              {"kind":"element","tag":"SummaryCard","props":[{"kind":"directive","name":"bind","argument":"count","expression":"total","modifiers":[]}],"children":[]}
            ]
          }]},
          "styles":[],
          "components":{"SummaryCard":"summary-card"}
        }"#;

        let output: serde_json::Value = serde_json::from_str(&compile(input).unwrap()).unwrap();
        assert_eq!(
            output["wxml"],
            r#"<view wx:if="{{visible}}"><input value="{{name}}" bindinput="__m" data-mid="m0"></input><view wx:for="{{items}}" wx:for-item="item" wx:for-index="rowIndex" wx:key="id">{{item.title}}{{rowIndex}}</view><summary-card count="{{total}}"></summary-card></view>"#
        );
        assert_eq!(
            output["bindings"],
            serde_json::json!(["visible", "name", "items", "total"])
        );
        assert_eq!(
            output["models"],
            serde_json::json!([{"id":"m0","path":"name","modifiers":["trim"]}])
        );
    }

    #[test]
    fn compiles_event_arguments_component_events_and_slots() {
        let input = r#"{
          "root":{"children":[
            {"kind":"element","tag":"view","props":[{"kind":"directive","name":"for","argument":null,"expression":"(item, itemIndex) in items","modifiers":[]}],"children":[
              {"kind":"element","tag":"button","props":[{"kind":"directive","name":"on","argument":"tap","expression":"select(item.id, itemIndex, 2, 'fixed', $event)","modifiers":[]}],"children":[]}
            ]},
            {"kind":"element","tag":"SummaryCard","props":[{"kind":"directive","name":"on","argument":"change","expression":"handleChange","modifiers":[]}],"children":[
              {"kind":"element","tag":"template","props":[{"kind":"directive","name":"slot","argument":"footer","expression":null,"modifiers":[]}],"children":[{"kind":"text","content":"footer"}]}
            ]}
          ]},
          "styles":[],
          "components":{"SummaryCard":"summary-card"}
        }"#;

        let output: serde_json::Value = serde_json::from_str(&compile(input).unwrap()).unwrap();
        assert_eq!(
            output["wxml"],
            r#"<view wx:for="{{items}}" wx:for-item="item" wx:for-index="itemIndex"><button bindtap="__e" data-eid="e0" data-ea0="{{item.id}}" data-ea1="{{itemIndex}}"></button></view><summary-card bindchange="__e" data-eid="e1"><view slot="footer">footer</view></summary-card>"#
        );
        assert_eq!(output["bindings"], serde_json::json!(["items"]));
        assert_eq!(
            output["events"],
            serde_json::json!([
              {
                "id":"e0",
                "handler":"select",
                "arguments":[
                  {"kind":"dataset","key":"ea0"},
                  {"kind":"dataset","key":"ea1"},
                  {"kind":"literal","value":2},
                  {"kind":"literal","value":"fixed"},
                  {"kind":"event"}
                ],
                "component":false
              },
              {
                "id":"e1",
                "handler":"handleChange",
                "arguments":[],
                "component":true
              }
            ])
        );
    }

    #[test]
    fn compiles_rich_expressions_and_merges_dynamic_class_and_style() {
        let input = r#"{
          "root":{"children":[{
            "kind":"element","tag":"view","props":[
              {"kind":"attribute","name":"class","value":"base"},
              {"kind":"directive","name":"bind","argument":"class","expression":"{ active: selected, disabled: !enabled }","modifiers":[]},
              {"kind":"attribute","name":"style","value":"padding: 8rpx"},
              {"kind":"directive","name":"bind","argument":"style","expression":"{ color: color, fontSize: size + 'rpx' }","modifiers":[]}
            ],"children":[{"kind":"interpolation","expression":"count * 2 + 1"}]
          }]},
          "styles":[]
        }"#;

        let output: serde_json::Value = serde_json::from_str(&compile(input).unwrap()).unwrap();
        assert_eq!(
            output["wxml"],
            r#"<view class="base {{selected ? 'active' : ''}} {{!enabled ? 'disabled' : ''}}" style="padding: 8rpx; color: {{color}}; font-size: {{size + 'rpx'}};">{{count * 2 + 1}}</view>"#
        );
        assert_eq!(
            output["bindings"],
            serde_json::json!(["selected", "enabled", "color", "size", "count"])
        );
    }

    #[test]
    fn preserves_wxml_operators_while_escaping_static_attributes() {
        let input = r#"{
          "root":{"children":[{
            "kind":"element","tag":"view","props":[
              {"kind":"attribute","name":"title","value":"A & B"},
              {"kind":"directive","name":"bind","argument":"data-state","expression":"count > 0 ? count : 0","modifiers":[]},
              {"kind":"directive","name":"if","expression":"count >= 5 && visible","modifiers":[]},
              {"kind":"attribute","name":"class","value":"base"},
              {"kind":"directive","name":"bind","argument":"class","expression":"{ highlighted: selectedId > 0 }","modifiers":[]}
            ],"children":[]
          }]},
          "styles":[]
        }"#;

        let output: serde_json::Value = serde_json::from_str(&compile(input).unwrap()).unwrap();
        assert_eq!(
            output["wxml"],
            r#"<view title="A &amp; B" data-state="{{count > 0 ? count : 0}}" wx:if="{{count >= 5 && visible}}" class="base {{selectedId > 0 ? 'highlighted' : ''}}"></view>"#
        );
        assert_eq!(
            output["bindings"],
            serde_json::json!(["count", "visible", "selectedId"])
        );
    }

    #[test]
    fn compiles_native_tags_show_and_capture_events() {
        let input = r#"{
          "root":{"children":[{
            "kind":"element","tag":"scroll-view","props":[
              {"kind":"attribute","name":"scroll-y","value":null},
              {"kind":"directive","name":"bind","argument":"scroll-top","expression":"offset","modifiers":[]},
              {"kind":"directive","name":"on","argument":"scroll","expression":"handleScroll","modifiers":["capture"]},
              {"kind":"directive","name":"on","argument":"touchmove","expression":"handleTouch","modifiers":["capture","stop"]},
              {"kind":"directive","name":"show","argument":null,"expression":"visible","modifiers":[]}
            ],"children":[]
          }]},
          "styles":[],
          "nativeTags":["scroll-view"]
        }"#;

        let output: serde_json::Value = serde_json::from_str(&compile(input).unwrap()).unwrap();
        assert_eq!(
            output["wxml"],
            r#"<scroll-view scroll-y scroll-top="{{offset}}" capture-bind:scroll="__e" data-eid="e0" capture-catch:touchmove="__e" data-eid="e1" style="{{visible ? '' : 'display: none;'}}"></scroll-view>"#
        );
        assert_eq!(output["bindings"], serde_json::json!(["offset", "visible"]));
    }

    #[test]
    fn rejects_unsupported_event_modifiers() {
        let input = r#"{
          "root":{"children":[{
            "kind":"element","tag":"view","props":[
              {"kind":"directive","name":"on","argument":"tap","expression":"handleTap","modifiers":["prevent"]}
            ],"children":[]
          }]},
          "styles":[]
        }"#;

        assert_eq!(
            compile(input).unwrap_err(),
            "event tap only supports the .stop and .capture modifiers"
        );
    }

    const USER_CHAIN: &str = "((user === null || user === undefined) ? undefined : \
        ((user.profile === null || user.profile === undefined) ? undefined : user.profile.name))";

    #[test]
    fn lowers_optional_chain_and_nullish_in_interpolations() {
        // Regression for the bug report:
        // <view>{{ user?.profile?.name ?? '匿名' }}</view>
        let input = r#"{
          "root":{"children":[{
            "kind":"element","tag":"view","props":[],"children":[
              {"kind":"interpolation","expression":"user?.profile?.name ?? '匿名'",
               "loc":{"start":{"line":2,"column":7}}}
            ]
          }]},
          "styles":[]
        }"#;

        let output: serde_json::Value = serde_json::from_str(&compile(input).unwrap()).unwrap();
        let expected = format!(
            "<view>{{{{(({USER_CHAIN} === null || {USER_CHAIN} === undefined) ? '匿名' : {USER_CHAIN})}}}}</view>"
        );
        assert_eq!(output["wxml"], expected);
        assert_eq!(output["bindings"], serde_json::json!(["user.profile.name"]));
    }

    #[test]
    fn lowers_new_operators_in_if_bind_show_class_and_style() {
        let input = r#"{
          "root":{"children":[{
            "kind":"element","tag":"view","props":[
              {"kind":"directive","name":"if","expression":"user ?? fallback","modifiers":[]},
              {"kind":"directive","name":"bind","argument":"title","expression":"user?.name","modifiers":[]},
              {"kind":"directive","name":"show","expression":"user?.profile?.name","modifiers":[]},
              {"kind":"directive","name":"bind","argument":"class","expression":"{ vip: user?.vip }","modifiers":[]},
              {"kind":"directive","name":"bind","argument":"style","expression":"{ color: theme?.color ?? 'red' }","modifiers":[]}
            ],"children":[]
          }]},
          "styles":[]
        }"#;

        let output: serde_json::Value = serde_json::from_str(&compile(input).unwrap()).unwrap();
        let user_guard = "((user === null || user === undefined) ? undefined : user.name)";
        let vip_guard = "((user === null || user === undefined) ? undefined : user.vip)";
        let theme_guard = "((theme === null || theme === undefined) ? undefined : theme.color)";
        let expected = format!(
            "<view wx:if=\"{{{{((user === null || user === undefined) ? fallback : user)}}}}\" \
             title=\"{{{{{user_guard}}}}}\" \
             class=\"{{{{{vip_guard} ? 'vip' : ''}}}}\" \
             style=\"color: {{{{(({theme_guard} === null || {theme_guard} === undefined) ? 'red' : {theme_guard})}}}}; \
             {{{{{USER_CHAIN} ? '' : 'display: none;'}}}}\"></view>"
        );
        assert_eq!(output["wxml"], expected);
        assert_eq!(
            output["bindings"],
            serde_json::json!([
                "user",
                "fallback",
                "user.name",
                "user.profile.name",
                "user.vip",
                "theme.color"
            ])
        );
    }
}
