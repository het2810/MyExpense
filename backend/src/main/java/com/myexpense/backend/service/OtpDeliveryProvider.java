package com.myexpense.backend.service;

import java.time.Duration;

import com.myexpense.backend.entity.OtpChannel;

/**
 * Delivers one-time codes for one channel (ADR 0033 §2.6).
 *
 * <p>{@link ContactVerificationService} selects one bean per channel; which
 * bean is active is configuration ({@code app.verification.otp.email-provider}
 * / {@code sms-provider}). Today only the {@code mock} implementations exist.
 * An MSG91 implementation is a new bean behind the same property, with no
 * change to the API or the app.
 *
 * <p>Contract for implementations:
 * <ul>
 *   <li>Throw any {@link RuntimeException} when the send fails. The caller
 *       turns it into {@code 503 OTP_DELIVERY_FAILED} and rolls back.</li>
 *   <li>Never log the code, the full destination or any credential, except
 *       the development mocks, whose log line stands in for the message.</li>
 * </ul>
 */
public interface OtpDeliveryProvider {

    OtpChannel channel();

    /**
     * @param destination normalized email (lowercase) or E.164 phone
     * @param code        the 6-digit code in clear text
     * @param validity    how long the code stays valid, for the message copy
     */
    void deliver(String destination, String code, Duration validity);
}
