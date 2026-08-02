import React, { useEffect, useState } from 'react';
import { Modal, Pressable, Text, View, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/useTheme';
import {
  applyCalculatorKey,
  evaluateExpression,
  expressionFromAmount,
  formatCalculatorNumber,
  hasOperator,
} from '../utils/calculator';

/**
 * Full-screen amount calculator, opened from AmountInput's calculator icon.
 * Seeds from the field's current amount, lets the user type an expression
 * (`120 + 45 × 2`), and on DONE hands back the evaluated result rounded to
 * the paise. All expression rules live in utils/calculator.js. No close
 * button: DONE is the exit; Android back (onRequestClose) dismisses without
 * changing the amount.
 *
 * Key grid (4 × 5):
 *   AC  ÷  ×  ⌫
 *   7   8  9  −
 *   4   5  6  +
 *   1   2  3  =
 *   00  0  .  DONE
 */

const KEY_ROWS = [
  [
    { key: 'clear', label: 'AC', kind: 'function' },
    { key: '/', label: '÷', kind: 'operator', a11y: 'Divide' },
    { key: '*', label: '×', kind: 'operator', a11y: 'Multiply' },
    { key: 'backspace', label: '⌫', kind: 'function', a11y: 'Backspace' },
  ],
  [
    { key: '7', label: '7' },
    { key: '8', label: '8' },
    { key: '9', label: '9' },
    { key: '-', label: '−', kind: 'operator', a11y: 'Minus' },
  ],
  [
    { key: '4', label: '4' },
    { key: '5', label: '5' },
    { key: '6', label: '6' },
    { key: '+', label: '+', kind: 'operator', a11y: 'Plus' },
  ],
  [
    { key: '1', label: '1' },
    { key: '2', label: '2' },
    { key: '3', label: '3' },
    { key: '=', label: '=', kind: 'operator', a11y: 'Equals' },
  ],
  [
    { key: '00', label: '00' },
    { key: '0', label: '0' },
    { key: '.', label: '.', a11y: 'Decimal point' },
    { key: 'done', label: 'DONE', kind: 'done' },
  ],
];

const DISPLAY_SYMBOLS = { '*': ' × ', '/': ' ÷ ', '+': ' + ', '-': ' − ' };

function toDisplay(expression) {
  return expression.replace(/[+\-*/]/g, (operator) => DISPLAY_SYMBOLS[operator]);
}

function CalculatorModal({ visible, initialAmount, onDone, onClose }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const styles = createStyles(theme);
  const [expression, setExpression] = useState('');
  const [error, setError] = useState(null);

  // Re-seed from the field every time the calculator opens.
  useEffect(() => {
    if (visible) {
      setExpression(expressionFromAmount(initialAmount));
      setError(null);
    }
  }, [visible, initialAmount]);

  const preview = hasOperator(expression) ? evaluateExpression(expression) : null;

  const handleDone = () => {
    if (expression === '') {
      onDone('');
      return;
    }
    const result = evaluateExpression(expression);
    if (result === null) {
      setError("Can't divide by zero.");
      return;
    }
    if (result < 0) {
      setError("Amount can't be negative.");
      return;
    }
    onDone(formatCalculatorNumber(result));
  };

  const handleKey = (key) => {
    if (key === 'done') {
      handleDone();
      return;
    }
    setError(null);
    setExpression((prev) => applyCalculatorKey(prev, key));
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.display}>
          <Text
            style={styles.expression}
            numberOfLines={2}
            adjustsFontSizeToFit
            accessibilityLiveRegion="polite"
          >
            {expression === '' ? '0' : toDisplay(expression)}
          </Text>
          {error ? (
            <Text style={styles.error}>{error}</Text>
          ) : preview !== null ? (
            <Text style={styles.preview}>= {formatCalculatorNumber(preview)}</Text>
          ) : null}
        </View>

        <View style={styles.keypad}>
          {KEY_ROWS.map((row, rowIndex) => (
            <View key={rowIndex} style={styles.keyRow}>
              {row.map(({ key, label, kind, a11y }) => (
                <Pressable
                  key={key}
                  onPress={() => handleKey(key)}
                  accessibilityRole="button"
                  accessibilityLabel={a11y ?? label}
                  style={({ pressed }) => [
                    styles.key,
                    kind === 'operator' || kind === 'function' ? styles.keyAlt : null,
                    kind === 'done' ? styles.keyDone : null,
                    pressed ? styles.keyPressed : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.keyLabel,
                      kind === 'operator' ? styles.keyLabelOperator : null,
                      kind === 'done' ? styles.keyLabelDone : null,
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
          ))}
        </View>
      </View>
    </Modal>
  );
}

function createStyles(theme) {
  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: theme.color.background.base,
    },
    display: {
      flex: 1,
      justifyContent: 'flex-end',
      alignItems: 'flex-end',
      paddingHorizontal: theme.space.xxl,
      paddingBottom: theme.space.xxl,
    },
    expression: {
      color: theme.color.text.primary,
      fontSize: 48,
      lineHeight: 58,
      fontWeight: '600',
      textAlign: 'right',
    },
    preview: {
      color: theme.color.text.secondary,
      fontSize: theme.type.h2.fontSize,
      lineHeight: theme.type.h2.lineHeight,
      marginTop: theme.space.sm,
    },
    error: {
      color: theme.color.status.negative,
      fontSize: theme.type.body.fontSize,
      lineHeight: theme.type.body.lineHeight,
      marginTop: theme.space.sm,
    },
    keypad: {
      flex: 1.6,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.color.border.subtle,
    },
    keyRow: {
      flex: 1,
      flexDirection: 'row',
    },
    key: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.color.background.surface,
      borderRightWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: theme.color.border.subtle,
    },
    keyAlt: {
      backgroundColor: theme.color.background.surfaceAlt,
    },
    keyDone: {
      backgroundColor: theme.color.accent.primary,
    },
    keyPressed: {
      opacity: 0.6,
    },
    keyLabel: {
      color: theme.color.text.primary,
      fontSize: 26,
      fontWeight: '500',
    },
    keyLabelOperator: {
      color: theme.color.accent.text,
      fontWeight: '700',
    },
    keyLabelDone: {
      color: theme.color.accent.onPrimary,
      fontSize: theme.type.button.fontSize,
      fontWeight: theme.type.button.fontWeight,
      letterSpacing: 0.6,
    },
  });
}

export default CalculatorModal;
