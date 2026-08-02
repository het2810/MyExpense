package com.myexpense.backend.service;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.myexpense.backend.entity.UserSettings;
import com.myexpense.backend.repository.UserRepository;
import com.myexpense.backend.repository.UserSettingsRepository;
import com.myexpense.backend.sync.IdempotentWriteExecutor;

/**
 * ADR 0030 §1 with the Project Owner ruling of 2026-11-23 (ON by default).
 * Mocks only; no database.
 */
class AutoAddSplitSharesSettingTest {

    private static final UUID USER = UUID.fromString("00000000-0000-0000-0000-0000000000a1");

    private UserSettingsService service(UserSettingsRepository repository) {
        UserRepository users = mock(UserRepository.class);
        when(users.existsById(any())).thenReturn(true);
        return new UserSettingsService(repository, users, mock(UserSettingsWriter.class),
                mock(IdempotentWriteExecutor.class), mock(ChangeLogWriter.class));
    }

    @Test
    void noSettingsRowMeansTheSettingIsOn() {
        UserSettingsRepository repository = mock(UserSettingsRepository.class);
        when(repository.findById(USER)).thenReturn(Optional.empty());
        assertTrue(service(repository).getSettings(USER).autoAddSplitSharesEnabled());
        assertTrue(UserSettings.withDefaults(USER).isAutoAddSplitSharesEnabled());
    }

    @Test
    void aStoredFalseIsReturnedToItsOwner() {
        UserSettingsRepository repository = mock(UserSettingsRepository.class);
        UserSettings stored = UserSettings.withDefaults(USER);
        stored.setAutoAddSplitSharesEnabled(false);
        when(repository.findById(USER)).thenReturn(Optional.of(stored));
        assertFalse(service(repository).getSettings(USER).autoAddSplitSharesEnabled());
    }

}
