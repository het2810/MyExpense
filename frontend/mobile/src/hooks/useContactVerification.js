import { useCallback, useEffect } from 'react';
import * as verificationApi from '../api/verificationApi';
import { useProfileStore } from '../store/useProfileStore';
import { useOtpChallenge } from './useOtpChallenge';

/**
 * One-time-code send/verify for the signed-in account's own email or phone —
 * docs/decisions/0033-email-and-phone-otp-verification.md §2.9,
 * api-overview.md §17.
 *
 * The verified flags live on the profile: a successful verify writes the
 * returned profile into useProfileStore, so every screen reading
 * `emailVerified`/`phoneVerified` updates at once.
 *
 * @param {'email' | 'phone'} channel
 */
export function useContactVerification(channel) {
  const applyProfile = useProfileStore((state) => state.applyProfile);
  const otp = useOtpChallenge({
    sendRequest: () => verificationApi.sendVerificationCode(channel),
    verifyRequest: (code) => verificationApi.verifyCode(channel, code),
  });
  const { verifyCode: verifyOtp, errorCode } = otp;

  useEffect(() => {
    if (errorCode === 'CONTACT_ALREADY_VERIFIED') {
      // Verified elsewhere (another device): refresh so the screen shows it.
      useProfileStore.getState().loadProfile({ force: true });
    }
  }, [errorCode]);

  /** @returns {Promise<boolean>} true when the channel is now verified. */
  const verifyCode = useCallback(
    async (code) => {
      const profile = await verifyOtp(code);
      if (!profile) {
        return false;
      }
      applyProfile(profile);
      return true;
    },
    [verifyOtp, applyProfile],
  );

  return { ...otp, verifyCode };
}
