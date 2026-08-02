package com.myexpense.backend.service;

import java.util.UUID;

import org.springframework.stereotype.Component;

import com.myexpense.backend.exception.VerificationRequiredException;
import com.myexpense.backend.repository.UserRepository;

/**
 * Ruling 2026-12-01 (ADR 0033 amendment 1): the person adding a transaction or
 * a split expense must have a verified email and phone. One indexed primary-key
 * read. Called first by the two create methods.
 */
@Component
public class VerifiedUserGuard {

    private final UserRepository userRepository;

    public VerifiedUserGuard(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    public void requireVerified(UUID userId) {
        if (!userRepository.existsByIdAndEmailVerifiedTrueAndPhoneVerifiedTrue(userId)) {
            throw new VerificationRequiredException();
        }
    }
}
