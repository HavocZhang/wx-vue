#[derive(Debug, Clone, PartialEq)]
enum Token {
    Path(String),
    Literal,
    Operator(String),
    LeftParen,
    RightParen,
    Question,
    Colon,
}

pub struct DynamicBinding {
    pub value: String,
    pub dependencies: Vec<String>,
}

pub fn analyze_expression(expression: &str) -> Result<Vec<String>, String> {
    let tokens = tokenize(expression)?;
    let mut parser = Parser {
        tokens,
        position: 0,
        dependencies: Vec::new(),
    };
    parser.parse_conditional()?;
    if parser.position != parser.tokens.len() {
        return Err(format!(
            "unexpected token in template expression {:?}",
            parser.tokens[parser.position]
        ));
    }
    Ok(parser.dependencies)
}

pub fn compile_class_binding(expression: &str) -> Result<DynamicBinding, String> {
    let expression = expression.trim();
    if !expression.starts_with('{') {
        return Ok(DynamicBinding {
            value: format!("{{{{{expression}}}}}"),
            dependencies: analyze_expression(expression)?,
        });
    }
    if !expression.ends_with('}') {
        return Err("dynamic class object is missing `}`".to_string());
    }

    let mut fragments = Vec::new();
    let mut dependencies = Vec::new();
    for entry in split_top_level(&expression[1..expression.len() - 1], ',')? {
        if entry.trim().is_empty() {
            continue;
        }
        let (key, condition) = split_property(entry)?;
        let class_name = parse_object_key(key)?;
        if !class_name
            .chars()
            .all(|character| character == '-' || character == '_' || character.is_alphanumeric())
        {
            return Err(format!("{class_name:?} is not a valid dynamic class name"));
        }
        merge_dependencies(&mut dependencies, analyze_expression(condition)?);
        fragments.push(format!("{{{{{condition} ? '{class_name}' : ''}}}}"));
    }

    Ok(DynamicBinding {
        value: fragments.join(" "),
        dependencies,
    })
}

pub fn compile_style_binding(expression: &str) -> Result<DynamicBinding, String> {
    let expression = expression.trim();
    if !expression.starts_with('{') {
        return Ok(DynamicBinding {
            value: format!("{{{{{expression}}}}}"),
            dependencies: analyze_expression(expression)?,
        });
    }
    if !expression.ends_with('}') {
        return Err("dynamic style object is missing `}`".to_string());
    }

    let mut fragments = Vec::new();
    let mut dependencies = Vec::new();
    for entry in split_top_level(&expression[1..expression.len() - 1], ',')? {
        if entry.trim().is_empty() {
            continue;
        }
        let (key, value) = split_property(entry)?;
        let property = camel_to_kebab(&parse_object_key(key)?);
        if !property
            .chars()
            .all(|character| character == '-' || character.is_ascii_alphanumeric())
        {
            return Err(format!(
                "{property:?} is not a valid dynamic style property"
            ));
        }
        merge_dependencies(&mut dependencies, analyze_expression(value)?);
        fragments.push(format!("{property}: {{{{{value}}}}};"));
    }

    Ok(DynamicBinding {
        value: fragments.join(" "),
        dependencies,
    })
}

fn merge_dependencies(target: &mut Vec<String>, source: Vec<String>) {
    for dependency in source {
        if !target.contains(&dependency) {
            target.push(dependency);
        }
    }
}

fn tokenize(expression: &str) -> Result<Vec<Token>, String> {
    let characters: Vec<char> = expression.chars().collect();
    let mut tokens = Vec::new();
    let mut index = 0;

    while index < characters.len() {
        let character = characters[index];
        if character.is_whitespace() {
            index += 1;
            continue;
        }
        if matches!(character, '\'' | '"') {
            let quote = character;
            index += 1;
            let mut escaped = false;
            let mut closed = false;
            while index < characters.len() {
                let current = characters[index];
                index += 1;
                if escaped {
                    escaped = false;
                } else if current == '\\' {
                    escaped = true;
                } else if current == quote {
                    closed = true;
                    break;
                }
            }
            if !closed {
                return Err("unterminated string in template expression".to_string());
            }
            tokens.push(Token::Literal);
            continue;
        }
        if character.is_ascii_digit() {
            let start = index;
            index += 1;
            while index < characters.len()
                && (characters[index].is_ascii_digit() || characters[index] == '.')
            {
                index += 1;
            }
            let value: String = characters[start..index].iter().collect();
            if value.parse::<f64>().is_err() {
                return Err(format!("invalid number {value:?} in template expression"));
            }
            tokens.push(Token::Literal);
            continue;
        }
        if is_identifier_start(character) {
            let start = index;
            index += 1;
            while index < characters.len()
                && (is_identifier_continue(characters[index]) || characters[index] == '.')
            {
                index += 1;
            }
            let value: String = characters[start..index].iter().collect();
            validate_path(&value)?;
            if matches!(value.as_str(), "true" | "false" | "null" | "undefined") {
                tokens.push(Token::Literal);
            } else {
                tokens.push(Token::Path(value));
            }
            continue;
        }

        let remaining: String = characters[index..].iter().take(3).collect();
        let operator = ["===", "!==", "==", "!=", "<=", ">=", "&&", "||"]
            .into_iter()
            .find(|operator| remaining.starts_with(operator));
        if let Some(operator) = operator {
            tokens.push(Token::Operator(operator.to_string()));
            index += operator.chars().count();
            continue;
        }
        tokens.push(match character {
            '+' | '-' | '*' | '/' | '%' | '!' | '<' | '>' => Token::Operator(character.to_string()),
            '(' => Token::LeftParen,
            ')' => Token::RightParen,
            '?' => Token::Question,
            ':' => Token::Colon,
            _ => {
                return Err(format!(
                    "unsupported character {character:?} in template expression"
                ));
            }
        });
        index += 1;
    }

    if tokens.is_empty() {
        return Err("template expression cannot be empty".to_string());
    }
    Ok(tokens)
}

struct Parser {
    tokens: Vec<Token>,
    position: usize,
    dependencies: Vec<String>,
}

impl Parser {
    fn parse_conditional(&mut self) -> Result<(), String> {
        self.parse_logical_or()?;
        if self.consume(&Token::Question) {
            self.parse_conditional()?;
            self.expect(Token::Colon)?;
            self.parse_conditional()?;
        }
        Ok(())
    }

    fn parse_logical_or(&mut self) -> Result<(), String> {
        self.parse_logical_and()?;
        while self.consume_operator(&["||"]) {
            self.parse_logical_and()?;
        }
        Ok(())
    }

    fn parse_logical_and(&mut self) -> Result<(), String> {
        self.parse_equality()?;
        while self.consume_operator(&["&&"]) {
            self.parse_equality()?;
        }
        Ok(())
    }

    fn parse_equality(&mut self) -> Result<(), String> {
        self.parse_comparison()?;
        while self.consume_operator(&["==", "!=", "===", "!=="]) {
            self.parse_comparison()?;
        }
        Ok(())
    }

    fn parse_comparison(&mut self) -> Result<(), String> {
        self.parse_additive()?;
        while self.consume_operator(&["<", "<=", ">", ">="]) {
            self.parse_additive()?;
        }
        Ok(())
    }

    fn parse_additive(&mut self) -> Result<(), String> {
        self.parse_multiplicative()?;
        while self.consume_operator(&["+", "-"]) {
            self.parse_multiplicative()?;
        }
        Ok(())
    }

    fn parse_multiplicative(&mut self) -> Result<(), String> {
        self.parse_unary()?;
        while self.consume_operator(&["*", "/", "%"]) {
            self.parse_unary()?;
        }
        Ok(())
    }

    fn parse_unary(&mut self) -> Result<(), String> {
        if self.consume_operator(&["!", "+", "-"]) {
            return self.parse_unary();
        }
        self.parse_primary()
    }

    fn parse_primary(&mut self) -> Result<(), String> {
        let token = self.tokens.get(self.position).cloned();
        match token {
            Some(Token::Path(path)) => {
                self.position += 1;
                if !self.dependencies.contains(&path) {
                    self.dependencies.push(path);
                }
                Ok(())
            }
            Some(Token::Literal) => {
                self.position += 1;
                Ok(())
            }
            Some(Token::LeftParen) => {
                self.position += 1;
                self.parse_conditional()?;
                self.expect(Token::RightParen)
            }
            other => Err(format!(
                "expected a value in template expression, found {other:?}"
            )),
        }
    }

    fn consume(&mut self, expected: &Token) -> bool {
        if self.tokens.get(self.position) == Some(expected) {
            self.position += 1;
            true
        } else {
            false
        }
    }

    fn consume_operator(&mut self, expected: &[&str]) -> bool {
        let Some(Token::Operator(operator)) = self.tokens.get(self.position) else {
            return false;
        };
        if expected.contains(&operator.as_str()) {
            self.position += 1;
            true
        } else {
            false
        }
    }

    fn expect(&mut self, expected: Token) -> Result<(), String> {
        if self.consume(&expected) {
            Ok(())
        } else {
            Err(format!("expected {expected:?} in template expression"))
        }
    }
}

fn split_top_level(value: &str, delimiter: char) -> Result<Vec<&str>, String> {
    let mut result = Vec::new();
    let mut start = 0;
    let mut depth = 0;
    let mut quote = None;
    let mut escaped = false;
    for (index, character) in value.char_indices() {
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
            '(' => depth += 1,
            ')' => {
                if depth == 0 {
                    return Err("unbalanced parentheses in object binding".to_string());
                }
                depth -= 1;
            }
            current if current == delimiter && depth == 0 => {
                result.push(&value[start..index]);
                start = index + current.len_utf8();
            }
            _ => {}
        }
    }
    if quote.is_some() || depth != 0 {
        return Err("unterminated object binding".to_string());
    }
    result.push(&value[start..]);
    Ok(result)
}

fn split_property(value: &str) -> Result<(&str, &str), String> {
    let parts = split_top_level(value, ':')?;
    let Some((key, rest)) = parts.split_first() else {
        return Err("object binding entry cannot be empty".to_string());
    };
    if rest.is_empty() {
        return Err("object binding entry requires `key: value`".to_string());
    }
    let key_length = key.len();
    Ok((key.trim(), value[key_length + 1..].trim()))
}

fn parse_object_key(value: &str) -> Result<String, String> {
    let value = value.trim();
    if value.starts_with('"') && value.ends_with('"') {
        return serde_json::from_str(value)
            .map_err(|error| format!("invalid object binding key: {error}"));
    }
    if value.starts_with('\'') && value.ends_with('\'') {
        return Ok(value[1..value.len() - 1]
            .replace("\\'", "'")
            .replace("\\\\", "\\"));
    }
    if value.is_empty() {
        return Err("object binding key cannot be empty".to_string());
    }
    Ok(value.to_string())
}

fn camel_to_kebab(value: &str) -> String {
    let mut result = String::new();
    for character in value.chars() {
        if character.is_ascii_uppercase() {
            if !result.is_empty() {
                result.push('-');
            }
            result.push(character.to_ascii_lowercase());
        } else {
            result.push(character);
        }
    }
    result
}

fn is_identifier_start(character: char) -> bool {
    character == '_' || character == '$' || character.is_ascii_alphabetic()
}

fn is_identifier_continue(character: char) -> bool {
    character == '_' || character == '$' || character.is_ascii_alphanumeric()
}

fn validate_path(value: &str) -> Result<(), String> {
    for segment in value.split('.') {
        let mut characters = segment.chars();
        let Some(first) = characters.next() else {
            return Err(format!("{value:?} is not a valid expression path"));
        };
        if !is_identifier_start(first) || !characters.all(is_identifier_continue) {
            return Err(format!("{value:?} is not a valid expression path"));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn analyzes_restricted_expressions() {
        assert_eq!(
            analyze_expression("count > 0 && (enabled ? total + step : fallback)").unwrap(),
            vec!["count", "enabled", "total", "step", "fallback"]
        );
        assert!(analyze_expression("format(count)").is_err());
    }

    #[test]
    fn compiles_dynamic_class_and_style_objects() {
        let class = compile_class_binding("{ active: selected, disabled: !enabled }").unwrap();
        assert_eq!(
            class.value,
            "{{selected ? 'active' : ''}} {{!enabled ? 'disabled' : ''}}"
        );
        assert_eq!(class.dependencies, vec!["selected", "enabled"]);

        let style = compile_style_binding("{ color: color, fontSize: size + 'rpx' }").unwrap();
        assert_eq!(
            style.value,
            "color: {{color}}; font-size: {{size + 'rpx'}};"
        );
        assert_eq!(style.dependencies, vec!["color", "size"]);
    }
}
