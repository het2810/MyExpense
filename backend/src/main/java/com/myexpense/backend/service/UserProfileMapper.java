package com.myexpense.backend.service;

import org.springframework.stereotype.Component;

import com.myexpense.backend.dto.response.UserProfileResponse;
import com.myexpense.backend.entity.User;

/**
 * {@code User} → {@code UserProfileResponse} (api-overview.md §2.1). Shared by
 * {@link UserService} and {@link ContactVerificationService}, whose verify
 * endpoints answer with the updated profile (ADR 0033 §2.8).
 */
@Component
public class UserProfileMapper {

    public UserProfileResponse toProfileResponse(User user) {
        return new UserProfileResponse(
                user.getId(),
                user.getEmail(),
                user.getPhone(),
                user.getFirstName(),
                user.getLastName(),
                user.isEmailVerified(),
                user.isPhoneVerified(),
                user.isPremium(),
                user.getDefaultCurrencyCode(),
                user.getTimeZone(),
                user.getCreatedAt());
    }
}
