import React, { useRef, useState } from 'react';
import { View, Text, TextInput as RNTextInput, Pressable, StyleSheet } from 'react-native';
import { useTheme } from '../theme/useTheme';

/**
 * Six-box one-time-code field (docs/decisions/
 * 0033-email-and-phone-otp-verification.md §2.9).
 *
 * One real, invisible TextInput sits over the boxes and owns the keyboard,
 * paste and the platform's one-time-code autofill (`oneTimeCode` on iOS,
 * `sms-otp` on Android); the boxes only render its value. Non-digits are
 * dropped and the value is capped at `length`.
 *
 * The box with the caret gets the accent border; every box turns
 * `status.negative` when `hasError`.
 *
 * @param {{
 *   value: string,
 *   onChangeText: (value: string) => void,
 *   length?: number,
 *   disabled?: boolean,
 *   hasError?: boolean,
 *   autoFocus?: boolean,
 * }} props
 */
function OtpCodeInput({
  value,
  onChangeText,
  length = 6,
  disabled = false,
  hasError = false,
  autoFocus = true,
}) {
  const theme = useTheme();
  const styles = createStyles(theme);
  const inputRef = useRef(null);
  const [isFocused, setIsFocused] = useState(false);

  function handleChange(text) {
    onChangeText(text.replace(/\D/g, '').slice(0, length));
  }

  const caretIndex = Math.min(value.length, length - 1);

  return (
    <Pressable
      onPress={() => inputRef.current?.focus()}
      disabled={disabled}
      accessibilityLabel={`Verification code, ${length} digits`}
      style={styles.row}
    >
      {Array.from({ length }, (_, index) => {
        const digit = value[index] ?? '';
        const isActive = isFocused && !disabled && index === caretIndex;
        return (
          <View
            key={index}
            style={[
              styles.box,
              isActive && styles.boxActive,
              hasError && styles.boxError,
              disabled && styles.boxDisabled,
            ]}
          >
            <Text style={styles.digit}>{digit}</Text>
          </View>
        );
      })}
      <RNTextInput
        ref={inputRef}
        value={value}
        onChangeText={handleChange}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        maxLength={length}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        autoFocus={autoFocus}
        editable={!disabled}
        caretHidden
        style={styles.hiddenInput}
      />
    </Pressable>
  );
}

function createStyles(theme) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    box: {
      width: 44,
      height: 54,
      borderRadius: theme.radius.md,
      borderWidth: 1,
      borderColor: theme.color.border.subtle,
      backgroundColor: theme.color.background.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    boxActive: {
      borderColor: theme.color.accent.primary,
    },
    boxError: {
      borderColor: theme.color.status.negative,
    },
    boxDisabled: {
      opacity: 0.5,
    },
    digit: {
      color: theme.color.text.primary,
      fontSize: theme.type.h2.fontSize,
      fontWeight: theme.type.h2.fontWeight,
    },
    // Covers the boxes so a tap anywhere lands on the real input; invisible
    // but still focusable (opacity, not display:none).
    hiddenInput: {
      ...StyleSheet.absoluteFillObject,
      opacity: 0,
      color: 'transparent',
    },
  });
}

export default OtpCodeInput;
