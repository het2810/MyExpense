package com.myexpense.backend.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.annotation.Transactional;

import com.myexpense.backend.config.OtpProperties;
import com.myexpense.backend.dto.response.OtpChallengeResponse;
import com.myexpense.backend.dto.response.UserProfileResponse;
import com.myexpense.backend.entity.OtpChallenge;
import com.myexpense.backend.entity.OtpChannel;
import com.myexpense.backend.entity.User;
import com.myexpense.backend.exception.ContactAlreadyVerifiedException;
import com.myexpense.backend.exception.OtpAttemptsExceededException;
import com.myexpense.backend.exception.OtpDeliveryFailedException;
import com.myexpense.backend.exception.OtpExpiredException;
import com.myexpense.backend.exception.OtpInvalidException;
import com.myexpense.backend.exception.OtpNotRequestedException;
import com.myexpense.backend.exception.OtpResendCooldownException;
import com.myexpense.backend.exception.OtpSendLimitReachedException;
import com.myexpense.backend.exception.OtpVerificationFailedException;
import com.myexpense.backend.exception.PhoneNotSetException;
import com.myexpense.backend.ratelimit.RateLimiter;
import com.myexpense.backend.repository.EntityInserter;
import com.myexpense.backend.repository.OtpChallengeRepository;
import com.myexpense.backend.repository.UserRepository;

/**
 * ADR 0033 §2.2–§2.6. Mocks only — no Spring, no database. The partial unique
 * index and the row lock are exercised only by a real boot.
 */
class ContactVerificationServiceTest {

    private static final UUID USER_ID = UUID.fromString("00000000-0000-0000-0000-0000000000b1");
    private static final String EMAIL = "het@example.com";
    private static final String PHONE = "+919876543210";

    private UserRepository userRepository;
    private OtpChallengeRepository challengeRepository;
    private EntityInserter entityInserter;
    private RateLimiter rateLimiter;
    private OtpProperties properties;
    private CapturingProvider emailProvider;
    private CapturingProvider smsProvider;
    private ContactService contactService;
    private ContactVerificationService service;
    private User user;

    @BeforeEach
    void setUp() {
        userRepository = mock(UserRepository.class);
        challengeRepository = mock(OtpChallengeRepository.class);
        entityInserter = mock(EntityInserter.class);
        rateLimiter = mock(RateLimiter.class);
        contactService = mock(ContactService.class);
        properties = new OtpProperties();
        properties.setHashSecret("0123456789abcdef0123456789abcdef-test-only");
        emailProvider = new CapturingProvider(OtpChannel.EMAIL);
        smsProvider = new CapturingProvider(OtpChannel.PHONE);

        user = User.builder().id(USER_ID).email(EMAIL).phone(PHONE).build();
        when(userRepository.findForUpdateById(USER_ID)).thenReturn(Optional.of(user));
        when(userRepository.saveAndFlush(any(User.class))).thenAnswer(inv -> inv.getArgument(0));
        when(entityInserter.insert(any())).thenAnswer(inv -> inv.getArgument(0));
        when(rateLimiter.tryConsume(anyString(), anyInt(), any(Duration.class))).thenReturn(true);
        when(challengeRepository.findFirstByUserIdAndChannelOrderByCreatedAtDesc(any(), any()))
                .thenReturn(Optional.empty());

        service = new ContactVerificationService(userRepository, challengeRepository, entityInserter, rateLimiter,
                properties, new UserProfileMapper(), contactService, List.of(emailProvider, smsProvider));
    }

    // --- send ---------------------------------------------------------------

    @Test
    void sendStoresOnlyAHashAndDeliversASixDigitCode() {
        OtpChallengeResponse response = service.send(USER_ID, OtpChannel.EMAIL);

        String code = emailProvider.lastCode;
        assertNotNull(code);
        assertTrue(code.matches("^\\d{6}$"));
        assertEquals(EMAIL, emailProvider.lastDestination);

        OtpChallenge stored = lastInserted();
        assertNotEquals(code, stored.getCodeHash());
        assertFalse(stored.getCodeHash().contains(code));
        assertTrue(stored.getCodeHash().matches("^[0-9a-f]{64}$"));
        assertEquals(EMAIL, stored.getDestination());

        assertEquals("email", response.channel());
        assertEquals("h***@example.com", response.destination());
        assertEquals(6, response.codeLength());
        assertEquals(5, response.maxAttempts());
        long ttlSeconds = Duration.between(OffsetDateTime.now(ZoneOffset.UTC), stored.getExpiresAt()).toSeconds();
        assertTrue(ttlSeconds > 290 && ttlSeconds <= 300, "ttl=" + ttlSeconds);
        // The open code is invalidated before the new one is stored.
        verify(challengeRepository).invalidateOpen(eq(USER_ID), eq(OtpChannel.EMAIL), any());
    }

    @Test
    void sendRoutesPhoneCodesToTheSmsProvider() {
        service.send(USER_ID, OtpChannel.PHONE);
        assertEquals(PHONE, smsProvider.lastDestination);
        assertNull(emailProvider.lastCode);
    }

    @Test
    void sendWithinCooldownIsRejectedWithRetryAfter() {
        OtpChallenge recent = OtpChallenge.builder()
                .createdAt(OffsetDateTime.now(ZoneOffset.UTC).minusSeconds(20)).build();
        when(challengeRepository.findFirstByUserIdAndChannelOrderByCreatedAtDesc(USER_ID, OtpChannel.EMAIL))
                .thenReturn(Optional.of(recent));

        OtpResendCooldownException ex = assertThrows(OtpResendCooldownException.class,
                () -> service.send(USER_ID, OtpChannel.EMAIL));
        long retryAfter = (long) ex.getDetails().get("retryAfterSeconds");
        assertTrue(retryAfter > 0 && retryAfter <= 40, "retryAfter=" + retryAfter);
        assertNull(emailProvider.lastCode);
    }

    @Test
    void sendOverTheUserWindowCapIsRejected() {
        when(challengeRepository.countByUserIdAndChannelAndCreatedAtAfter(eq(USER_ID), eq(OtpChannel.EMAIL), any()))
                .thenReturn(5L);
        assertThrows(OtpSendLimitReachedException.class, () -> service.send(USER_ID, OtpChannel.EMAIL));
        assertNull(emailProvider.lastCode);
    }

    @Test
    void sendOverTheDestinationWindowCapIsRejected() {
        when(challengeRepository.countByDestinationAndCreatedAtAfter(eq(PHONE), any())).thenReturn(5L);
        assertThrows(OtpSendLimitReachedException.class, () -> service.send(USER_ID, OtpChannel.PHONE));
    }

    @Test
    void sendForAnAlreadyVerifiedChannelIsRejected() {
        user.setEmailVerified(true);
        assertThrows(ContactAlreadyVerifiedException.class, () -> service.send(USER_ID, OtpChannel.EMAIL));
    }

    @Test
    void phoneSendWithoutAPhoneIsRejected() {
        user.setPhone(null);
        assertThrows(PhoneNotSetException.class, () -> service.send(USER_ID, OtpChannel.PHONE));
    }

    @Test
    void providerFailureBecomesDeliveryFailed() {
        emailProvider.failNext = true;
        assertThrows(OtpDeliveryFailedException.class, () -> service.send(USER_ID, OtpChannel.EMAIL));
    }

    // --- verify -------------------------------------------------------------

    @Test
    void correctCodeVerifiesTheChannelAndClosesTheChallenge() {
        OtpChallenge challenge = sendAndCapture(OtpChannel.EMAIL);

        UserProfileResponse profile = service.verify(USER_ID, OtpChannel.EMAIL, emailProvider.lastCode);

        assertTrue(profile.emailVerified());
        assertFalse(profile.phoneVerified());
        assertNotNull(challenge.getVerifiedAt());
        assertNull(challenge.getInvalidatedAt());
    }

    @Test
    void correctPhoneCodeVerifiesThePhoneAndLinksContacts() {
        sendAndCapture(OtpChannel.PHONE);
        UserProfileResponse profile = service.verify(USER_ID, OtpChannel.PHONE, smsProvider.lastCode);
        assertTrue(profile.phoneVerified());
        assertFalse(profile.emailVerified());
        // Ruling 2026-12-01: contacts link only once the phone is verified.
        verify(contactService).linkExistingContactsToUser(USER_ID, PHONE);
    }

    @Test
    void emailVerifyDoesNotLinkContacts() {
        sendAndCapture(OtpChannel.EMAIL);
        service.verify(USER_ID, OtpChannel.EMAIL, emailProvider.lastCode);
        verify(contactService, never()).linkExistingContactsToUser(any(), any());
    }

    @Test
    void wrongPhoneCodeDoesNotLinkContacts() {
        sendAndCapture(OtpChannel.PHONE);
        String wrong = smsProvider.lastCode.equals("000000") ? "111111" : "000000";
        assertThrows(OtpInvalidException.class, () -> service.verify(USER_ID, OtpChannel.PHONE, wrong));
        verify(contactService, never()).linkExistingContactsToUser(any(), any());
    }

    // --- sign-up (before the account exists) --------------------------------

    @Test
    void signupSendForATakenEmailIsRefusedWithoutSending() {
        when(userRepository.existsByEmail("taken@example.com")).thenReturn(true);
        assertThrows(com.myexpense.backend.exception.EmailAlreadyExistsException.class,
                () -> service.sendForSignup(OtpChannel.EMAIL, "taken@example.com", "1.2.3.4"));
        assertNull(emailProvider.lastCode);
    }

    @Test
    void signupSendForATakenPhoneIsRefused() {
        when(userRepository.existsByPhone(PHONE)).thenReturn(true);
        assertThrows(com.myexpense.backend.exception.PhoneAlreadyExistsException.class,
                () -> service.sendForSignup(OtpChannel.PHONE, PHONE, "1.2.3.4"));
    }

    @Test
    void signupChallengeHasNoUserAndTheSignupPurpose() {
        service.sendForSignup(OtpChannel.EMAIL, "new@example.com", "1.2.3.4");
        OtpChallenge stored = lastInserted();
        assertNull(stored.getUserId());
        assertEquals(com.myexpense.backend.entity.OtpPurpose.SIGNUP, stored.getPurpose());
        assertEquals("new@example.com", emailProvider.lastDestination);
    }

    @Test
    void signupVerifyIssuesAProofThatRegisterCanSpendOnce() {
        service.sendForSignup(OtpChannel.EMAIL, "new@example.com", "1.2.3.4");
        OtpChallenge challenge = lastInserted();
        when(challengeRepository.findOpenForDestination(com.myexpense.backend.entity.OtpPurpose.SIGNUP,
                OtpChannel.EMAIL, "new@example.com")).thenReturn(Optional.of(challenge));

        var proof = service.verifyForSignup(OtpChannel.EMAIL, "new@example.com", emailProvider.lastCode);

        assertNotNull(challenge.getVerifiedAt());
        assertNotEquals(proof.verificationToken(), challenge.getProofHash());
        when(challengeRepository.findByProofHash(challenge.getProofHash())).thenReturn(Optional.of(challenge));

        service.consumeSignupProof(OtpChannel.EMAIL, "new@example.com", proof.verificationToken());
        assertNotNull(challenge.getConsumedAt());
        // A second register with the same proof is refused.
        assertThrows(com.myexpense.backend.exception.SignupVerificationInvalidException.class,
                () -> service.consumeSignupProof(OtpChannel.EMAIL, "new@example.com", proof.verificationToken()));
    }

    @Test
    void signupProofForAnotherDestinationIsRefused() {
        service.sendForSignup(OtpChannel.EMAIL, "new@example.com", "1.2.3.4");
        OtpChallenge challenge = lastInserted();
        when(challengeRepository.findOpenForDestination(any(), any(), any())).thenReturn(Optional.of(challenge));
        var proof = service.verifyForSignup(OtpChannel.EMAIL, "new@example.com", emailProvider.lastCode);
        when(challengeRepository.findByProofHash(challenge.getProofHash())).thenReturn(Optional.of(challenge));

        assertThrows(com.myexpense.backend.exception.SignupVerificationInvalidException.class,
                () -> service.consumeSignupProof(OtpChannel.EMAIL, "other@example.com", proof.verificationToken()));
        assertThrows(com.myexpense.backend.exception.SignupVerificationInvalidException.class,
                () -> service.consumeSignupProof(OtpChannel.PHONE, "new@example.com", proof.verificationToken()));
    }

    @Test
    void signupSendIsLimitedPerIp() {
        when(rateLimiter.tryConsume(org.mockito.ArgumentMatchers.startsWith("otp-signup-send-ip:"), anyInt(),
                any(Duration.class))).thenReturn(false);
        assertThrows(com.myexpense.backend.exception.RateLimitExceededException.class,
                () -> service.sendForSignup(OtpChannel.EMAIL, "new@example.com", "1.2.3.4"));
    }

    @Test
    void wrongCodeCountsAnAttemptAndReportsTheRemainder() {
        OtpChallenge challenge = sendAndCapture(OtpChannel.EMAIL);

        OtpInvalidException ex = assertThrows(OtpInvalidException.class,
                () -> service.verify(USER_ID, OtpChannel.EMAIL, wrongCode()));

        assertEquals(4, ex.getDetails().get("attemptsRemaining"));
        assertEquals(1, challenge.getFailedAttempts());
        assertNull(challenge.getInvalidatedAt());
        assertFalse(user.isEmailVerified());
    }

    @Test
    void fifthWrongCodeInvalidatesTheChallenge() {
        OtpChallenge challenge = sendAndCapture(OtpChannel.EMAIL);
        String wrong = wrongCode();
        for (int i = 0; i < 4; i++) {
            assertThrows(OtpInvalidException.class, () -> service.verify(USER_ID, OtpChannel.EMAIL, wrong));
        }
        assertThrows(OtpAttemptsExceededException.class, () -> service.verify(USER_ID, OtpChannel.EMAIL, wrong));
        assertNotNull(challenge.getInvalidatedAt());
        assertEquals(5, challenge.getFailedAttempts());
    }

    @Test
    void expiredCodeIsRejectedEvenWhenCorrect() {
        OtpChallenge challenge = sendAndCapture(OtpChannel.EMAIL);
        challenge.setExpiresAt(OffsetDateTime.now(ZoneOffset.UTC).minusSeconds(1));

        assertThrows(OtpExpiredException.class,
                () -> service.verify(USER_ID, OtpChannel.EMAIL, emailProvider.lastCode));
        assertNotNull(challenge.getInvalidatedAt());
        assertFalse(user.isEmailVerified());
    }

    @Test
    void codeSentToAPreviousEmailDoesNotVerifyTheNewOne() {
        OtpChallenge challenge = sendAndCapture(OtpChannel.EMAIL);
        user.setEmail("new@example.com");

        assertThrows(OtpNotRequestedException.class,
                () -> service.verify(USER_ID, OtpChannel.EMAIL, emailProvider.lastCode));
        assertNotNull(challenge.getInvalidatedAt());
        assertFalse(user.isEmailVerified());
    }

    @Test
    void noOpenChallengeMeansNotRequested() {
        when(challengeRepository.findOpen(USER_ID, OtpChannel.EMAIL)).thenReturn(Optional.empty());
        assertThrows(OtpNotRequestedException.class, () -> service.verify(USER_ID, OtpChannel.EMAIL, "123456"));
    }

    @Test
    void verifyRateLimitIsCheckedBeforeAnyRead() {
        when(rateLimiter.tryConsume(anyString(), anyInt(), any(Duration.class))).thenReturn(false);
        assertThrows(com.myexpense.backend.exception.RateLimitExceededException.class,
                () -> service.verify(USER_ID, OtpChannel.EMAIL, "123456"));
        verify(challengeRepository, never()).findOpen(any(), any());
    }

    @Test
    void verifyDoesNotRollBackTheRecordedFailure() throws NoSuchMethodException {
        Transactional tx = ContactVerificationService.class
                .getMethod("verify", UUID.class, OtpChannel.class, String.class)
                .getAnnotation(Transactional.class);
        assertTrue(Arrays.asList(tx.noRollbackFor()).contains(OtpVerificationFailedException.class));
    }

    @Test
    void hashIsBoundToTheChallengeAndDestination() {
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        assertEquals(service.hashCode(a, EMAIL, "123456"), service.hashCode(a, EMAIL, "123456"));
        assertNotEquals(service.hashCode(a, EMAIL, "123456"), service.hashCode(b, EMAIL, "123456"));
        assertNotEquals(service.hashCode(a, EMAIL, "123456"), service.hashCode(a, PHONE, "123456"));
    }

    // --- provider selection -------------------------------------------------

    @Test
    void missingProviderForAChannelFailsStartup() {
        assertThrows(IllegalStateException.class, () -> new ContactVerificationService(userRepository,
                challengeRepository, entityInserter, rateLimiter, properties, new UserProfileMapper(),
                contactService, List.of(emailProvider)));
    }

    @Test
    void twoProvidersForOneChannelFailStartup() {
        assertThrows(IllegalStateException.class, () -> new ContactVerificationService(userRepository,
                challengeRepository, entityInserter, rateLimiter, properties, new UserProfileMapper(),
                contactService, List.of(emailProvider, smsProvider, new CapturingProvider(OtpChannel.EMAIL))));
    }

    // --- helpers ------------------------------------------------------------

    private OtpChallenge sendAndCapture(OtpChannel channel) {
        service.send(USER_ID, channel);
        OtpChallenge challenge = lastInserted();
        when(challengeRepository.findOpen(USER_ID, channel)).thenAnswer(inv ->
                challenge.getVerifiedAt() == null && challenge.getInvalidatedAt() == null
                        ? Optional.of(challenge) : Optional.empty());
        return challenge;
    }

    private OtpChallenge lastInserted() {
        org.mockito.ArgumentCaptor<OtpChallenge> captor = org.mockito.ArgumentCaptor.forClass(OtpChallenge.class);
        verify(entityInserter, org.mockito.Mockito.atLeastOnce()).insert(captor.capture());
        return captor.getValue();
    }

    private String wrongCode() {
        String code = emailProvider.lastCode;
        return code.equals("000000") ? "111111" : "000000";
    }

    private static final class CapturingProvider implements OtpDeliveryProvider {

        private final OtpChannel channel;
        private String lastCode;
        private String lastDestination;
        private boolean failNext;

        private CapturingProvider(OtpChannel channel) {
            this.channel = channel;
        }

        @Override
        public OtpChannel channel() {
            return channel;
        }

        @Override
        public void deliver(String destination, String code, Duration validity) {
            if (failNext) {
                throw new IllegalStateException("provider down");
            }
            lastDestination = destination;
            lastCode = code;
        }
    }
}
