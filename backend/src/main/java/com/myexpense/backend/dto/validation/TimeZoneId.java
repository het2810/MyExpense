package com.myexpense.backend.dto.validation;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

import jakarta.validation.Constraint;
import jakarta.validation.Payload;

/**
 * An IANA region time zone id such as {@code Asia/Kolkata}, checked against
 * {@link java.time.ZoneId#getAvailableZoneIds()}. Raw offsets ({@code +05:30})
 * are rejected on purpose: they carry no daylight-saving rules, and the same
 * rule already applies to the split feed's {@code timeZone} parameter
 * (ADR 0028 §7.1). {@code null} is valid — pair with {@code @NotNull} when the
 * value is required.
 */
@Documented
@Constraint(validatedBy = TimeZoneIdValidator.class)
@Target({ ElementType.FIELD, ElementType.METHOD, ElementType.PARAMETER, ElementType.ANNOTATION_TYPE })
@Retention(RetentionPolicy.RUNTIME)
public @interface TimeZoneId {

    String message() default "must be an IANA time zone id, for example Asia/Kolkata";

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};
}
