import React, { useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { theme, radius, CONTROL_H } from '../lib/theme';

type Props = {
  /** The formations to choose from (names shown in the list). Saved sets carry
   *  a kind and id; they're listed under "Base sets" / "Set plays" headers. */
  formations: { name: string; kind?: 'base' | 'play'; id?: string }[];
  /** Hold a saved set: delete it, or save over it with the board as it is. */
  onDeleteSaved?: (id: string) => void;
  onOverwriteSaved?: (id: string) => void;
  index: number;
  onSelect: (index: number) => void;
  /** Small prefix shown in the trigger (e.g. "OFF") to label the picker. */
  label?: string;
  /**
   * On a wide bar the trigger sizes to its content. Left to flex it swallowed
   * the whole row for the sake of a short formation name.
   */
  inline?: boolean;
  /** Fill the available width of a row (flex) rather than sizing to content. */
  fill?: boolean;
  /** Three-up rows: no minimum width, tighter padding, smaller name. */
  compact?: boolean;
  /** Trigger height override (defaults to CONTROL_H). */
  height?: number;
  /** Heading in the picker sheet. Defaults to "Formation". */
  title?: string;
};

/**
 * The formation list ran to ten or more entries per size, which made the old
 * horizontal chip strip a scroll-and-hunt exercise. A dropdown shows the
 * current shape at all times and puts every option one tap away.
 */
export function FormationPicker({
  formations,
  index,
  onSelect,
  label,
  inline = false,
  fill = false,
  compact = false,
  height,
  title = 'Formation',
  onDeleteSaved,
  onOverwriteSaved,
}: Props) {
  const [open, setOpen] = useState(false);
  const current = formations[index];

  const choose = (i: number) => {
    void Haptics.selectionAsync();
    onSelect(i);
    setOpen(false);
  };

  const holdMenu = (f: { name: string; id?: string }) => {
    if (!f.id) return;
    const id = f.id;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const buttons = [];
    if (onOverwriteSaved) {
      buttons.push({
        text: 'Save over',
        onPress: () => {
          setOpen(false);
          onOverwriteSaved(id);
        },
      });
    }
    if (onDeleteSaved) {
      buttons.push({
        text: 'Delete',
        style: 'destructive' as const,
        onPress: () => onDeleteSaved(id),
      });
    }
    buttons.push({ text: 'Cancel', style: 'cancel' as const });
    Alert.alert(f.name, 'Save over replaces it with where the five stand now.', buttons);
  };

  // Section headers only once there's a saved set; built-ins count as base.
  const hasSaved = formations.some((f) => !!f.id);
  const firstPlay = formations.findIndex((f) => f.kind === 'play');
  const headerFor = (i: number): string | null => {
    if (!hasSaved) return null;
    if (i === 0) return 'Base sets';
    if (i === firstPlay) return 'Set plays';
    return null;
  };

  return (
    <>
      <Pressable
        style={({ pressed }) => [
          styles.trigger,
          inline && styles.triggerInline,
          fill && styles.triggerFill,
          compact && styles.triggerCompact,
          height != null && { height },
          pressed && styles.pressed,
        ]}
        onPress={() => setOpen(true)}
      >
        {/*
          No "Formation" label: the value is self-evidently a formation, and
          dropping it makes this one line tall like every other control in the
          bar instead of standing a head above them.
        */}
        {label ? <Text style={styles.triggerLabel}>{label}</Text> : null}
        <Text style={styles.current} numberOfLines={1}>
          {current?.name ?? '—'}
        </Text>
        <Text style={styles.caret}>⌄</Text>
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} />
        <View style={styles.sheet}>
          <View style={styles.grip} />
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.sub}>{formations.length} shapes</Text>

          <FlatList
            data={formations}
            keyExtractor={(f) => f.name}
            style={styles.list}
            renderItem={({ item, index: i }) => {
              const on = i === index;
              const header = headerFor(i);
              return (
                <>
                  {header && <Text style={styles.section}>{header}</Text>}
                  <Pressable
                    style={[styles.row, on && styles.rowOn]}
                    onPress={() => choose(i)}
                    onLongPress={item.id ? () => holdMenu(item) : undefined}
                    delayLongPress={350}
                  >
                    <Text style={[styles.rowText, on && styles.rowTextOn]}>
                      {item.name}
                    </Text>
                    <View style={styles.rowRight}>
                      {item.id && (
                        <Text style={[styles.tag, on && styles.tagOn]}>SAVED</Text>
                      )}
                      {on && <Text style={styles.check}>✓</Text>}
                    </View>
                  </Pressable>
                </>
              );
            }}
          />
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    // Sized to content (wide enough for the longest shape name) rather than
    // flexing, so there's room for the Reset button beside the gear.
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    minWidth: 138,
    // Matches the step buttons and the gear so the row reads as one band.
    height: CONTROL_H,
    borderRadius: radius.md,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 8,
    shadowOpacity: 0.35,
    elevation: 4,
  },
  triggerInline: { minWidth: 128 },
  triggerFill: { flex: 1 },
  triggerCompact: { minWidth: 0, paddingHorizontal: 10 },
  pressed: { opacity: 0.85 },
  triggerLabel: {
    color: theme.textDim,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginRight: 7,
  },
  current: {
    flex: 1,
    color: theme.text,
    fontSize: 15,
    fontWeight: '700',
  },
  caret: { color: theme.textDim, fontSize: 17, marginTop: -3, marginLeft: 8 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: theme.scrim },
  sheet: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 24,
    maxHeight: '72%',
    backgroundColor: theme.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 18,
  },
  grip: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: theme.border,
    marginBottom: 14,
  },
  title: { color: theme.text, fontSize: 20, fontWeight: '800' },
  sub: { color: theme.textDim, fontSize: 13, marginTop: 2, marginBottom: 12 },
  list: { flexGrow: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    marginBottom: 6,
    backgroundColor: theme.control,
  },
  rowOn: { backgroundColor: theme.text },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  section: {
    color: theme.textDim,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    marginTop: 8,
    marginBottom: 6,
    marginLeft: 4,
  },
  tag: {
    color: theme.textDim,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: theme.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.border,
    overflow: 'hidden',
  },
  tagOn: { color: '#3a4660', backgroundColor: '#dfe4ee', borderColor: '#c7cedd' },
  rowText: { color: theme.text, fontSize: 16, fontWeight: '600' },
  rowTextOn: { color: theme.bg, fontWeight: '700' },
  check: { color: theme.bg, fontSize: 16, fontWeight: '800' },
});
