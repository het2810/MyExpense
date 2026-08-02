import { useCallback, useRef, useState } from 'react';
import * as authApi from '../api/authApi';
import { useOtpChallenge } from './useOtpChallenge';

/**
 * One channel of the Sign Up screen's compulsory verification (docs/decisions/
 * 0033-email-and-phone-otp-verification.md amendment 1, ruling 2026-12-01).
 * Runs before the account exists: a correct code returns a one-time
 * `verificationToken` that `POST /auth/register` must present.
 *
 * @param {'email' | 'phone'} channel
 */
export function useSignupVerification(channel) {
  // The value the current code was sent to. A ref as well as state so the
  // request functions always read the latest one.
  const destinationRef = useRef(null);
  const [destination, setDestination] = useState(null);
  const [verificationToken, setVerificationToken] = useState(null);

  const otp = useOtpChallenge({
    sendRequest: () => authApi.sendSignupCode(channel, destinationRef.current),
    verifyRequest: (code) => authApi.verifySignupCode(channel, destinationRef.current, code),
  });
  const { sendCode, verifyCode, reset, challenge } = otp;

  /**
   * Sends a code to `value`, unless one was already sent (or verified) for
   * this exact value. Resolves to true when a code for `value` is in hand.
   *
   * @param {string} value normalized email / E.164 phone
   * @returns {Promise<boolean>}
   */
  const start = useCallback(
    async (value) => {
      if (value === destinationRef.current && (challenge || verificationToken)) {
        return true;
      }
      destinationRef.current = value;
      setDestination(value);
      setVerificationToken(null);
      reset();
      return sendCode();
    },
    [challenge, verificationToken, reset, sendCode],
  );

  /** @returns {Promise<boolean>} */
  const verify = useCallback(
    async (code) => {
      const response = await verifyCode(code);
      if (!response || typeof response.verificationToken !== 'string') {
        return false;
      }
      setVerificationToken(response.verificationToken);
      return true;
    },
    [verifyCode],
  );

  /** Drops the code and any proof, e.g. after register refused an expired proof. */
  const clear = useCallback(() => {
    destinationRef.current = null;
    setDestination(null);
    setVerificationToken(null);
    reset();
  }, [reset]);

  return {
    ...otp,
    destination,
    verificationToken,
    isVerified: verificationToken != null,
    start,
    verify,
    clear,
  };
}
