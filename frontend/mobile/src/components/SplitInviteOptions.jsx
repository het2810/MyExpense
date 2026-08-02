import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '../theme/useTheme';
import ListItem from './ListItem';
import Checkbox from './Checkbox';

/**
 * "Invite {name} to MyExpense" rows under the split's people (ruling
 * 2026-12-01, ADR 0033 amendment 1). One row per person the server says may be
 * invited now; tapping toggles it. Renders nothing when there is nobody.
 *
 * @param {{
 *   invitable: { id: string, name: string }[],
 *   isInviteChosen: (id: string) => boolean,
 *   onToggle: (id: string) => void,
 * }} props
 */
function SplitInviteOptions({ invitable, isInviteChosen, onToggle }) {
  const theme = useTheme();
  const styles = createStyles(theme);
  if (!invitable.length) {
    return null;
  }
  return (
    <View style={styles.container}>
      {invitable.map((contact) => (
        <ListItem
          key={contact.id}
          title={`Invite ${contact.name} to MyExpense`}
          subtitle="Sends one SMS invite. Not offered again for 30 days."
          onPress={() => onToggle(contact.id)}
          trailing={<Checkbox checked={isInviteChosen(contact.id)} />}
        />
      ))}
    </View>
  );
}

function createStyles(theme) {
  return StyleSheet.create({
    container: {
      marginBottom: theme.space.md,
    },
  });
}

export default SplitInviteOptions;
