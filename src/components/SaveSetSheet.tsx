import React, { useEffect, useState } from 'react';
import {
  Dimensions,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardEvent,
} from 'react-native';
import * as Haptics from 'expo-haptics';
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
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CustomSetKind>('base');
  const ok = name.trim().length > 0;

  // How much of the screen the keyboard covers. KeyboardAvoidingView doesn't
  // behave inside a transparent Modal (and not at all with an auto-focused
  // field), so follow the keyboard's own frame: overlap is the screen height
  // minus where the keyboard's top lands (0 for a floating iPad keyboard).
  const [kb, setKb] = useState(0);
  useEffect(() => {
    if (!visible) {
      setKb(0);
      return;
    }
    const onFrame = (e: KeyboardEvent) => {
      const screenH = Dimensions.get('window').height;
      const top = e.endCoordinates?.screenY ?? screenH;
      setKb(Math.max(0, screenH - top));
    };
    const onHide = () => setKb(0);
    const subs =
      Platform.OS === 'ios'
        ? [
            Keyboard.addListener('keyboardWillChangeFrame', onFrame),
            Keyboard.addListener('keyboardWillHide', onHide),
          ]
        : [
            Keyboard.addListener('keyboardDidShow', onFrame),
            Keyboard.addListener('keyboardDidHide', onHide),
          ];
    return () => subs.forEach((s) => s.remove());
  }, [visible]);

  const save = () => {
    if (!ok) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onSave(name.trim(), kind);
    setName('');
    setKind('base');
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      {/* The sheet sits at the bottom, so it rides up by the keyboard's
          overlap (the name field auto-focuses) or the keyboard covers it. */}
      <View style={[styles.avoid, { paddingBottom: kb }]} pointerEvents="box-none">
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
  /** Fills the screen and pins the sheet to the bottom; shrinks for the keyboard. */
  avoid: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    marginHorizontal: 12,
    marginBottom: 24,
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
