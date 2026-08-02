package com.myexpense.backend.service;

/**
 * Masks an email or phone for logs and for the "we sent a code to …" copy
 * (ADR 0033). A phone keeps its last four digits; an email keeps its first
 * character and its domain.
 */
public final class ContactMasking {

    private static final int VISIBLE_PHONE_DIGITS = 4;

    private ContactMasking() {
    }

    /** {@code "+919876543210"} → {@code "******3210"}. */
    public static String maskPhone(String phone) {
        if (phone == null || phone.length() <= VISIBLE_PHONE_DIGITS) {
            return "****";
        }
        return "*".repeat(6) + phone.substring(phone.length() - VISIBLE_PHONE_DIGITS);
    }

    /** {@code "het@example.com"} → {@code "h***@example.com"}. */
    public static String maskEmail(String email) {
        int at = email == null ? -1 : email.indexOf('@');
        if (at < 1) {
            return "***";
        }
        return email.charAt(0) + "***" + email.substring(at);
    }
}
