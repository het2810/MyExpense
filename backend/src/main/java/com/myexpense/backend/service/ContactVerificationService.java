package com.myexpense.backend.service;

import java.nio.charset.StandardCharsets;
import java.security.InvalidKeyException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.EnumMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.myexpense.backend.config.OtpProperties;
import com.myexpense.backend.dto.response.OtpChallengeResponse;
import com.myexpense.backend.dto.response.SignupVerificationResponse;
import com.myexpense.backend.dto.response.UserProfileResponse;
import com.myexpense.backend.entity.OtpChallenge;
import com.myexpense.backend.entity.OtpChannel;
import com.myexpense.backend.entity.OtpPurpose;
import com.myexpense.backend.entity.User;
import com.myexpense.backend.exception.ContactAlreadyVerifiedException;
import com.myexpense.backend.exception.EmailAlreadyExistsException;
import com.myexpense.backend.exception.OtpAttemptsExceededException;
import com.myexpense.backend.exception.OtpDeliveryFailedException;
import com.myexpense.backend.exception.OtpExpiredException;
import com.myexpense.backend.exception.OtpInvalidException;
import com.myexpense.backend.exception.OtpNotRequestedException;
import com.myexpense.backend.exception.OtpResendCooldownException;
import com.myexpense.backend.exception.OtpSendLimitReachedException;
import com.myexpense.backend.exception.OtpVerificationFailedException;
import com.myexpense.backend.exception.PhoneAlreadyExistsException;
import com.myexpense.backend.exception.PhoneNotSetException;
import com.myexpense.backend.exception.RateLimitExceededException;
import com.myexpense.backend.exception.SignupVerificationInvalidException;
import com.myexpense.backend.exception.UnauthorizedException;
import com.myexpense.backend.ratelimit.RateLimiter;
import com.myexpense.backend.repository.EntityInserter;
import com.myexpense.backend.repository.OtpChallengeRepository;
import com.myexpense.backend.repository.UserRepository;
import com.myexpense.backend.security.TokenHasher;

/**
 * Email and phone verification by one-time code (ADR 0033 and amendment 1).
 *
 * <p>Two kinds of challenge share one code pipeline (generate, HMAC, deliver,
 * check, count attempts):
 * <ul>
 *   <li><strong>Account</strong> ({@link #send}, {@link #verify}) — the caller's
 *       own stored email or phone, authenticated. Starts with
 *       {@code SELECT … FOR UPDATE} on the user row, which serializes it with
 *       {@code PATCH /users/me} and with parallel guesses.</li>
 *   <li><strong>Sign-up</strong> ({@link #sendForSignup},
 *       {@link #verifyForSignup}, {@link #consumeSignupProof}) — before the
 *       account exists, so no account is ever created for an unproven email
 *       or number. A correct code yields a one-time proof that
 *       {@code POST /auth/register} spends.</li>
 * </ul>
 *
 * <p>Ruling 2026-12-01: a contact links to an account only once that account's
 * phone is verified, so a successful phone verify is what links friends'
 * existing contacts with that number.
 */
@Service
public class ContactVerificationService {

    private static final Logger log = LoggerFactory.getLogger(ContactVerificationService.class);

    private static final int CODE_DIGITS = 6;
    private static final int CODE_BOUND = 1_000_000;
    private static final String HMAC_ALGORITHM = "HmacSHA256";

    private final SecureRandom secureRandom = new SecureRandom();

    private final UserRepository userRepository;
    private final OtpChallengeRepository challengeRepository;
    private final EntityInserter entityInserter;
    private final RateLimiter rateLimiter;
    private final OtpProperties properties;
    private final UserProfileMapper profileMapper;
    private final ContactService contactService;
    private final Map<OtpChannel, OtpDeliveryProvider> providers;

    public ContactVerificationService(
            UserRepository userRepository,
            OtpChallengeRepository challengeRepository,
            EntityInserter entityInserter,
            RateLimiter rateLimiter,
            OtpProperties properties,
            UserProfileMapper profileMapper,
            ContactService contactService,
            List<OtpDeliveryProvider> deliveryProviders) {
        this.userRepository = userRepository;
        this.challengeRepository = challengeRepository;
        this.entityInserter = entityInserter;
        this.rateLimiter = rateLimiter;
        this.properties = properties;
        this.profileMapper = profileMapper;
        this.contactService = contactService;
        this.providers = indexByChannel(deliveryProviders);
    }

    // ------------------------------------------------------------------
    // Account verification (authenticated)
    // ------------------------------------------------------------------

    /**
     * {@code POST /verification/{channel}/send}. Invalidates the open code,
     * enforces the cooldown and send caps, stores a new hashed code, then
     * delivers it. A delivery failure rolls the whole send back.
     */
    @Transactional
    public OtpChallengeResponse send(UUID userId, OtpChannel channel) {
        User user = lockUser(userId);
        String destination = currentDestination(user, channel);
        if (isVerified(user, channel)) {
            throw new ContactAlreadyVerifiedException();
        }
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        challengeRepository.findFirstByUserIdAndChannelOrderByCreatedAtDesc(userId, channel)
                .ifPresent(latest -> enforceCooldown(latest, now));
        OffsetDateTime windowStart = now.minus(properties.getSendWindow());
        long sentByUser = challengeRepository.countByUserIdAndChannelAndCreatedAtAfter(userId, channel, windowStart);
        enforceSendCaps(sentByUser, destination, windowStart);

        challengeRepository.invalidateOpen(userId, channel, now);
        return issueAndDeliver(OtpPurpose.ACCOUNT, userId, channel, destination, now);
    }

    /**
     * {@code POST /verification/{channel}/verify}. On success marks the
     * challenge verified (so the code can never be reused) and the account's
     * email/phone verified, links contacts for a verified phone, and returns
     * the updated profile.
     *
     * <p>{@code noRollbackFor}: a wrong, expired or exhausted code is recorded
     * on the challenge <em>before</em> the exception is thrown. Rolling that
     * back would reset the attempt counter on every guess.
     */
    @Transactional(noRollbackFor = OtpVerificationFailedException.class)
    public UserProfileResponse verify(UUID userId, OtpChannel channel, String code) {
        enforceVerifyRate("otp-verify:" + channel.getValue() + ":" + userId);
        User user = lockUser(userId);
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);

        OtpChallenge challenge = challengeRepository.findOpen(userId, channel)
                .orElseThrow(OtpNotRequestedException::new);

        // The email/phone changed after this code was sent: it proves nothing
        // about the current value. PATCH /users/me already invalidates on a
        // change; this is the backstop.
        String destination = channel == OtpChannel.EMAIL ? user.getEmail() : user.getPhone();
        if (!challenge.getDestination().equals(destination)) {
            challenge.setInvalidatedAt(now);
            challengeRepository.saveAndFlush(challenge);
            throw new OtpNotRequestedException();
        }

        checkCode(challenge, code, now);

        challenge.setVerifiedAt(now);
        challengeRepository.save(challenge);
        if (channel == OtpChannel.EMAIL) {
            user.setEmailVerified(true);
        } else {
            user.setPhoneVerified(true);
        }
        User saved = userRepository.saveAndFlush(user);
        if (channel == OtpChannel.PHONE) {
            // Ruling 2026-12-01: friends' contacts link only to a verified number.
            contactService.linkExistingContactsToUser(saved.getId(), saved.getPhone());
        }
        log.info("Channel {} verified for user {}", channel.getValue(), userId);
        return profileMapper.toProfileResponse(saved);
    }

    /**
     * Closes the open account challenge for a channel. Called inside the
     * caller's transaction when the email or phone changes.
     */
    public void invalidateOpenChallenge(UUID userId, OtpChannel channel) {
        challengeRepository.invalidateOpen(userId, channel, OffsetDateTime.now(ZoneOffset.UTC));
    }

    // ------------------------------------------------------------------
    // Sign-up verification (unauthenticated, before the account exists)
    // ------------------------------------------------------------------

    /**
     * {@code POST /auth/signup/{channel}/send}. {@code destination} is already
     * normalized (lowercase email / E.164 phone). A value that already belongs
     * to an account is refused with the same 409 registration gives, so no
     * code is ever sent for it.
     *
     * @param clientKey the caller's IP, for the per-IP send bucket
     */
    @Transactional
    public OtpChallengeResponse sendForSignup(OtpChannel channel, String destination, String clientKey) {
        if (!rateLimiter.tryConsume("otp-signup-send-ip:" + clientKey, properties.getSignupSendsPerIpCapacity(),
                Duration.ofSeconds(properties.getSignupSendsPerIpWindowSeconds()))) {
            throw new RateLimitExceededException();
        }
        rejectIfTaken(channel, destination);

        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        challengeRepository.findFirstByPurposeAndChannelAndDestinationOrderByCreatedAtDesc(
                OtpPurpose.SIGNUP, channel, destination).ifPresent(latest -> enforceCooldown(latest, now));
        OffsetDateTime windowStart = now.minus(properties.getSendWindow());
        enforceSendCaps(0, destination, windowStart);

        challengeRepository.invalidateOpenForDestination(OtpPurpose.SIGNUP, channel, destination, now);
        try {
            return issueAndDeliver(OtpPurpose.SIGNUP, null, channel, destination, now);
        } catch (DataIntegrityViolationException ex) {
            // Two sends for one destination at the same instant:
            // uq_otp_challenges_signup_open lets one win; the other is a resend
            // inside the cooldown.
            throw new OtpResendCooldownException(properties.getResendCooldown().toSeconds());
        }
    }

    /**
     * {@code POST /auth/signup/{channel}/verify}. A correct code closes the
     * challenge and returns a one-time proof, valid for
     * {@code signup-proof-ttl-minutes}. Only the proof's hash is stored.
     */
    @Transactional(noRollbackFor = OtpVerificationFailedException.class)
    public SignupVerificationResponse verifyForSignup(OtpChannel channel, String destination, String code) {
        enforceVerifyRate("otp-signup-verify:" + channel.getValue() + ":" + destination);
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);

        OtpChallenge challenge = challengeRepository.findOpenForDestination(OtpPurpose.SIGNUP, channel, destination)
                .orElseThrow(OtpNotRequestedException::new);
        checkCode(challenge, code, now);

        String proof = TokenHasher.generateOpaqueToken();
        Duration proofTtl = Duration.ofMinutes(properties.getSignupProofTtlMinutes());
        challenge.setVerifiedAt(now);
        challenge.setProofHash(TokenHasher.sha256Hex(proof));
        challenge.setProofExpiresAt(now.plus(proofTtl));
        challengeRepository.saveAndFlush(challenge);
        log.info("Sign-up {} verified (challenge {})", channel.getValue(), challenge.getId());
        return new SignupVerificationResponse(proof, proofTtl.toSeconds());
    }

    /**
     * Spends a sign-up proof inside {@code POST /auth/register}'s transaction.
     * Throws the same {@code 400 SIGNUP_VERIFICATION_INVALID} whether the proof
     * is unknown, for another channel or destination, expired or already used.
     * If register fails later, the rollback restores the proof.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void consumeSignupProof(OtpChannel channel, String destination, String proof) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        OtpChallenge challenge = challengeRepository.findByProofHash(TokenHasher.sha256Hex(proof))
                .filter(c -> c.getPurpose() == OtpPurpose.SIGNUP)
                .filter(c -> c.getChannel() == channel)
                .filter(c -> c.getDestination().equals(destination))
                .filter(c -> c.getConsumedAt() == null)
                .filter(c -> c.getProofExpiresAt() != null && c.getProofExpiresAt().isAfter(now))
                .orElseThrow(SignupVerificationInvalidException::new);
        challenge.setConsumedAt(now);
        challengeRepository.saveAndFlush(challenge);
    }

    // ------------------------------------------------------------------
    // Shared pipeline
    // ------------------------------------------------------------------

    private OtpChallengeResponse issueAndDeliver(OtpPurpose purpose, UUID userId, OtpChannel channel,
            String destination, OffsetDateTime now) {
        String code = generateCode();
        UUID challengeId = UUID.randomUUID();
        OtpChallenge challenge = entityInserter.insert(OtpChallenge.builder()
                .id(challengeId)
                .userId(userId)
                .purpose(purpose)
                .channel(channel)
                .destination(destination)
                .codeHash(hashCode(challengeId, destination, code))
                .failedAttempts((short) 0)
                .expiresAt(now.plus(properties.getTtl()))
                .build());

        try {
            providers.get(channel).deliver(destination, code, properties.getTtl());
        } catch (RuntimeException ex) {
            // Never the code or the destination (constitution §23).
            log.warn("OTP delivery failed ({} {}, challenge {}): {}", purpose.getValue(), channel.getValue(),
                    challengeId, ex.getClass().getSimpleName());
            throw new OtpDeliveryFailedException();
        }

        log.info("OTP sent ({} {}, challenge {})", purpose.getValue(), channel.getValue(), challengeId);
        return new OtpChallengeResponse(
                channel.getValue(),
                mask(channel, destination),
                challenge.getExpiresAt(),
                now.plus(properties.getResendCooldown()),
                properties.getTtl().toSeconds(),
                properties.getResendCooldown().toSeconds(),
                CODE_DIGITS,
                properties.getMaxAttempts());
    }

    /**
     * Expiry, then the constant-time comparison. A failure is recorded on the
     * challenge before the exception (callers are {@code noRollbackFor}).
     */
    private void checkCode(OtpChallenge challenge, String code, OffsetDateTime now) {
        if (!challenge.getExpiresAt().isAfter(now)) {
            challenge.setInvalidatedAt(now);
            challengeRepository.saveAndFlush(challenge);
            throw new OtpExpiredException();
        }
        String expectedHash = challenge.getCodeHash();
        String actualHash = hashCode(challenge.getId(), challenge.getDestination(), code);
        if (MessageDigest.isEqual(expectedHash.getBytes(StandardCharsets.US_ASCII),
                actualHash.getBytes(StandardCharsets.US_ASCII))) {
            return;
        }
        int failures = challenge.getFailedAttempts() + 1;
        challenge.setFailedAttempts((short) failures);
        int remaining = properties.getMaxAttempts() - failures;
        if (remaining <= 0) {
            challenge.setInvalidatedAt(now);
        }
        challengeRepository.saveAndFlush(challenge);
        if (remaining <= 0) {
            log.info("OTP attempts exhausted (challenge {})", challenge.getId());
            throw new OtpAttemptsExceededException();
        }
        throw new OtpInvalidException(remaining);
    }

    private void enforceCooldown(OtpChallenge latest, OffsetDateTime now) {
        OffsetDateTime resendAt = latest.getCreatedAt().plus(properties.getResendCooldown());
        if (resendAt.isAfter(now)) {
            throw new OtpResendCooldownException(secondsUntil(now, resendAt));
        }
    }

    /** Per user + channel (account only) and per destination across everyone. */
    private void enforceSendCaps(long sentByUser, String destination, OffsetDateTime windowStart) {
        long sentToDestination = challengeRepository.countByDestinationAndCreatedAtAfter(destination, windowStart);
        if (sentByUser >= properties.getMaxSendsPerWindow()
                || sentToDestination >= properties.getMaxSendsPerWindow()) {
            throw new OtpSendLimitReachedException(properties.getSendWindow().toSeconds());
        }
    }

    private void enforceVerifyRate(String key) {
        if (!rateLimiter.tryConsume(key, properties.getVerifyRequestsCapacity(),
                Duration.ofSeconds(properties.getVerifyRequestsWindowSeconds()))) {
            throw new RateLimitExceededException();
        }
    }

    private void rejectIfTaken(OtpChannel channel, String destination) {
        if (channel == OtpChannel.EMAIL && userRepository.existsByEmail(destination)) {
            throw new EmailAlreadyExistsException();
        }
        if (channel == OtpChannel.PHONE && userRepository.existsByPhone(destination)) {
            throw new PhoneAlreadyExistsException();
        }
    }

    private User lockUser(UUID userId) {
        if (userId == null) {
            throw new UnauthorizedException();
        }
        return userRepository.findForUpdateById(userId).orElseThrow(UnauthorizedException::new);
    }

    private static String currentDestination(User user, OtpChannel channel) {
        if (channel == OtpChannel.EMAIL) {
            return user.getEmail();
        }
        if (user.getPhone() == null || user.getPhone().isBlank()) {
            throw new PhoneNotSetException();
        }
        return user.getPhone();
    }

    private static boolean isVerified(User user, OtpChannel channel) {
        return channel == OtpChannel.EMAIL ? user.isEmailVerified() : user.isPhoneVerified();
    }

    /** Whole seconds, rounded up so a client never retries a moment too early. */
    private static long secondsUntil(OffsetDateTime now, OffsetDateTime later) {
        long millis = Duration.between(now, later).toMillis();
        return Math.max(1, (millis + 999) / 1000);
    }

    private static String mask(OtpChannel channel, String destination) {
        return channel == OtpChannel.EMAIL
                ? ContactMasking.maskEmail(destination)
                : ContactMasking.maskPhone(destination);
    }

    private String generateCode() {
        return String.format("%0" + CODE_DIGITS + "d", secureRandom.nextInt(CODE_BOUND));
    }

    /**
     * Hex HMAC-SHA256 of {@code id:destination:code}. Keyed, so a leaked table
     * cannot be brute-forced offline; bound to the row and destination, so a
     * code never matches a different challenge.
     */
    String hashCode(UUID challengeId, String destination, String code) {
        try {
            Mac mac = Mac.getInstance(HMAC_ALGORITHM);
            mac.init(new SecretKeySpec(properties.getHashSecret().getBytes(StandardCharsets.UTF_8), HMAC_ALGORITHM));
            byte[] digest = mac.doFinal((challengeId + ":" + destination + ":" + code)
                    .getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException | InvalidKeyException ex) {
            // HmacSHA256 is mandatory on every JVM and the key is non-empty
            // (OtpProperties validates it), so this is unreachable.
            throw new IllegalStateException("OTP hashing unavailable", ex);
        }
    }

    private static Map<OtpChannel, OtpDeliveryProvider> indexByChannel(List<OtpDeliveryProvider> deliveryProviders) {
        Map<OtpChannel, OtpDeliveryProvider> byChannel = new EnumMap<>(OtpChannel.class);
        for (OtpDeliveryProvider provider : deliveryProviders) {
            OtpDeliveryProvider previous = byChannel.put(provider.channel(), provider);
            if (previous != null) {
                throw new IllegalStateException("Two OTP delivery providers are active for channel "
                        + provider.channel().getValue() + ": " + previous.getClass().getSimpleName()
                        + " and " + provider.getClass().getSimpleName());
            }
        }
        for (OtpChannel channel : OtpChannel.values()) {
            if (!byChannel.containsKey(channel)) {
                throw new IllegalStateException("No OTP delivery provider is active for channel "
                        + channel.getValue() + ". Check app.verification.otp."
                        + (channel == OtpChannel.EMAIL ? "email" : "sms")
                        + "-provider; the mock providers do not exist under the prod profile.");
            }
        }
        return byChannel;
    }
}
