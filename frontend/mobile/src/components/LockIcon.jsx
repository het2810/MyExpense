import React from 'react';
import { Text, StyleSheet } from 'react-native';
import { useTheme } from '../theme/useTheme';

/**
 * Lock glyph — the placeholder for Ionicons `lock-closed-outline`
 * (docs/ui/design-system.md §6, its first use per §7.9). The icon library is
 * approved but still unlinked (docs/decisions/0002-icon-library-selection.md),
 * so this follows the app's glyph-fallback convention (ScreenHeader's ←/✕,
 * ManageCategoryRow's ✎/🗑). One component so swapping in the real icon is a
 * one-file change. Like 🗑, the 🔒 glyph may render in colour on some
 * platform/font combinations.
 *
 * @param {{ size?: number, style?: object }} props `size` in px (default 14).
 */
function LockIcon({ size = 14, style }) {
  const theme = useTheme();
  const styles = createStyles(theme, size);
  return (
    <Text style={[styles.icon, style]} accessibilityLabel="Locked">
      🔒
    </Text>
  );
}

function createStyles(theme, size) {
  return StyleSheet.create({
    icon: {
      color: theme.color.text.tertiary,
      fontSize: size,
      lineHeight: size + 4,
    },
  });
}

export default LockIcon;
