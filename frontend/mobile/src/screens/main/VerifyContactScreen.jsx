import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  BackHandler,
} from 'react-native';
import { useTheme } from '../../theme/useTheme';
import { useVerifyContactFlow } from '../../hooks/useVerifyContactFlow';
import { useAuthStore } from '../../store/useAuthStore';
import ScreenHeader from '../../components/ScreenHeader';
import Card from '../../components/Card';
import TextInput from '../../components/TextInput';
import PrimaryButton from '../../components/PrimaryButton';
import TextButton from '../../components/TextButton';
import FormMessage from '../../components/FormMessage';
import OtpCodeInput from '../../components/OtpCodeInput';
import VerificationStatusChip from '../../components/VerificationStatusChip';

const CODE_LENGTH = 6;

/** 272 -> "4:32". */
function formatCountdown(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Verify Email / Verify Phone — docs/decisions/
 * 0033-email-and-phone-otp-verification.md §2.9. Replaces PhoneNumberScreen:
 * adding or changing the number happens in this screen's entry step.
 *
 * Entry points:
 * - **Profile → Email / Phone Number** (ProfileStack, `route.params.channel`).
 *   Back leaves the screen, except on the code step, where back (header and
 *   Android hardware) returns to the entry step.
 * - **Mandatory gate** (RootNavigator, `isGate` + `onComplete`; ruling
 *   2026-12-01, ADR 0033 amendment 1): an account whose email or phone is not
 *   verified (or has no phone) verifies before using the app. No skip and no
 *   back; Done/Continue call `onComplete`, and Sign out is the only other way
 *   out, so a user without access to the email/phone is never stuck.
 *
 * @param {{
 *   channel?: 'email' | 'phone',
 *   isGate?: boolean,
 *   onComplete?: Function,
 *   navigation?: object,
 *   route?: object,
 * }} props
 */
function VerifyContactScreen({
  channel: channelProp,
  isGate = false,
  onComplete,
  navigation,
  route,
}) {
  const channel = channelProp ?? route?.params?.channel ?? 'phone';
  const isEmail = channel === 'email';
  const theme = useTheme();
  const styles = createStyles(theme);
  const flow = useVerifyContactFlow(channel);
  const { verification } = flow;
  const [code, setCode] = useState('');

  const noun = isEmail ? 'email' : 'phone number';
  const title = isEmail ? 'Verify Email' : 'Verify Phone';

  function finish() {
    if (onComplete) {
      onComplete();
    } else if (navigation) {
      navigation.goBack();
    }
  }

  async function handleVerify(value) {
    if (value.length !== CODE_LENGTH || verification.isVerifying) {
      return;
    }
    const success = await flow.submitCode(value);
    if (!success) {
      setCode('');
    }
  }

  function handleCodeChange(value) {
    setCode(value);
    // Submits as soon as the 6th digit lands (typed, pasted or autofilled).
    if (value.length === CODE_LENGTH && !verification.isCodeUnusable) {
      handleVerify(value);
    }
  }

  async function handleResend() {
    setCode('');
    await verification.sendCode();
  }

  function handleBackToEntry() {
    setCode('');
    flow.backToEntry();
  }

  // Android hardware back on the code step returns to the entry step.
  const isOnCodeStep = flow.step === 'code';
  useEffect(() => {
    if (!isOnCodeStep) {
      return undefined;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      handleBackToEntry();
      return true;
    });
    return () => subscription.remove();
    // handleBackToEntry only touches state setters and flow actions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnCodeStep]);

  const headerBack = isOnCodeStep
    ? handleBackToEntry
    : !isGate && navigation
      ? () => navigation.goBack()
      : undefined;

  const logout = useAuthStore((state) => state.logout);
  const isLoggingOut = useAuthStore((state) => state.isLoggingOut);

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScreenHeader title={title} onBack={headerBack} />
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        {flow.step === 'status' ? (
          <>
            <Card>
              <Text style={styles.valueLabel}>{isEmail ? 'EMAIL' : 'PHONE NUMBER'}</Text>
              <Text style={styles.value}>{flow.currentValue}</Text>
              <VerificationStatusChip isVerified style={styles.chip} />
            </Card>
            <PrimaryButton label="Done" onPress={finish} style={styles.button} />
            <TextButton
              label={`Change ${noun}`}
              onPress={flow.startChange}
              style={styles.secondaryAction}
            />
          </>
        ) : null}

        {flow.step === 'entry' ? (
          <>
            <Text style={styles.intro}>
              {isEmail
                ? 'We will send a 6-digit code to this email to confirm it is yours.'
                : 'Friends who have this number in their contacts can find you. We will text a 6-digit code to confirm it is yours.'}
            </Text>
            <Card>
              <TextInput
                label={isEmail ? 'EMAIL' : 'PHONE NUMBER'}
                value={flow.entryValue}
                onChangeText={flow.updateEntryValue}
                placeholder={isEmail ? 'you@example.com' : '98765 43210'}
                keyboardType={isEmail ? 'email-address' : 'phone-pad'}
                autoComplete={isEmail ? 'email' : 'tel'}
                editable={!flow.isSavingValue && !verification.isSending}
                error={flow.fieldError}
                helperText={
                  flow.fieldError || isEmail ? undefined : 'Numbers without a country code use +91'
                }
              />
              {flow.currentValue ? (
                <VerificationStatusChip isVerified={flow.isVerified} style={styles.chipInCard} />
              ) : null}
              {flow.needsPassword ? (
                <TextInput
                  label="CURRENT PASSWORD"
                  value={flow.currentPassword}
                  onChangeText={flow.updatePassword}
                  secureTextEntry
                  autoComplete="current-password"
                  editable={!flow.isSavingValue}
                  helperText="Your email is how you sign in, so confirm it is you."
                />
              ) : null}
              <FormMessage message={flow.formError || verification.error} />
            </Card>
            <PrimaryButton
              label="Send code"
              onPress={flow.submitEntry}
              loading={flow.isSavingValue || verification.isSending}
              style={styles.button}
            />
          </>
        ) : null}

        {flow.step === 'code' ? (
          <>
            <Text style={styles.intro}>
              Enter the 6-digit code sent to{' '}
              <Text style={styles.emphasis}>
                {verification.challenge?.destination ?? flow.currentValue}
              </Text>
              .
            </Text>
            <Card>
              <OtpCodeInput
                value={code}
                onChangeText={handleCodeChange}
                length={CODE_LENGTH}
                disabled={verification.isVerifying || verification.isCodeUnusable}
                hasError={Boolean(verification.error)}
              />
              <Text style={styles.timer}>
                {verification.isCodeUnusable
                  ? 'This code can no longer be used. Request a new one.'
                  : `Code expires in ${formatCountdown(verification.expiresInSeconds)}`}
              </Text>
              <FormMessage message={verification.error} style={styles.codeMessage} />
            </Card>
            <PrimaryButton
              label="Verify"
              onPress={() => handleVerify(code)}
              loading={verification.isVerifying}
              disabled={code.length !== CODE_LENGTH || verification.isCodeUnusable}
              style={styles.button}
            />
            <View style={styles.resendRow}>
              {verification.canResend ? (
                <TextButton label="Resend code" onPress={handleResend} />
              ) : (
                <Text style={styles.resendWait}>
                  {verification.isSending
                    ? 'Sending…'
                    : `Resend code in ${formatCountdown(verification.resendInSeconds)}`}
                </Text>
              )}
            </View>
            <TextButton
              label={`Change ${noun}`}
              onPress={handleBackToEntry}
              style={styles.secondaryAction}
            />
          </>
        ) : null}

        {flow.step === 'verified' ? (
          <>
            <Card>
              <Text style={styles.successTitle}>
                {isEmail ? 'Email verified' : 'Phone number verified'}
              </Text>
              <Text style={styles.value}>{flow.currentValue}</Text>
              <VerificationStatusChip isVerified style={styles.chip} />
            </Card>
            <PrimaryButton label={isGate ? 'Continue' : 'Done'} onPress={finish} style={styles.button} />
          </>
        ) : null}

        {isGate && flow.step !== 'verified' && !isLoggingOut ? (
          <TextButton label="Sign out" onPress={logout} style={styles.secondaryAction} />
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function createStyles(theme) {
  return StyleSheet.create({
    flex: {
      flex: 1,
      backgroundColor: theme.color.background.base,
    },
    container: {
      flexGrow: 1,
      paddingHorizontal: theme.space.xl,
      paddingTop: theme.space.md,
      paddingBottom: theme.space.xl,
    },
    intro: {
      color: theme.color.text.secondary,
      fontSize: theme.type.body.fontSize,
      lineHeight: theme.type.body.lineHeight,
      marginBottom: theme.space.lg,
    },
    emphasis: {
      color: theme.color.text.primary,
      fontWeight: '600',
    },
    valueLabel: {
      color: theme.color.text.tertiary,
      fontSize: theme.type.label.fontSize,
      fontWeight: theme.type.label.fontWeight,
      textTransform: theme.type.label.textTransform,
      letterSpacing: theme.type.label.letterSpacing,
      marginBottom: theme.space.xs,
    },
    value: {
      color: theme.color.text.primary,
      fontSize: theme.type.bodyLg.fontSize,
      lineHeight: theme.type.bodyLg.lineHeight,
    },
    successTitle: {
      color: theme.color.accent.text,
      fontSize: theme.type.h2.fontSize,
      fontWeight: theme.type.h2.fontWeight,
      marginBottom: theme.space.sm,
    },
    chip: {
      marginTop: theme.space.md,
    },
    chipInCard: {
      marginTop: -theme.space.sm,
      marginBottom: theme.space.lg,
    },
    timer: {
      color: theme.color.text.tertiary,
      fontSize: theme.type.caption.fontSize,
      textAlign: 'center',
      marginTop: theme.space.lg,
    },
    codeMessage: {
      marginTop: theme.space.md,
      marginBottom: 0,
    },
    button: {
      marginTop: theme.space.xl,
    },
    resendRow: {
      alignItems: 'center',
      marginTop: theme.space.lg,
    },
    resendWait: {
      color: theme.color.text.tertiary,
      fontSize: theme.type.body.fontSize,
    },
    secondaryAction: {
      alignSelf: 'center',
      marginTop: theme.space.lg,
    },
  });
}

export default VerifyContactScreen;
