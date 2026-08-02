import { useEffect, useRef, useState } from 'react';
import { useProfileStore } from '../store/useProfileStore';
import { useCurrentUserProfile } from './useCurrentUserProfile';
import { useContactVerification } from './useContactVerification';
import { toE164 } from '../utils/phoneNumbers';
import { validateEmailOnly } from '../utils/authValidation';

const INVALID_PHONE_MESSAGE = 'Enter a valid mobile number, e.g. 98765 43210.';
const PASSWORD_REQUIRED_MESSAGE = 'Enter your current password to change your email.';

/**
 * The Verify Email / Verify Phone flow (docs/decisions/
 * 0033-email-and-phone-otp-verification.md §2.9), one channel at a time.
 *
 * Steps:
 * - `'status'` — the value on the account is already verified; offers Change.
 * - `'entry'`  — view, add or change the value, then send a code. A changed
 *                value is saved first (PATCH /users/me), which makes it
 *                unverified; an email change also needs the current password.
 * - `'code'`   — enter the 6-digit code (useContactVerification).
 * - `'verified'` — just verified on this screen.
 *
 * @param {'email' | 'phone'} channel
 */
export function useVerifyContactFlow(channel) {
  const isEmail = channel === 'email';
  const profile = useProfileStore((state) => state.profile);
  const savePhone = useProfileStore((state) => state.savePhone);
  const saveEmail = useProfileStore((state) => state.saveEmail);
  const isSavingValue = useProfileStore((state) =>
    isEmail ? state.isSavingEmail : state.isSavingPhone,
  );
  const verification = useContactVerification(channel);
  // Loads the profile if this screen is the first to need it (no-op otherwise).
  useCurrentUserProfile();

  const currentValue = (isEmail ? profile?.email : profile?.phone) ?? '';
  const isVerified = Boolean(isEmail ? profile?.emailVerified : profile?.phoneVerified);

  const [step, setStep] = useState(isVerified ? 'status' : 'entry');
  const [entryValue, setEntryValue] = useState(currentValue);
  const [currentPassword, setCurrentPassword] = useState('');
  const [fieldError, setFieldError] = useState(null);
  const [formError, setFormError] = useState(null);

  // The profile may arrive after mount (first load, or a cache refresh): seed
  // the step and the field from it once, without overwriting what the user typed.
  const hasSeeded = useRef(Boolean(currentValue));
  useEffect(() => {
    if (!hasSeeded.current && currentValue) {
      hasSeeded.current = true;
      setEntryValue((typed) => typed || currentValue);
      setStep(isVerified ? 'status' : 'entry');
    }
  }, [currentValue, isVerified]);

  /** The typed value in the form the server stores, or null when invalid. */
  function normalizeEntry() {
    if (isEmail) {
      const trimmed = entryValue.trim();
      return validateEmailOnly(trimmed).email ? null : trimmed.toLowerCase();
    }
    return toE164(entryValue);
  }

  const normalizedEntry = normalizeEntry();
  const isChangingValue = normalizedEntry != null && normalizedEntry !== currentValue;
  const needsPassword = isEmail && isChangingValue;

  function updateEntryValue(value) {
    setEntryValue(value);
    setFieldError(null);
    setFormError(null);
  }

  function updatePassword(value) {
    setCurrentPassword(value);
    setFormError(null);
  }

  /** Save the value if it changed, then send a code to it. */
  async function submitEntry() {
    setFieldError(null);
    setFormError(null);
    if (normalizedEntry == null) {
      setFieldError(isEmail ? 'Enter a valid email address.' : INVALID_PHONE_MESSAGE);
      return;
    }
    if (isChangingValue) {
      if (needsPassword && !currentPassword) {
        setFormError(PASSWORD_REQUIRED_MESSAGE);
        return;
      }
      const result = isEmail
        ? await saveEmail(normalizedEntry, currentPassword)
        : await savePhone(normalizedEntry);
      if (!result.success) {
        if (result.error) {
          setFormError(result.error);
        }
        return;
      }
      setCurrentPassword('');
      verification.reset();
    }
    // Unchanged and already verified: nothing to send.
    if (!isChangingValue && isVerified) {
      setStep('status');
      return;
    }
    if (await verification.sendCode()) {
      setStep('code');
    } else if (verification.challenge) {
      // Cooldown: a code from earlier on this screen is still usable.
      setStep('code');
    }
  }

  /** @returns {Promise<boolean>} */
  async function submitCode(code) {
    const success = await verification.verifyCode(code);
    if (success) {
      setStep('verified');
    }
    return success;
  }

  /** Code step -> entry step, to change the value or start again. */
  function backToEntry() {
    setEntryValue(currentValue);
    setStep('entry');
  }

  function startChange() {
    setEntryValue(currentValue);
    setStep('entry');
  }

  return {
    step,
    currentValue,
    isVerified,
    entryValue,
    updateEntryValue,
    currentPassword,
    updatePassword,
    needsPassword,
    fieldError,
    formError,
    isSavingValue,
    submitEntry,
    submitCode,
    backToEntry,
    startChange,
    verification,
  };
}
