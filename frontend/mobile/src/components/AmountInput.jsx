import React, { useState } from 'react';
import { Keyboard, Pressable } from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';
import { useTheme } from '../theme/useTheme';
import TextInput from './TextInput';
import CalculatorModal from './CalculatorModal';

/**
 * AMOUNT field shared by Add Expense and Split Add Expense: the usual
 * decimal-pad TextInput plus a calculator button that opens CalculatorModal.
 * DONE writes the evaluated result back through `onChangeText`, so callers
 * see it exactly as if the user had typed it.
 */
function AmountInput({ label = 'AMOUNT', value, onChangeText, error, placeholder = '0.00', ...rest }) {
  const theme = useTheme();
  const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);

  const openCalculator = () => {
    Keyboard.dismiss();
    setIsCalculatorOpen(true);
  };

  return (
    <>
      <TextInput
        label={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        keyboardType="decimal-pad"
        error={error}
        rightAccessory={
          <Pressable
            onPress={openCalculator}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Open calculator"
            style={{ marginLeft: theme.space.sm }}
          >
            <CalculatorIcon color={theme.color.accent.text} />
          </Pressable>
        }
        {...rest}
      />
      <CalculatorModal
        visible={isCalculatorOpen}
        initialAmount={value}
        onClose={() => setIsCalculatorOpen(false)}
        onDone={(result) => {
          setIsCalculatorOpen(false);
          onChangeText(result);
        }}
      />
    </>
  );
}

function CalculatorIcon({ color, size = 22 }) {
  const dots = [];
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      dots.push(<Circle key={`${row}-${col}`} cx={8 + col * 4} cy={12 + row * 3.5} r={1.1} fill={color} />);
    }
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={4} y={2} width={16} height={20} rx={2.5} stroke={color} strokeWidth={1.8} fill="none" />
      <Rect x={7} y={5} width={10} height={3.5} rx={0.8} fill={color} />
      {dots}
    </Svg>
  );
}

export default AmountInput;
