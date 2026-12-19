#[derive(Debug, Clone, PartialEq)]
enum Token {
    Path(String),
    Literal(String),
    Operator(String),
    LeftParen,
    RightParen,
    Question,
    Colon,
    OptionalChain,
}

struct SpannedToken {
    token: Token,
    start: usize,
    end: usize,
}

pub struct DynamicBinding {
    pub value: String,
    pub dependencies: Vec<String>,
}

pub struct CompiledExpression {
    pub value: String,
    pub dependencies: Vec<String>,
    /// Whether `value` can be embedded as an operand (for example as the
    /// condition of a ternary) without wrapping it in parentheses.
    pub atomic: bool,
}

impl CompiledExpression {
    pub fn operand_value(&self) -> String {
        embed(self.value.clone(), self.atomic)
    }
}

const NULLISH_MIX_ERROR: &str = "cannot mix ?? with || or && without parentheses";

pub fn compile_expression(expression: &str) -> Result<CompiledExpression, String> {
    let source: Vec<char> = expression.trim().chars().collect();
    let tokens = tokenize(&source)?;
    let mut parser = Parser {
        tokens,
        position: 0,
        dependencies: Vec::new(),
    };
    let expr = parser.parse_conditional()?;
    if parser.position != parser.tokens.len() {
        return Err(format!(
            "unexpected token in template expression {:?}",
            parser.tokens[parser.position].token
        ));
    }
    let (value, atomic) = lower(&expr, &source);
    Ok(CompiledExpression {
        value,
        dependencies: parser.dependencies,
        atomic,
    })
}

pub fn compile_class_binding(expression: &str) -> Result<DynamicBinding, String> {
    let expression = expression.trim();
    if !expression.starts_with('{') {
        let compiled = compile_expression(expression)?;
        return Ok(DynamicBinding {
            value: format!("{{{{{}}}}}", compiled.value),
            dependencies: compiled.dependencies,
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
        let compiled = compile_expression(condition)?;
        let condition = compiled.operand_value();
        merge_dependencies(&mut dependencies, compiled.dependencies);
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
        let compiled = compile_expression(expression)?;
        return Ok(DynamicBinding {
            value: format!("{{{{{}}}}}", compiled.value),
            dependencies: compiled.dependencies,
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
        let compiled = compile_expression(value)?;
        merge_dependencies(&mut dependencies, compiled.dependencies);
        fragments.push(format!("{property}: {{{{{}}}}};", compiled.value));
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

fn tokenize(characters: &[char]) -> Result<Vec<SpannedToken>, String> {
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
            let start = index;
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
            tokens.push(SpannedToken {
                token: Token::Literal(characters[start..index].iter().collect()),
                start,
                end: index,
            });
            continue;
        }
        if character.is_ascii_digit()
            || (character == '.'
                && characters
                    .get(index + 1)
                    .is_some_and(|next| next.is_ascii_digit()))
        {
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
            tokens.push(SpannedToken {
                token: Token::Literal(value),
                start,
                end: index,
            });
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
            let token = if matches!(value.as_str(), "true" | "false" | "null" | "undefined") {
                Token::Literal(value)
            } else {
                Token::Path(value)
            };
            tokens.push(SpannedToken {
                token,
                start,
                end: index,
            });
            continue;
        }
        // Optional chaining: `?.` only when followed by an identifier start,
        // so `a ? .5 : 1` stays a ternary with a decimal literal (as in JS).
        if character == '?'
            && characters.get(index + 1) == Some(&'.')
            && characters
                .get(index + 2)
                .is_some_and(|next| is_identifier_start(*next))
        {
            tokens.push(SpannedToken {
                token: Token::OptionalChain,
                start: index,
                end: index + 2,
            });
            index += 2;
            continue;
        }

        let remaining: String = characters[index..].iter().take(3).collect();
        let operator = ["===", "!==", "==", "!=", "<=", ">=", "&&", "||", "??"]
            .into_iter()
            .find(|operator| remaining.starts_with(operator));
        if let Some(operator) = operator {
            tokens.push(SpannedToken {
                token: Token::Operator(operator.to_string()),
                start: index,
                end: index + operator.chars().count(),
            });
            index += operator.chars().count();
            continue;
        }
        let token = match character {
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
        };
        tokens.push(SpannedToken {
            token,
            start: index,
            end: index + 1,
        });
        index += 1;
    }

    if tokens.is_empty() {
        return Err("template expression cannot be empty".to_string());
    }
    Ok(tokens)
}

enum ExprKind {
    Path(String),
    Literal(String),
    Unary(String, Box<Expr>),
    Binary(String, Box<Expr>, Box<Expr>),
    Conditional(Box<Expr>, Box<Expr>, Box<Expr>),
    /// A property path containing `?.` accesses. `guards` holds the plain
    /// dot-path prefix before each optional access, in source order.
    OptionalPath {
        path: String,
        guards: Vec<String>,
    },
}

struct Expr {
    kind: ExprKind,
    start: usize,
    end: usize,
    parenthesized: bool,
}

struct Parser {
    tokens: Vec<SpannedToken>,
    position: usize,
    dependencies: Vec<String>,
}

impl Parser {
    fn peek_token(&self) -> Option<&Token> {
        self.tokens.get(self.position).map(|spanned| &spanned.token)
    }

    fn peek_operator(&self, expected: &str) -> bool {
        matches!(self.peek_token(), Some(Token::Operator(operator)) if operator == expected)
    }

    fn last_end(&self) -> usize {
        self.tokens[self.position - 1].end
    }

    fn add_dependency(&mut self, path: &str) {
        if !self
            .dependencies
            .iter()
            .any(|dependency| dependency == path)
        {
            self.dependencies.push(path.to_string());
        }
    }

    fn parse_conditional(&mut self) -> Result<Expr, String> {
        let condition = self.parse_nullish_or()?;
        if self.consume(&Token::Question) {
            let then_branch = self.parse_conditional()?;
            self.expect(Token::Colon)?;
            let else_branch = self.parse_conditional()?;
            let start = condition.start;
            let end = else_branch.end;
            Ok(Expr {
                kind: ExprKind::Conditional(
                    Box::new(condition),
                    Box::new(then_branch),
                    Box::new(else_branch),
                ),
                start,
                end,
                parenthesized: false,
            })
        } else {
            Ok(condition)
        }
    }

    /// `??` binds tighter than `||` and looser than `&&`, and like JavaScript
    /// it cannot be mixed with `||` or `&&` without parentheses.
    fn parse_nullish_or(&mut self) -> Result<Expr, String> {
        let (mut left, used_and) = self.parse_logical_and()?;
        if self.peek_operator("??") {
            if used_and {
                return Err(NULLISH_MIX_ERROR.to_string());
            }
            while self.consume_operator(&["??"]) {
                let right = self.parse_equality()?;
                left = binary("??", left, right);
            }
            if self.peek_operator("||") || self.peek_operator("&&") {
                return Err(NULLISH_MIX_ERROR.to_string());
            }
        } else {
            while self.consume_operator(&["||"]) {
                let (right, _) = self.parse_logical_and()?;
                left = binary("||", left, right);
                if self.peek_operator("??") {
                    return Err(NULLISH_MIX_ERROR.to_string());
                }
            }
        }
        Ok(left)
    }

    fn parse_logical_and(&mut self) -> Result<(Expr, bool), String> {
        let mut left = self.parse_equality()?;
        let mut used_and = false;
        while self.consume_operator(&["&&"]) {
            used_and = true;
            let right = self.parse_equality()?;
            left = binary("&&", left, right);
        }
        Ok((left, used_and))
    }

    fn parse_equality(&mut self) -> Result<Expr, String> {
        let mut left = self.parse_comparison()?;
        while self.consume_operator(&["==", "!=", "===", "!=="]) {
            let operator = self.last_operator();
            let right = self.parse_comparison()?;
            left = binary(&operator, left, right);
        }
        Ok(left)
    }

    fn parse_comparison(&mut self) -> Result<Expr, String> {
        let mut left = self.parse_additive()?;
        while self.consume_operator(&["<", "<=", ">", ">="]) {
            let operator = self.last_operator();
            let right = self.parse_additive()?;
            left = binary(&operator, left, right);
        }
        Ok(left)
    }

    fn parse_additive(&mut self) -> Result<Expr, String> {
        let mut left = self.parse_multiplicative()?;
        while self.consume_operator(&["+", "-"]) {
            let operator = self.last_operator();
            let right = self.parse_multiplicative()?;
            left = binary(&operator, left, right);
        }
        Ok(left)
    }

    fn parse_multiplicative(&mut self) -> Result<Expr, String> {
        let mut left = self.parse_unary()?;
        while self.consume_operator(&["*", "/", "%"]) {
            let operator = self.last_operator();
            let right = self.parse_unary()?;
            left = binary(&operator, left, right);
        }
        Ok(left)
    }

    fn parse_unary(&mut self) -> Result<Expr, String> {
        if let Some(Token::Operator(operator)) = self.peek_token().cloned()
            && matches!(operator.as_str(), "!" | "+" | "-")
        {
            let start = self.tokens[self.position].start;
            self.position += 1;
            let operand = self.parse_unary()?;
            let end = operand.end;
            return Ok(Expr {
                kind: ExprKind::Unary(operator, Box::new(operand)),
                start,
                end,
                parenthesized: false,
            });
        }
        self.parse_primary()
    }

    fn parse_primary(&mut self) -> Result<Expr, String> {
        let spanned = self.tokens.get(self.position);
        let start = spanned.map_or(0, |spanned| spanned.start);
        let end = spanned.map_or(0, |spanned| spanned.end);
        let expr = match spanned.map(|spanned| spanned.token.clone()) {
            Some(Token::Path(path)) => {
                self.position += 1;
                if matches!(self.peek_token(), Some(Token::OptionalChain)) {
                    let mut full = path;
                    let mut guards = Vec::new();
                    while self.consume(&Token::OptionalChain) {
                        guards.push(full.clone());
                        let segment = match self.peek_token() {
                            Some(Token::Path(segment)) => segment.clone(),
                            _ => {
                                return Err(
                                    "expected a property path after ?. in template expression"
                                        .to_string(),
                                );
                            }
                        };
                        full = format!("{full}.{segment}");
                        self.position += 1;
                    }
                    let end = self.last_end();
                    self.add_dependency(&full);
                    Expr {
                        kind: ExprKind::OptionalPath { path: full, guards },
                        start,
                        end,
                        parenthesized: false,
                    }
                } else {
                    self.add_dependency(&path);
                    Expr {
                        kind: ExprKind::Path(path),
                        start,
                        end,
                        parenthesized: false,
                    }
                }
            }
            Some(Token::Literal(text)) => {
                self.position += 1;
                Expr {
                    kind: ExprKind::Literal(text),
                    start,
                    end,
                    parenthesized: false,
                }
            }
            Some(Token::LeftParen) => {
                self.position += 1;
                let mut inner = self.parse_conditional()?;
                self.expect(Token::RightParen)?;
                inner.start = start;
                inner.end = self.last_end();
                inner.parenthesized = true;
                inner
            }
            other => {
                return Err(format!(
                    "expected a value in template expression, found {other:?}"
                ));
            }
        };
        if matches!(self.peek_token(), Some(Token::OptionalChain)) {
            return Err(
                "optional chaining is only supported on property paths in the MVP".to_string(),
            );
        }
        Ok(expr)
    }

    fn last_operator(&self) -> String {
        match &self.tokens[self.position - 1].token {
            Token::Operator(operator) => operator.clone(),
            _ => unreachable!("consumed token must be an operator"),
        }
    }

    fn consume(&mut self, expected: &Token) -> bool {
        if self.peek_token() == Some(expected) {
            self.position += 1;
            true
        } else {
            false
        }
    }

    fn consume_operator(&mut self, expected: &[&str]) -> bool {
        let Some(Token::Operator(operator)) = self.peek_token() else {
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

fn binary(operator: &str, left: Expr, right: Expr) -> Expr {
    let start = left.start;
    let end = right.end;
    Expr {
        kind: ExprKind::Binary(operator.to_string(), Box::new(left), Box::new(right)),
        start,
        end,
        parenthesized: false,
    }
}

fn contains_special(expr: &Expr) -> bool {
    match &expr.kind {
        ExprKind::OptionalPath { .. } => true,
        ExprKind::Binary(operator, left, right) => {
            operator == "??" || contains_special(left) || contains_special(right)
        }
        ExprKind::Unary(_, operand) => contains_special(operand),
        ExprKind::Conditional(condition, then_branch, else_branch) => {
            contains_special(condition)
                || contains_special(then_branch)
                || contains_special(else_branch)
        }
        ExprKind::Path(_) | ExprKind::Literal(_) => false,
    }
}

/// Lower an expression to WXML-supported syntax. Subtrees without `?.`/`??`
/// are re-emitted verbatim from the source so existing output stays
/// byte-identical; subtrees with them become guarded ternaries, because WXML
/// itself does not support optional chaining or nullish coalescing.
fn lower(expr: &Expr, source: &[char]) -> (String, bool) {
    if !contains_special(expr) {
        let text: String = source[expr.start..expr.end].iter().collect();
        let atomic = expr.parenthesized || !matches!(expr.kind, ExprKind::Conditional(..));
        return (text.trim().to_string(), atomic);
    }
    match &expr.kind {
        ExprKind::Path(path) => (path.clone(), true),
        ExprKind::Literal(text) => (text.clone(), true),
        ExprKind::Unary(operator, operand) => {
            let (value, atomic) = lower(operand, source);
            (format!("{operator}{}", embed(value, atomic)), true)
        }
        ExprKind::Binary(operator, left, right) if operator == "??" => {
            let (left_value, left_atomic) = lower(left, source);
            let (right_value, right_atomic) = lower(right, source);
            let left_value = embed(left_value, left_atomic);
            (
                format!(
                    "(({left_value} === null || {left_value} === undefined) ? {} : {left_value})",
                    embed(right_value, right_atomic)
                ),
                true,
            )
        }
        ExprKind::Binary(operator, left, right) => {
            let (left_value, left_atomic) = lower(left, source);
            let (right_value, right_atomic) = lower(right, source);
            (
                format!(
                    "{} {operator} {}",
                    embed(left_value, left_atomic),
                    embed(right_value, right_atomic)
                ),
                false,
            )
        }
        ExprKind::Conditional(condition, then_branch, else_branch) => {
            let (condition, condition_atomic) = lower(condition, source);
            let (then_branch, then_atomic) = lower(then_branch, source);
            let (else_branch, else_atomic) = lower(else_branch, source);
            (
                format!(
                    "{} ? {} : {}",
                    embed(condition, condition_atomic),
                    embed(then_branch, then_atomic),
                    embed(else_branch, else_atomic)
                ),
                false,
            )
        }
        ExprKind::OptionalPath { path, guards } => {
            let mut value = path.clone();
            for (index, guard) in guards.iter().rev().enumerate() {
                let branch = if index == 0 {
                    value
                } else {
                    format!("({value})")
                };
                value =
                    format!("({guard} === null || {guard} === undefined) ? undefined : {branch}");
            }
            (format!("({value})"), true)
        }
    }
}

fn embed(value: String, atomic: bool) -> String {
    if atomic { value } else { format!("({value})") }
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

    fn analyze_expression(expression: &str) -> Result<Vec<String>, String> {
        compile_expression(expression).map(|compiled| compiled.dependencies)
    }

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

    #[test]
    fn analyzes_optional_chain_and_nullish_coalescing() {
        // Regression cases from the bug report:
        // <view>{{ user?.profile?.name ?? '匿名' }}</view>
        assert_eq!(analyze_expression("user?.name").unwrap(), vec!["user.name"]);
        assert_eq!(analyze_expression("user ?? '匿名'").unwrap(), vec!["user"]);
        assert_eq!(
            analyze_expression("user?.profile?.name ?? '匿名'").unwrap(),
            vec!["user.profile.name"]
        );
        assert_eq!(
            analyze_expression("user.profile?.name").unwrap(),
            vec!["user.profile.name"]
        );
        assert_eq!(
            analyze_expression("user?.profile.name").unwrap(),
            vec!["user.profile.name"]
        );

        // Controls: previously supported syntax must keep working.
        assert_eq!(
            analyze_expression("user.profile.name").unwrap(),
            vec!["user.profile.name"]
        );
        assert_eq!(analyze_expression("user || '匿名'").unwrap(), vec!["user"]);
        assert_eq!(
            analyze_expression("user ? user.name : '匿名'").unwrap(),
            vec!["user", "user.name"]
        );
    }

    #[test]
    fn lowers_optional_chain_and_nullish_to_guarded_ternaries() {
        let compiled = compile_expression("user?.name").unwrap();
        assert_eq!(
            compiled.value,
            "((user === null || user === undefined) ? undefined : user.name)"
        );
        assert!(compiled.atomic);

        let compiled = compile_expression("user ?? '匿名'").unwrap();
        assert_eq!(
            compiled.value,
            "((user === null || user === undefined) ? '匿名' : user)"
        );

        let chain = "((user === null || user === undefined) ? undefined : \
                     ((user.profile === null || user.profile === undefined) ? undefined : user.profile.name))";
        let compiled = compile_expression("user?.profile?.name ?? '匿名'").unwrap();
        assert_eq!(
            compiled.value,
            format!("(({chain} === null || {chain} === undefined) ? '匿名' : {chain})")
        );
        assert_eq!(compiled.dependencies, vec!["user.profile.name"]);

        // Subtrees without the new operators stay verbatim.
        let compiled = compile_expression("count * 2 + 1").unwrap();
        assert_eq!(compiled.value, "count * 2 + 1");
        let compiled = compile_expression("count > 0 ? count : 0").unwrap();
        assert_eq!(compiled.value, "count > 0 ? count : 0");
    }

    #[test]
    fn keeps_ternary_before_decimal_disambiguation() {
        // `? .5` must stay a ternary with a decimal literal, not optional
        // chaining, matching JavaScript's `?.` digit rule.
        let compiled = compile_expression("flag ? .5 : 1").unwrap();
        assert_eq!(compiled.value, "flag ? .5 : 1");
        let compiled = compile_expression("flag ?.5 : 1").unwrap();
        assert_eq!(compiled.value, "flag ?.5 : 1");
        assert!(compile_expression("user?.").is_err());
        assert!(compile_expression("user?.5").is_err());
    }

    #[test]
    fn rejects_unparenthesized_nullish_mixing_like_javascript() {
        for expression in ["a ?? b || c", "a || b ?? c", "a && b ?? c", "a ?? b && c"] {
            assert!(
                compile_expression(expression).is_err(),
                "{expression:?} should be rejected"
            );
        }
        assert!(compile_expression("(a ?? b) || c").is_ok());
        assert!(compile_expression("a ?? (b || c)").is_ok());
        assert!(compile_expression("(a && b) ?? c").is_ok());
        assert!(compile_expression("a ?? (b && c)").is_ok());
        assert!(compile_expression("a ?? b ? c : d").is_ok());

        let compiled = compile_expression("(a ?? b) || c").unwrap();
        assert_eq!(
            compiled.value,
            "((a === null || a === undefined) ? b : a) || c"
        );
        let compiled = compile_expression("a ?? (b || c)").unwrap();
        assert_eq!(
            compiled.value,
            "((a === null || a === undefined) ? (b || c) : a)"
        );
    }

    #[test]
    fn rejects_optional_chaining_on_non_path_bases() {
        assert!(compile_expression("(a || b)?.c").is_err());
        assert!(compile_expression("?.a").is_err());
        assert!(compile_expression("'x'?.y").is_err());
    }

    #[test]
    fn lowers_new_operators_inside_class_and_style_objects() {
        let class = compile_class_binding("{ active: user?.profile?.name ?? fallback }").unwrap();
        let chain = "((user === null || user === undefined) ? undefined : \
                     ((user.profile === null || user.profile === undefined) ? undefined : user.profile.name))";
        assert_eq!(
            class.value,
            format!(
                "{{{{(({chain} === null || {chain} === undefined) ? fallback : {chain}) ? 'active' : ''}}}}"
            )
        );
        assert_eq!(class.dependencies, vec!["user.profile.name", "fallback"]);

        let style = compile_style_binding("{ color: theme?.color ?? 'red' }").unwrap();
        let theme_chain = "((theme === null || theme === undefined) ? undefined : theme.color)";
        assert_eq!(
            style.value,
            format!(
                "color: {{{{(({theme_chain} === null || {theme_chain} === undefined) ? 'red' : {theme_chain})}}}};"
            )
        );
        assert_eq!(style.dependencies, vec!["theme.color"]);
    }
}
