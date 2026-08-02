package com.myexpense.backend.service;

import java.time.Duration;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import com.myexpense.backend.entity.OtpChannel;

/**
 * DEVELOPMENT ONLY. Logs the email OTP at WARN, prefixed
 * {@code [DEV OTP STUB]}, instead of sending an email (ADR 0033 §2.6).
 *
 * <p>Logging the code is the whole point of this bean: it stands in for the
 * email during local testing, the way {@link LoggingEmailService} does for
 * link tokens. It is therefore {@code @Profile("!prod")}: under the
 * {@code prod} profile this bean does not exist, a {@code mock} setting
 * leaves the channel with no provider, and startup fails instead of leaking
 * codes into production logs.
 */
@Component
@Profile("!prod")
@ConditionalOnProperty(name = "app.verification.otp.email-provider", havingValue = "mock")
public class MockEmailOtpProvider implements OtpDeliveryProvider {

    private static final Logger log = LoggerFactory.getLogger(MockEmailOtpProvider.class);

    @Override
    public OtpChannel channel() {
        return OtpChannel.EMAIL;
    }

    @Override
    public void deliver(String destination, String code, Duration validity) {
        log.warn("[DEV OTP STUB] Email verification code for {}: {} (valid {} min)",
                ContactMasking.maskEmail(destination), code, validity.toMinutes());
    }
}
