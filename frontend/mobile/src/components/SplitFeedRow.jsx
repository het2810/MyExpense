import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../theme/useTheme';
import { buildFeedRowCopy, isFeedItemTappable } from '../utils/splitFeed';
import ListItem from './ListItem';
import IconBadge from './IconBadge';
import Checkbox from './Checkbox';
import PendingSyncChip from './PendingSyncChip';

/**
 * One row of a group's or pair's feed — docs/decisions/
 * 0028-split-expense-edit-delete-feeds-and-balance-copy.md §7.6/§9.2/§11.2:
 * the icon (the category badge for an expense, `⇄` for a
 * settlement), the title and subtitle, and the viewer-relative status on the
 * right. Every sentence comes from `utils/splitFeed.js#buildFeedRowCopy`.
 *
 * Only a live expense is tappable; tombstones and settlements are not (§7.3).
 *
 * @param {{ item: object, target: object, currentUserId: string,
 *   currencySymbol?: string, initiatorName?: string,
 *   onOpenSplitExpense?: (item: object) => void,
 *   isSelecting?: boolean, isSelectable?: boolean, isSelected?: boolean,
 *   onStartSelection?: () => void, onToggleSelection?: () => void }} props
 *
 * Multi-select (all optional; omitted, the row behaves as before): a long
 * press on a selectable row starts selection (or adds the row while already
 * selecting); while selecting, a tap toggles a
 * selectable row (live expenses and, since ADR 0031, live settlements) and
 * does nothing on the others (tombstones, queued rows).
 *
 * docs/decisions/0031-restore-from-activity-log.md: a tombstone (deleted
 * expense, revoked settlement) taps through `onRestore` when the screen says
 * `isRestorable` (a revoked settlement only while it still fits the balance); a restored live item
 * carries a "—— Transaction restored by {name} ——" divider above it.
 */
function SplitFeedRow({
  item,
  target,
  currentUserId,
  currencySymbol,
  initiatorName,
  onOpenSplitExpense,
  isSelecting = false,
  isSelectable = false,
  isSelected = false,
  onStartSelection,
  onToggleSelection,
  onRestore,
  isRestorable = false,
}) {
  const theme = useTheme();
  const styles = createStyles(theme);
  const copy = buildFeedRowCopy(item, target, currentUserId, {
    symbol: currencySymbol,
    initiatorName,
  });
  const isTappable = isFeedItemTappable(item) && typeof onOpenSplitExpense === 'function';
  let onPress;
  if (isSelecting) {
    onPress = isSelectable ? onToggleSelection : undefined;
  } else if (isTappable) {
    onPress = () => onOpenSplitExpense(item);
  } else if (isRestorable && typeof onRestore === 'function') {
    onPress = () => onRestore(item);
  }

  return (
    <View>
      {copy.restoredMarker ? (
        <View style={styles.marker}>
          <View style={styles.markerLine} />
          <Text style={styles.markerText} numberOfLines={1}>
            {copy.restoredMarker}
          </Text>
          <View style={styles.markerLine} />
        </View>
      ) : null}
      <ListItem
        leading={
          // The date lives in the day header (same as the Dashboard).
          isSelecting && isSelectable ? (
            <Checkbox checked={isSelected} />
          ) : (
            <IconBadge glyph={copy.glyph} tone={copy.glyphTone} />
          )
        }
        title={copy.title}
        titleTone={copy.statusTone === 'muted' && item.splitExpense?.deletedAt ? 'secondary' : 'primary'}
        subtitle={copy.subtitle}
        secondarySubtitle={copy.secondarySubtitle}
        trailingText={copy.statusText}
        trailingTone={copy.statusTone}
        onPress={onPress}
        // Kept set while selecting, on purpose: React Native's Pressability only
        // swallows the release after a long press while `onLongPress` is still
        // set. Clearing it once selection starts made the release fire `onPress`
        // — by then the toggle — which unticked the row just selected.
        // `startSelection` is idempotent, so a long press while selecting just
        // (re)selects the row, as on the Dashboard.
        onLongPress={isSelectable ? onStartSelection : undefined}
        selected={isSelected}
      />
      {item.localSyncStatus ? <PendingSyncChip status={item.localSyncStatus} /> : null}
    </View>
  );
}

function createStyles(theme) {
  return StyleSheet.create({
    marker: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: theme.space.sm,
      marginBottom: theme.space.xs,
    },
    markerLine: {
      flex: 1,
      height: StyleSheet.hairlineWidth,
      backgroundColor: theme.color.border.subtle,
    },
    markerText: {
      color: theme.color.text.tertiary,
      fontSize: theme.type.caption.fontSize,
      marginHorizontal: theme.space.sm,
    },
  });
}

export default SplitFeedRow;
