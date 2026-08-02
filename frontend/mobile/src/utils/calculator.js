/**
 * Pure expression logic for the amount calculator (CalculatorModal).
 *
 * The expression is a plain string of numbers and the binary operators
 * `+ - * /` (e.g. `"120+45.5*2"`). It is built key-by-key through
 * `applyCalculatorKey`, which keeps it well-formed at every step, and is
 * evaluated with normal operator precedence by `evaluateExpression` — a
 * small hand-written parser, never `eval`/`Function`.
 *
 * Amounts are money, so: no unary minus (an expression cannot start with an
 * operator), at most 2 decimal places per number, and results are rounded
 * to the paise.
 */

export const OPERATORS = ['+', '-', '*', '/'];

const MAX_DECIMALS = 2;
const MAX_LENGTH = 40;

function isOperator(char) {
  return OPERATORS.includes(char);
}

/** The number currently being typed (text after the last operator). */
function currentNumber(expression) {
  let index = expression.length - 1;
  while (index >= 0 && !isOperator(expression[index])) {
    index -= 1;
  }
  return expression.slice(index + 1);
}

function decimalsOf(numberText) {
  const dot = numberText.indexOf('.');
  return dot === -1 ? 0 : numberText.length - dot - 1;
}

function appendDigits(expression, digits) {
  const number = currentNumber(expression);
  if (decimalsOf(number) + (number.includes('.') ? digits.length : 0) > MAX_DECIMALS) {
    return expression;
  }
  // "0" followed by a digit replaces the leading zero ("05" -> "5").
  if (number === '0') {
    if (digits === '00') {
      return expression;
    }
    return expression.slice(0, -1) + digits;
  }
  // "00" on an empty number is just "0".
  if (number === '' && digits === '00') {
    return `${expression}0`;
  }
  return expression + digits;
}

/**
 * Rounds to the paise and renders without trailing zeros ("12.50" -> "12.5").
 * @param {number} value
 * @returns {string}
 */
export function formatCalculatorNumber(value) {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  // Normalises -0 to "0".
  return String(rounded === 0 ? 0 : rounded);
}

/**
 * Evaluates an expression with `* /` binding tighter than `+ -`. A trailing
 * operator or dot is ignored, so a half-typed expression still previews.
 * @param {string} expression
 * @returns {number|null} null for an empty expression or division by zero
 */
export function evaluateExpression(expression) {
  let text = expression;
  while (text.length > 0 && (isOperator(text[text.length - 1]) || text.endsWith('.'))) {
    text = text.slice(0, -1);
  }
  if (text === '') {
    return null;
  }

  const tokens = text.match(/\d+(?:\.\d*)?|\.\d+|[+\-*/]/g);
  if (!tokens || tokens.join('') !== text) {
    return null;
  }

  // First pass: fold * and / into terms; second pass: sum the terms.
  const terms = [];
  let sign = 1;
  let term = Number(tokens[0]);
  for (let i = 1; i < tokens.length; i += 2) {
    const operator = tokens[i];
    const operand = Number(tokens[i + 1]);
    if (operator === '*') {
      term *= operand;
    } else if (operator === '/') {
      if (operand === 0) {
        return null;
      }
      term /= operand;
    } else {
      terms.push(sign * term);
      sign = operator === '-' ? -1 : 1;
      term = operand;
    }
  }
  terms.push(sign * term);

  const total = terms.reduce((sum, value) => sum + value, 0);
  return Number.isFinite(total) ? total : null;
}

/** True when the expression contains an operator (i.e. there is math to show). */
export function hasOperator(expression) {
  return OPERATORS.some((operator) => expression.includes(operator));
}

/**
 * Applies one keypad key to the expression and returns the new expression.
 * Keys: '0'-'9', '00', '.', '+', '-', '*', '/', 'backspace', 'clear', '='.
 * @param {string} expression
 * @param {string} key
 * @returns {string}
 */
export function applyCalculatorKey(expression, key) {
  if (key === 'clear') {
    return '';
  }
  if (key === 'backspace') {
    return expression.slice(0, -1);
  }
  if (key === '=') {
    const result = evaluateExpression(expression);
    return result === null ? expression : formatCalculatorNumber(result);
  }
  if (expression.length >= MAX_LENGTH) {
    return expression;
  }

  const last = expression[expression.length - 1];

  if (isOperator(key)) {
    if (expression === '') {
      return expression;
    }
    if (isOperator(last)) {
      return expression.slice(0, -1) + key;
    }
    if (last === '.') {
      return expression.slice(0, -1) + key;
    }
    return expression + key;
  }

  if (key === '.') {
    const number = currentNumber(expression);
    if (number.includes('.')) {
      return expression;
    }
    return number === '' ? `${expression}0.` : `${expression}.`;
  }

  if (/^\d+$/.test(key)) {
    return appendDigits(expression, key);
  }

  return expression;
}

/**
 * Seeds the calculator from the amount field: a plain non-negative number is
 * kept, anything else starts empty.
 * @param {string} amountText
 * @returns {string}
 */
export function expressionFromAmount(amountText) {
  const text = (amountText ?? '').trim();
  if (!/^\d+(?:\.\d{0,2})?$/.test(text)) {
    return '';
  }
  const value = Number(text);
  return value === 0 ? '' : formatCalculatorNumber(value);
}
