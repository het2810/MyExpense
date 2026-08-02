import {
  applyCalculatorKey,
  evaluateExpression,
  expressionFromAmount,
  formatCalculatorNumber,
} from '../calculator';

function press(keys, start = '') {
  return keys.reduce((expression, key) => applyCalculatorKey(expression, key), start);
}

describe('evaluateExpression', () => {
  it('respects operator precedence', () => {
    expect(evaluateExpression('2+3*4')).toBe(14);
    expect(evaluateExpression('10-4/2')).toBe(8);
    expect(evaluateExpression('100-20-30')).toBe(50);
    expect(evaluateExpression('8/2*3')).toBe(12);
  });

  it('ignores a trailing operator or dot', () => {
    expect(evaluateExpression('12+')).toBe(12);
    expect(evaluateExpression('12.')).toBe(12);
  });

  it('returns null for empty input and division by zero', () => {
    expect(evaluateExpression('')).toBeNull();
    expect(evaluateExpression('5/0')).toBeNull();
  });

  it('rejects anything that is not a number/operator expression', () => {
    expect(evaluateExpression('alert(1)')).toBeNull();
    expect(evaluateExpression('1e5')).toBeNull();
  });
});

describe('formatCalculatorNumber', () => {
  it('rounds to the paise and drops trailing zeros', () => {
    expect(formatCalculatorNumber(10 / 3)).toBe('3.33');
    expect(formatCalculatorNumber(12.5)).toBe('12.5');
    expect(formatCalculatorNumber(0.1 + 0.2)).toBe('0.3');
    expect(formatCalculatorNumber(-0)).toBe('0');
  });
});

describe('applyCalculatorKey', () => {
  it('builds an expression and evaluates on =', () => {
    expect(press(['1', '2', '0', '+', '4', '5', '*', '2'])).toBe('120+45*2');
    expect(press(['1', '2', '0', '+', '4', '5', '*', '2', '='])).toBe('210');
  });

  it('does not start with an operator and replaces consecutive operators', () => {
    expect(press(['+'])).toBe('');
    expect(press(['5', '+', '*'])).toBe('5*');
  });

  it('limits a number to one dot and two decimals', () => {
    expect(press(['.', '5'])).toBe('0.5');
    expect(press(['1', '.', '2', '.', '3', '4'])).toBe('1.23');
    expect(press(['1', '.', '00'])).toBe('1.00');
    expect(press(['1', '.', '5', '00'])).toBe('1.5');
  });

  it('handles leading zeros and the 00 key', () => {
    expect(press(['0', '5'])).toBe('5');
    expect(press(['00'])).toBe('0');
    expect(press(['5', '00'])).toBe('500');
    expect(press(['5', '+', '00', '7'])).toBe('5+7');
  });

  it('backspace and clear', () => {
    expect(press(['1', '2', '+', 'backspace'])).toBe('12');
    expect(press(['1', '2', 'clear'])).toBe('');
  });

  it('leaves the expression unchanged on = when it cannot evaluate', () => {
    expect(press(['5', '/', '0', '='])).toBe('5/0');
  });
});

describe('expressionFromAmount', () => {
  it('seeds from a plain amount only', () => {
    expect(expressionFromAmount('250.50')).toBe('250.5');
    expect(expressionFromAmount('')).toBe('');
    expect(expressionFromAmount('0')).toBe('');
    expect(expressionFromAmount('abc')).toBe('');
    expect(expressionFromAmount('1,000')).toBe('');
  });
});
