import { useCallback, useEffect, useRef, useState } from 'react';
import { getErrorMessage, isSessionTerminalError } from '../api/errorMessages';
import { isApiError } from '../api/apiError';

/** Codes after which the current code can never succeed: the user must resend. */
const DEAD_CODE_ERRORS = new Set(['OTP_EXPIRED', 'OTP_ATTEMPTS_EXCEEDED', 'OTP_NOT_REQUESTED']);

const TICK_MS = 1000;

/**
 * Seconds left until `deadline` (a local epoch-ms value), never negative.
 *
 * @param {number | null} deadline
 * @param {number} now
 * @returns {number}
 */
function secondsLeft(deadline, now) {
  if (deadline == null) {
    return 0;
  }
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

/**
 * The transient state of one one-time code: send, timers, verify, errors —
 * docs/decisions/0033-email-and-phone-otp-verification.md. Shared by the
 * signed-in flow (useContactVerification) and the Sign Up screen
 * (useSignupVerification); only the two request functions differ.
 *
 * Timers count down from the server's RELATIVE seconds
 * (`expiresInSeconds`/`resendAvailableInSeconds`/`retryAfterSeconds`) taken
 * at receipt, so a wrong device clock cannot skew them.
 *
 * @param {{
 *   sendRequest: () => Promise<object>,
 *   verifyRequest: (code: string) => Promise<object>,
 * }} requests Latest functions are always used, so they may close over props.
 */
export function useOtpChallenge({ sendRequest, verifyRequest }) {
  const requestsRef = useRef({ sendRequest, verifyRequest });
  requestsRef.current = { sendRequest, verifyRequest };

  const [challenge, setChallenge] = useState(null);
  const [expiresAt, setExpiresAt] = useState(null);
  const [resendAt, setResendAt] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [isSending, setIsSending] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState(null);
  const [errorCode, setErrorCode] = useState(null);
  const [attemptsRemaining, setAttemptsRemaining] = useState(null);
  const [isCodeDead, setIsCodeDead] = useState(false);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const isTicking = expiresAt != null || resendAt != null;
  useEffect(() => {
    if (!isTicking) {
      return undefined;
    }
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [isTicking]);

  const expiresInSeconds = secondsLeft(expiresAt, now);
  const resendInSeconds = secondsLeft(resendAt, now);
  const isExpired = challenge != null && expiresInSeconds === 0;

  function fail(requestError) {
    setErrorCode(isApiError(requestError) ? requestError.code : null);
    setError(getErrorMessage(requestError));
  }

  /**
   * Requests a code. Resolves to true when one was sent.
   *
   * @returns {Promise<boolean>}
   */
  const sendCode = useCallback(async () => {
    setIsSending(true);
    setError(null);
    setErrorCode(null);
    try {
      const response = await requestsRef.current.sendRequest();
      if (!isMounted.current) {
        return false;
      }
      const receivedAt = Date.now();
      setChallenge(response);
      setExpiresAt(receivedAt + response.expiresInSeconds * 1000);
      setResendAt(receivedAt + response.resendAvailableInSeconds * 1000);
      setAttemptsRemaining(response.maxAttempts);
      setIsCodeDead(false);
      setIsSending(false);
      return true;
    } catch (sendError) {
      if (!isMounted.current) {
        return false;
      }
      setIsSending(false);
      if (isSessionTerminalError(sendError)) {
        return false;
      }
      const retryAfter = isApiError(sendError) ? sendError.details.retryAfterSeconds : undefined;
      if (typeof retryAfter === 'number') {
        setResendAt(Date.now() + retryAfter * 1000);
      }
      fail(sendError);
      return false;
    }
  }, []);

  /**
   * Checks a 6-digit code. Resolves to the verify response, or null.
   *
   * @param {string} code
   * @returns {Promise<object | null>}
   */
  const verifyCode = useCallback(async (code) => {
    setIsVerifying(true);
    setError(null);
    setErrorCode(null);
    try {
      const response = await requestsRef.current.verifyRequest(code);
      if (!isMounted.current) {
        return null;
      }
      setIsVerifying(false);
      setExpiresAt(null);
      setResendAt(null);
      return response;
    } catch (verifyError) {
      if (!isMounted.current) {
        return null;
      }
      setIsVerifying(false);
      if (isSessionTerminalError(verifyError)) {
        return null;
      }
      const verifyErrorCode = isApiError(verifyError) ? verifyError.code : null;
      const remaining = isApiError(verifyError) ? verifyError.details.attemptsRemaining : undefined;
      if (typeof remaining === 'number') {
        setAttemptsRemaining(remaining);
      }
      if (DEAD_CODE_ERRORS.has(verifyErrorCode)) {
        setIsCodeDead(true);
        setExpiresAt(null);
      }
      fail(verifyError);
      if (verifyErrorCode === 'OTP_INVALID' && typeof remaining === 'number') {
        setError(
          `${getErrorMessage(verifyError)} ${remaining} attempt${remaining === 1 ? '' : 's'} left.`,
        );
      }
      return null;
    }
  }, []);

  /** Forget the current code, e.g. when the value it was sent to changes. */
  const reset = useCallback(() => {
    setChallenge(null);
    setExpiresAt(null);
    setResendAt(null);
    setError(null);
    setErrorCode(null);
    setAttemptsRemaining(null);
    setIsCodeDead(false);
  }, []);

  return {
    challenge,
    sendCode,
    verifyCode,
    reset,
    isSending,
    isVerifying,
    error,
    errorCode,
    attemptsRemaining,
    expiresInSeconds,
    resendInSeconds,
    canResend: !isSending && resendInSeconds === 0,
    // The code on screen can no longer succeed: expired, exhausted or replaced.
    isCodeUnusable: isCodeDead || isExpired,
  };
}
