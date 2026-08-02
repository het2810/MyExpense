package com.myexpense.backend.service;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.myexpense.backend.config.AccountLockoutProperties;
import com.myexpense.backend.config.OtpProperties;
import com.myexpense.backend.config.VerificationTokenProperties;
import com.myexpense.backend.dto.request.ChangeEmailRequest;
import com.myexpense.backend.dto.request.ForgotPasswordRequest;
import com.myexpense.backend.dto.request.LoginRequest;
import com.myexpense.backend.dto.request.LogoutRequest;
import com.myexpense.backend.dto.request.RefreshTokenRequest;
import com.myexpense.backend.dto.request.RegisterRequest;
import com.myexpense.backend.dto.request.ResendVerificationRequest;
import com.myexpense.backend.dto.request.ResetPasswordRequest;
import com.myexpense.backend.dto.request.VerifyEmailRequest;
import com.myexpense.backend.dto.response.AuthResponse;
import com.myexpense.backend.dto.response.MessageResponse;
import com.myexpense.backend.dto.response.UserResponse;
import com.myexpense.backend.entity.OtpChannel;
import com.myexpense.backend.entity.User;
import com.myexpense.backend.entity.UserRole;
import com.myexpense.backend.entity.VerificationToken;
import com.myexpense.backend.entity.VerificationTokenType;
import com.myexpense.backend.exception.AccountLockedException;
import com.myexpense.backend.exception.CurrentPasswordIncorrectException;
import com.myexpense.backend.exception.UnauthorizedException;
import com.myexpense.backend.exception.WriteRequestValidationException;
import com.myexpense.backend.exception.EmailAlreadyExistsException;
import com.myexpense.backend.exception.PhoneAlreadyExistsException;
import com.myexpense.backend.exception.InvalidCredentialsException;
import com.myexpense.backend.exception.InvalidRefreshTokenException;
import com.myexpense.backend.exception.RefreshTokenReuseDetectedException;
import com.myexpense.backend.exception.InvalidOrExpiredTokenException;
import com.myexpense.backend.exception.RateLimitExceededException;
import com.myexpense.backend.ratelimit.AuthRateLimitProperties;
import com.myexpense.backend.ratelimit.RateLimiter;
import com.myexpense.backend.repository.UserRepository;
import com.myexpense.backend.repository.UserRoleRepository;
import com.myexpense.backend.repository.VerificationTokenRepository;
import com.myexpense.backend.security.JwtTokenProvider;

/**
 * Orchestrates the 8 auth use cases (docs/api/authentication-api.md).
 * Delegates token issuance/rotation to {@link RefreshTokenService}, reset
 * /verification token handling to {@link VerificationTokenService},
 * default-category seeding to {@link CategoryService}, and outbound email to
 * {@link EmailService} — this class owns the business rules that tie those
 * together (lockout, anti-enumeration, rate limiting), not persistence
 * details.
 */
@Service
public class AuthService {

    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(AuthService.class);

    private static final String USER_ROLE = "USER";
    private static final String DEFAULT_CURRENCY_CODE = "INR";

    // A precomputed BCrypt hash of an arbitrary, unrelated value — not a
    // real credential for any account. Used only so an unknown-email login
    // attempt still pays the cost of a BCrypt comparison, keeping its
    // timing closer to a known-email/wrong-password attempt (defense in
    // depth for the anti-enumeration goal already required elsewhere,
    // docs/architecture/authentication.md §5).
    private static final String DECOY_PASSWORD_HASH =
            "$2a$10$7EqJtq98hPqEX7fNZaFWoOhi5jXHOtF7cqUozWDlOMhFR3f9dRw2K";

    private final UserRepository userRepository;
    private final UserRoleRepository userRoleRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenProvider jwtTokenProvider;
    private final RefreshTokenService refreshTokenService;
    private final VerificationTokenService verificationTokenService;
    private final CategoryService categoryService;
    private final ContactService contactService;
    private final EmailService emailService;
    private final RateLimiter rateLimiter;
    private final AuthRateLimitProperties rateLimitProperties;
    private final AccountLockoutProperties lockoutProperties;
    private final VerificationTokenProperties verificationTokenProperties;
    private final ContactVerificationService contactVerificationService;
    private final VerificationTokenRepository verificationTokenRepository;
    private final OtpProperties otpProperties;

    public AuthService(
            UserRepository userRepository,
            UserRoleRepository userRoleRepository,
            PasswordEncoder passwordEncoder,
            JwtTokenProvider jwtTokenProvider,
            RefreshTokenService refreshTokenService,
            VerificationTokenService verificationTokenService,
            CategoryService categoryService,
            ContactService contactService,
            EmailService emailService,
            RateLimiter rateLimiter,
            AuthRateLimitProperties rateLimitProperties,
            AccountLockoutProperties lockoutProperties,
            VerificationTokenProperties verificationTokenProperties,
            ContactVerificationService contactVerificationService,
            VerificationTokenRepository verificationTokenRepository,
            OtpProperties otpProperties) {
        this.userRepository = userRepository;
        this.userRoleRepository = userRoleRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtTokenProvider = jwtTokenProvider;
        this.refreshTokenService = refreshTokenService;
        this.verificationTokenService = verificationTokenService;
        this.categoryService = categoryService;
        this.contactService = contactService;
        this.emailService = emailService;
        this.rateLimiter = rateLimiter;
        this.rateLimitProperties = rateLimitProperties;
        this.lockoutProperties = lockoutProperties;
        this.verificationTokenProperties = verificationTokenProperties;
        this.contactVerificationService = contactVerificationService;
        this.verificationTokenRepository = verificationTokenRepository;
        this.otpProperties = otpProperties;
    }

    @Transactional
    public UserResponse register(RegisterRequest request) {
        String email = normalizeEmail(request.email());
        enforceAccountLimit("register", email, rateLimitProperties.getRegister());

        if (userRepository.existsByEmail(email)) {
            throw new EmailAlreadyExistsException();
        }
        String phone = request.phone().strip();
        if (userRepository.existsByPhone(phone)) {
            throw new PhoneAlreadyExistsException();
        }

        // ADR 0033 amendment 1: both values were proven on the Sign Up screen
        // before the account exists. Spent here, in this transaction, so a
        // failure further down restores them and one proof makes one account.
        contactVerificationService.consumeSignupProof(OtpChannel.EMAIL, email, request.emailVerificationToken());
        contactVerificationService.consumeSignupProof(OtpChannel.PHONE, phone, request.phoneVerificationToken());

        User user = User.builder()
                .id(UUID.randomUUID())
                .email(email)
                .passwordHash(passwordEncoder.encode(request.password()))
                .firstName(request.firstName())
                .lastName(request.lastName())
                .phone(phone)
                .emailVerified(true)
                .phoneVerified(true)
                .premium(false)
                .defaultCurrencyCode(DEFAULT_CURRENCY_CODE)
                .failedLoginAttempts(0)
                .build();
        // Use the instance save() returns, not the one passed in: the id is
        // assigned rather than generated, so Spring Data treats the entity as
        // non-new and merges, returning a *different* managed instance. Only
        // that one carries the @CreationTimestamp-populated createdAt, which
        // the contract requires in the response (authentication-api.md §1).
        // saveAndFlush, not save: the INSERT would otherwise be deferred to
        // commit — i.e. after this method builds its response — leaving the
        // @CreationTimestamp-populated createdAt still null in the returned
        // DTO, which the contract requires (authentication-api.md §1).
        User saved;
        try {
            saved = userRepository.saveAndFlush(user);
        } catch (org.springframework.dao.DataIntegrityViolationException ex) {
            // Two sign-ups claiming one number at the same moment both pass the
            // pre-check; uq_users_phone decides and the loser gets the 409.
            Throwable cause = ex.getMostSpecificCause();
            if (cause != null && cause.getMessage() != null && cause.getMessage().contains("uq_users_phone")) {
                throw new PhoneAlreadyExistsException();
            }
            throw ex;
        }

        userRoleRepository.save(UserRole.builder().userId(saved.getId()).role(USER_ROLE).build());

        // Seeds the 8 default categories (data-model.md §2.1) — unconditional,
        // with no exemption for test accounts (Project Owner, 2026-10-02). The
        // count has moved 8 -> 7 -> 8: ADR 0018 §2 dropped `Income` (income is
        // not a category), and ADR 0021 §2.1 added `Misc` as the 8th and last
        // entry. All eight are top-level and no subcategory is ever seeded
        // (ADR 0019 §8).
        //
        // THE 8th ROW IS LOAD-BEARING, NOT COSMETIC: `Misc` carries
        // is_protected = true and is DELETE /categories/{id}'s reassignment
        // target. This call is the ONLY thing that creates it for accounts
        // registered from now on — V8__categories_misc_fallback.sql's backfill
        // could only cover accounts that existed when it ran, and
        // CategoryService deliberately never creates the row on demand. An
        // account that skipped it would have every category delete answer 500.
        //
        // Deliberately inside this transaction and NOT guarded by a try/catch:
        // the user row, the role row and the 8 category rows commit together or
        // not at all. A brand-new user cannot collide with either category
        // name-uniqueness index, so a failure here is a real bug, and an
        // account seeded with no categories would be worse than no account —
        // nothing in this phase can repair it. See
        // CategoryService.seedDefaultsFor's Javadoc.
        categoryService.seedDefaultsFor(saved.getId());

        // Friends who already saved this number as a contact now find this
        // account (ruling 2026-11-29). The number is verified (it was just
        // proven), which ruling 2026-12-01 requires. Same transaction.
        contactService.linkExistingContactsToUser(saved.getId(), phone);

        // No verification-link email any more: the email is already verified
        // (ADR 0033 amendment 1). The link endpoints still work for old
        // unverified accounts.

        return toUserResponse(saved, List.of(USER_ROLE));
    }

    // noRollbackFor InvalidCredentialsException: registerFailedAttempt() writes
    // failed_login_attempts (and locked_until once the threshold is hit)
    // immediately before this exception is thrown. Without this, Spring's
    // default rollback-on-RuntimeException undoes that write and the lockout
    // counter never advances past zero — i.e. account lockout silently never
    // triggers (security-architecture.md §5).
    @Transactional(noRollbackFor = InvalidCredentialsException.class)
    public AuthResponse login(LoginRequest request) {
        String email = normalizeEmail(request.email());
        enforceAccountLimit("login", email, rateLimitProperties.getLogin());

        Optional<User> maybeUser = userRepository.findByEmail(email);
        if (maybeUser.isEmpty()) {
            passwordEncoder.matches(request.password(), DECOY_PASSWORD_HASH);
            throw new InvalidCredentialsException();
        }
        User user = maybeUser.get();

        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        if (user.getLockedUntil() != null && user.getLockedUntil().isAfter(now)) {
            throw new AccountLockedException();
        }

        if (!passwordEncoder.matches(request.password(), user.getPasswordHash())) {
            registerFailedAttempt(user, now);
            throw new InvalidCredentialsException();
        }

        user.setFailedLoginAttempts(0);
        user.setLockedUntil(null);
        userRepository.save(user);

        List<String> roles = userRoleRepository.findRolesByUserId(user.getId());
        String accessToken = jwtTokenProvider.generateAccessToken(user.getId(), roles);
        RefreshTokenService.IssuedToken refreshToken = refreshTokenService.issueNewFamily(user.getId());

        return new AuthResponse(accessToken, refreshToken.rawToken(), "Bearer",
                jwtTokenProvider.getAccessTokenTtlSeconds(), toUserResponse(user, roles));
    }

    // noRollbackFor: rotate() revokes the whole token family before throwing on
    // reuse (and revokes an expired token before throwing). This outer
    // transaction is the one that actually commits, so it needs the same rule —
    // otherwise the revocation is rolled back and a replayed token leaves the
    // rest of its family still usable (docs/architecture/authentication.md §2).
    @Transactional(noRollbackFor = { RefreshTokenReuseDetectedException.class, InvalidRefreshTokenException.class })
    public AuthResponse refresh(RefreshTokenRequest request) {
        RefreshTokenService.RotationResult result = refreshTokenService.rotate(request.refreshToken());
        List<String> roles = userRoleRepository.findRolesByUserId(result.userId());
        String accessToken = jwtTokenProvider.generateAccessToken(result.userId(), roles);

        return new AuthResponse(accessToken, result.issuedToken().rawToken(), "Bearer",
                jwtTokenProvider.getAccessTokenTtlSeconds(), null);
    }

    @Transactional
    public void logout(UUID authenticatedUserId, LogoutRequest request) {
        refreshTokenService.revokeForUserIfOwned(authenticatedUserId, request.refreshToken());
    }

    @Transactional
    public MessageResponse forgotPassword(ForgotPasswordRequest request) {
        String email = normalizeEmail(request.email());
        enforceAccountLimit("forgot-password", email, rateLimitProperties.getForgotPassword());

        userRepository.findByEmail(email).ifPresent(user -> {
            String token = verificationTokenService.issue(
                    user.getId(), VerificationTokenType.PASSWORD_RESET,
                    verificationTokenProperties.getPasswordResetTtl());
            emailService.sendPasswordResetEmail(user.getEmail(), user.getFirstName(), token);
        });

        // Identical response regardless of whether the account exists
        // (docs/architecture/authentication.md §5.1).
        return new MessageResponse("If an account exists for this email, a password reset link has been sent.");
    }

    @Transactional
    public MessageResponse resetPassword(ResetPasswordRequest request) {
        VerificationToken token =
                verificationTokenService.consume(request.token(), VerificationTokenType.PASSWORD_RESET);
        User user = userRepository.findById(token.getUserId()).orElseThrow(InvalidOrExpiredTokenException::new);

        user.setPasswordHash(passwordEncoder.encode(request.newPassword()));
        userRepository.save(user);

        // Required side effect: every existing refresh token is revoked
        // (docs/architecture/authentication.md §5.2).
        refreshTokenService.revokeAllForUser(user.getId());

        return new MessageResponse("Password has been reset successfully.");
    }

    @Transactional
    public MessageResponse verifyEmail(VerifyEmailRequest request) {
        VerificationToken token =
                verificationTokenService.consume(request.token(), VerificationTokenType.EMAIL_VERIFICATION);
        User user = userRepository.findById(token.getUserId()).orElseThrow(InvalidOrExpiredTokenException::new);

        user.setEmailVerified(true);
        userRepository.save(user);

        return new MessageResponse("Email verified successfully.");
    }

    @Transactional
    public MessageResponse resendVerification(ResendVerificationRequest request) {
        String email = normalizeEmail(request.email());
        enforceAccountLimit("resend-verification", email, rateLimitProperties.getResendVerification());

        userRepository.findByEmail(email)
                .filter(user -> !user.isEmailVerified())
                .ifPresent(user -> {
                    String token = verificationTokenService.issue(
                            user.getId(), VerificationTokenType.EMAIL_VERIFICATION,
                            verificationTokenProperties.getEmailVerificationTtl());
                    emailService.sendVerificationEmail(user.getEmail(), user.getFirstName(), token);
                });

        // Identical response regardless of whether the account exists or is
        // already verified (docs/architecture/authentication.md §5.1).
        return new MessageResponse("If an account exists and is unverified, a verification link has been sent.");
    }

    /**
     * {@code POST /api/v1/users/me/email} (ADR 0033 amendment 1, ruling
     * 2026-12-01: an email change logs out every device).
     *
     * <p>Requires the current password (rate-limited per user first, so this
     * cannot be used to guess it). The new address starts unverified, the open
     * email code and unused verification links are voided, and every refresh
     * token is revoked. The calling device gets a fresh token pair in the
     * response so it stays signed in; other devices are signed out at their
     * next refresh (their access tokens live at most
     * {@code access-token-ttl-seconds}).
     */
    @Transactional
    public AuthResponse changeEmail(UUID userId, ChangeEmailRequest request) {
        if (userId == null) {
            throw new UnauthorizedException();
        }
        User user = userRepository.findForUpdateById(userId).orElseThrow(UnauthorizedException::new);
        if (!rateLimiter.tryConsume("email-change:" + userId, otpProperties.getEmailChangeCapacity(),
                Duration.ofSeconds(otpProperties.getEmailChangeWindowSeconds()))) {
            throw new RateLimitExceededException();
        }
        if (!passwordEncoder.matches(request.currentPassword(), user.getPasswordHash())) {
            throw new CurrentPasswordIncorrectException();
        }
        String newEmail = normalizeEmail(request.email());
        if (newEmail.equals(user.getEmail())) {
            throw WriteRequestValidationException.emailUnchanged();
        }
        if (userRepository.existsByEmail(newEmail)) {
            throw new EmailAlreadyExistsException();
        }

        user.setEmail(newEmail);
        user.setEmailVerified(false);
        try {
            user = userRepository.saveAndFlush(user);
        } catch (org.springframework.dao.DataIntegrityViolationException ex) {
            throw new EmailAlreadyExistsException();
        }
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        contactVerificationService.invalidateOpenChallenge(userId, OtpChannel.EMAIL);
        verificationTokenRepository.markUnusedAsUsed(userId, VerificationTokenType.EMAIL_VERIFICATION, now);

        refreshTokenService.revokeAllForUser(userId);
        List<String> roles = userRoleRepository.findRolesByUserId(userId);
        String accessToken = jwtTokenProvider.generateAccessToken(userId, roles);
        RefreshTokenService.IssuedToken refreshToken = refreshTokenService.issueNewFamily(userId);
        log.info("Email changed for user {}; all sessions revoked", userId);

        return new AuthResponse(accessToken, refreshToken.rawToken(), "Bearer",
                jwtTokenProvider.getAccessTokenTtlSeconds(), toUserResponse(user, roles));
    }

    private void registerFailedAttempt(User user, OffsetDateTime now) {
        int attempts = user.getFailedLoginAttempts() + 1;
        user.setFailedLoginAttempts(attempts);
        if (attempts >= lockoutProperties.getMaxAttempts()) {
            user.setLockedUntil(now.plusMinutes(lockoutProperties.getDurationMinutes()));
        }
        userRepository.save(user);
    }

    private void enforceAccountLimit(String scope, String email, AuthRateLimitProperties.Tier tier) {
        String key = "account:" + scope + ":" + email;
        boolean allowed = rateLimiter.tryConsume(key, tier.getCapacity(), Duration.ofSeconds(tier.getWindowSeconds()));
        if (!allowed) {
            throw new RateLimitExceededException();
        }
    }

    private String normalizeEmail(String email) {
        return email.trim().toLowerCase(Locale.ROOT);
    }

    private UserResponse toUserResponse(User user, List<String> roles) {
        return new UserResponse(user.getId(), user.getEmail(), user.getFirstName(), user.getLastName(),
                user.isEmailVerified(), roles, user.getCreatedAt());
    }
}
