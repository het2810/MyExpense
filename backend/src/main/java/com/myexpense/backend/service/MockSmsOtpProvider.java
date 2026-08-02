package com.myexpense.backend.service;

import java.time.Duration;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import com.myexpense.backend.entity.OtpChannel;

/**
 * DEVELOPMENT ONLY. Logs the SMS OTP at WARN, prefixed
 * {@code [DEV OTP STUB]}, instead of sending an SMS (ADR 0033 §2.6).
 * {@code @Profile("!prod")} for the same reason as
 * {@link MockEmailOtpProvider}. The number is masked to its last four digits,
 * as {@link LoggingSmsInviteGateway} does.
 */
@Component
@Profile("!prod")
@ConditionalOnProperty(name = "app.verification.otp.sms-provider", havingValue = "mock")
public class MockSmsOtpProvider implements OtpDeliveryProvider {

    private static final Logger log = LoggerFactory.getLogger(MockSmsOtpProvider.class);

    @Override
    public OtpChannel channel() {
        return OtpChannel.PHONE;
    }

    @Override
    public void deliver(String destination, String code, Duration validity) {
        log.warn("[DEV OTP STUB] Phone verification code for {}: {} (valid {} min)",
                ContactMasking.maskPhone(destination), code, validity.toMinutes());
    }
}
