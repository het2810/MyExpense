package com.myexpense.backend.exception;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.SQLException;

import org.hibernate.exception.ConstraintViolationException;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;

/**
 * ADR 0030 §6.3 / BE-8 — {@code uq_transactions_split_expense_id_user_id} is
 * matched by its full name, null-safely; it maps to a logged 500.
 */
class SplitShareConstraintMappingTest {

    private static final String NAME = GlobalExceptionHandler.SPLIT_SHARE_UNIQUE_CONSTRAINT;

    private static DataIntegrityViolationException violation(String constraintName) {
        return new DataIntegrityViolationException("duplicate key",
                new ConstraintViolationException("duplicate key", new SQLException("dup", "23505"), constraintName));
    }

    @Test
    void theBackstopIndexIsMatchedByFullNameOnly() {
        assertTrue(GlobalExceptionHandler.violatesConstraint(violation("uq_transactions_split_expense_id_user_id"), NAME));
        assertFalse(GlobalExceptionHandler.violatesConstraint(violation("uq_transactions_split_expense_id"), NAME));
        assertFalse(GlobalExceptionHandler.violatesConstraint(violation(null), NAME));
        assertFalse(GlobalExceptionHandler.violatesConstraint(new DataIntegrityViolationException("no cause"), NAME));
    }
}
