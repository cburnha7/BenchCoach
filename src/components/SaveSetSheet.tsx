import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme, radius } from '../lib/theme';
import type { CustomSetKind } from '../lib/types';

type Props = {
  visible: boolean;
  /** What's being captured, e.g. "Offense · half court". */
  context: string;
  onClose: () => void;
  onSave: (name: string, kind: CustomSetKind) => void;
};

/**
 * Save where the five stand right now as a named set. Base sets are
 * formations you run from; set plays are called plays (and keep the opponent
 * markers if they're on). Both land in the formation dropdown.
 */
export function SaveSetSheet({ visible, context, onClose, onSave }: Props) {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CustomSetKind>('base');
  const ok = name.trim().length > 0;

  const save = () => {
    if (!ok) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onSave(name.trim(), kind);
    setName('');
    setKind('base');
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      {/* Anchored at the TOP of the screen on purpose: the name field
          auto-focuses, and a bottom sheet ends up under the keyboard however
          it's made to "avoid" it (keyboard-avoiding views don't work inside a
          transparent Modal on iOS, and the iPad's keyboard frames vary). Up
          here nothing can cover it. */}
      <View style={[styles.top, { paddingTop: insets.top + 24 }]} pointerEvents="box-none">
      <View style={styles.sheet}>
        <View style={styles.grip} />
        <Text style={styles.title}>Save set</Text>
        <Text style={styles.sub}>{context} · where the five stand now</Text>

        <Text style={styles.cap}>Name</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Box, Elbow flare…"
          placeholderTextColor={theme.textDim}
          style={styles.input}
          autoFocus
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={save}
        />

        <Text style={styles.cap}>Kind</Text>
        <View style={styles.tiles}>
          {(
            [
              ['base', 'Base', 'A formation you run from'],
              ['play', 'Set play', 'A called play'],
            ] as const
          ).map(([k, label, hint]) => {
            const on = kind === k;
            return (
              <Pressable
                key={k}
                style={[styles.tile, on && styles.tileOn]}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setKind(k);
                }}
              >
                <Text style={[styles.tileLabel, on && styles.tileLabelOn]}>{label}</Text>
                <Text style={[styles.tileHint, on && styles.tileHintOn]}>{hint}</Text>
              </Pressable>
            );
          })}
        </View>

        <Pressable style={[styles.save, !ok && styles.saveOff]} onPress={save} disabled={!ok}>
          <Text style={[styles.saveText, !ok && styles.saveTextOff]}>Save</Text>
        </Pressable>
      </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: theme.scrim },
  /** Top-anchored, centred, capped for the tablet. */
  top: { alignItems: 'center', paddingHorizontal: 12 },
  sheet: {
    width: '100%',
    maxWidth: 520,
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
    marginBottom: 12,
  },
  title: { color: theme.text, fontSize: 20, fontWeight: '800' },
  sub: { color: theme.textDim, fontSize: 13, marginTop: 2, marginBottom: 14 },
  cap: {
    color: theme.textDim,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  input: {
    height: 46,
    borderRadius: radius.md,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
    paddingHorizontal: 14,
    color: theme.text,
    fontSize: 16,
    marginBottom: 12,
  },
  tiles: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  tile: {
    flex: 1,
    borderRadius: radius.lg,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
    padding: 12,
  },
  tileOn: { backgroundColor: theme.text, borderColor: theme.text },
  tileLabel: { color: theme.text, fontSize: 15, fontWeight: '800', marginBottom: 2 },
  tileLabelOn: { color: theme.bg },
  tileHint: { color: theme.textDim, fontSize: 12 },
  tileHintOn: { color: '#3a4660' },
  save: {
    height: 48,
    borderRadius: radius.lg,
    backgroundColor: theme.live,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveOff: { backgroundColor: theme.control },
  saveText: { color: theme.onAccent, fontWeight: '800', fontSize: 16 },
  saveTextOff: { color: theme.textDim },
});
