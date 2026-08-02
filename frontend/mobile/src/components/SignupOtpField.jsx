import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useTheme } from '../theme/useTheme';
import TextInput from './TextInput';
import VerificationStatusChip from './VerificationStatusChip';

const CODE_LENGTH = 6;

/** 272 -> "4:32". */
function formatCountdown(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/**
 * The OTP field the Sign Up screen shows under the email and the phone field
 * once codes are sent (ruling 2026-12-01, ADR 0033 amendment 1). Same
 * underline field as every other input, with a "VERIFY" action where the
 * password fields have "SHOW". Below it: the expiry countdown and Resend.
 * Once verified, it collapses to a VERIFIED chip.
 *
 * @param {{
 *   label: string,
 *   otp: ReturnType<typeof import('../hooks/useSignupVerification').useSignupVerification>,
 *   code: string,
 *   onChangeCode: (code: string) => void,
 *   onVerify: () => void,
 *   onResend: () => void,
 * }} props
 */
function SignupOtpField({ label, otp, code, onChangeCode, onVerify, onResend }) {
  const theme = useTheme();
  const styles = createStyles(theme);

  if (otp.isVerified) {
    return <VerificationStatusChip isVerified style={styles.verifiedChip} />;
  }

  const canVerify = code.length === CODE_LENGTH && !otp.isVerifying && !otp.isCodeUnusable;
  const status = otp.isCodeUnusable
    ? 'This code can no longer be used. Request a new one.'
    : otp.challenge
      ? `Sent to ${otp.challenge.destination} · expires in ${formatCountdown(otp.expiresInSeconds)}`
      : undefined;

  return (
    <View>
      <TextInput
        label={label}
        value={code}
        onChangeText={(text) => onChangeCode(text.replace(/\D/g, '').slice(0, CODE_LENGTH))}
        placeholder="6-digit code"
        keyboardType="number-pad"
        maxLength={CODE_LENGTH}
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        editable={!otp.isVerifying}
        error={otp.error}
        helperText={otp.error ? undefined : status}
        rightAccessory={
          <Pressable
            onPress={canVerify ? onVerify : undefined}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canVerify }}
          >
            <Text style={[styles.action, !canVerify && styles.actionDisabled]}>
              {otp.isVerifying ? 'CHECKING…' : 'VERIFY'}
            </Text>
          </Pressable>
        }
        style={styles.field}
      />
      <View style={styles.resendRow}>
        {otp.canResend ? (
          <Pressable onPress={onResend} hitSlop={8} accessibilityRole="button">
            <Text style={styles.action}>RESEND CODE</Text>
          </Pressable>
        ) : (
          <Text style={styles.resendWait}>
            {otp.isSending ? 'Sending…' : `Resend in ${formatCountdown(otp.resendInSeconds)}`}
          </Text>
        )}
      </View>
    </View>
  );
}

function createStyles(theme) {
  return StyleSheet.create({
    field: {
      marginBottom: theme.space.xs,
    },
    // Same treatment as TextInput's SHOW toggle.
    action: {
      color: theme.color.accent.text,
      fontSize: theme.type.caption.fontSize,
      fontWeight: '700',
      letterSpacing: 0.6,
      marginLeft: theme.space.sm,
    },
    actionDisabled: {
      opacity: 0.5,
    },
    resendRow: {
      alignItems: 'flex-end',
      marginBottom: theme.space.lg,
    },
    resendWait: {
      color: theme.color.text.tertiary,
      fontSize: theme.type.caption.fontSize,
    },
    verifiedChip: {
      marginTop: -theme.space.sm,
      marginBottom: theme.space.lg,
    },
  });
}

export default SignupOtpField;
