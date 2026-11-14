import React from 'react';
import { View, Text, Pressable, TextInput } from 'react-native';
import {
  SPEECH_OCCASION_MAX_CHARS,
  SPEECH_OCCASION_MIN_CHARS,
  SPEECH_SCRIPT_MAX_CHARS,
  SPEECH_SECTIONS,
  SPEECH_TAKE_LENGTHS_SEC,
  formatTakeLength,
  getSpeechSection,
} from '../../lib/speech';
import type { SpeechBrief, SpeechSectionId } from '../../lib/topics';
import { COLORS } from '../../constants/colors';

interface Props {
  brief: SpeechBrief;
  onChange: (brief: SpeechBrief) => void;
}

const LABEL = 'text-xs font-medium uppercase tracking-wider text-muted-foreground';
const INPUT = 'mt-2 rounded-xl border border-border bg-surface-2 px-3 py-2.5 text-sm text-foreground';

/**
 * Speech Lab brief — which part of the speech, for whom, and how long a take is.
 * Rendered inside the "Rehearse a speech" card of the ScenarioPicker.
 */
export const SpeechSetup = ({ brief, onChange }: Props) => {
  const section = getSpeechSection(brief.section);
  const isQa = brief.section === 'qa';
  const occasionTooShort = brief.occasion.trim().length < SPEECH_OCCASION_MIN_CHARS;

  const pickSection = (id: SpeechSectionId) => {
    const next = getSpeechSection(id);
    onChange({ ...brief, section: id, takeSec: next.defaultTakeSec || brief.takeSec });
  };

  return (
    <View className="px-5 pb-5">
      {/* 1 — the speech */}
      <Text className={LABEL}>1 · What's the speech, and who's in the room?</Text>
      <TextInput
        accessibilityLabel="Describe the speech and the audience"
        value={brief.occasion}
        onChangeText={(t) => onChange({ ...brief, occasion: t.slice(0, SPEECH_OCCASION_MAX_CHARS) })}
        multiline
        placeholder="e.g. Keynote at our sales conference — 500 people. I want them fired up about next year."
        placeholderTextColor={COLORS.mutedForeground}
        className={INPUT}
        style={{ minHeight: 72, textAlignVertical: 'top' }}
      />
      <Text className="mt-1.5 text-[11px] text-muted-foreground">
        {occasionTooShort
          ? `A sentence is enough — at least ${SPEECH_OCCASION_MIN_CHARS} characters.`
          : 'Your coach will put you in that room.'}
      </Text>

      {/* 2 — the section */}
      <Text className={`${LABEL} mt-5`}>2 · Which part do you want to rehearse?</Text>
      <View className="mt-2">
        {SPEECH_SECTIONS.map((s) => {
          const active = s.id === brief.section;
          return (
            <Pressable
              key={s.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              onPress={() => pickSection(s.id)}
              className={`rounded-xl border p-3 mb-2 ${
                active ? 'border-primary bg-primary/10' : 'border-border bg-surface-2'
              }`}
            >
              <Text className="text-sm font-semibold text-foreground">{s.label}</Text>
              <Text className="mt-0.5 text-xs text-muted-foreground">{s.description}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
        <Text className="font-semibold text-foreground">Today's one focus: </Text>
        {section.focus}
      </Text>

      {/* 3 — take length */}
      {!isQa && (
        <>
          <Text className={`${LABEL} mt-5`}>3 · Time per take</Text>
          <View className="mt-2 flex-row flex-wrap">
            {SPEECH_TAKE_LENGTHS_SEC.map((sec) => {
              const active = brief.takeSec === sec;
              return (
                <Pressable
                  key={sec}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  onPress={() => onChange({ ...brief, takeSec: sec })}
                  className={`rounded-full border px-3.5 py-2 mr-2 mb-2 ${
                    active ? 'border-primary bg-primary' : 'border-border bg-surface-2'
                  }`}
                >
                  <Text className={`text-xs font-semibold ${active ? 'text-primary-foreground' : 'text-muted-foreground'}`}>
                    {formatTakeLength(sec)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      <Text className={`${LABEL} mt-4`}>Days until the speech (optional)</Text>
      <TextInput
        accessibilityLabel="Days until the speech"
        value={brief.daysUntil == null ? '' : String(brief.daysUntil)}
        onChangeText={(t) => {
          const digits = t.replace(/[^0-9]/g, '');
          onChange({ ...brief, daysUntil: digits === '' ? null : Math.min(365, Number(digits)) });
        }}
        keyboardType="number-pad"
        placeholder="e.g. 8"
        placeholderTextColor={COLORS.mutedForeground}
        className={INPUT}
        style={{ width: 110 }}
      />

      {/* 4 — script */}
      <Text className={`${LABEL} mt-5`}>Script or notes for this part (optional)</Text>
      <TextInput
        accessibilityLabel="Script or notes"
        value={brief.script ?? ''}
        onChangeText={(t) => onChange({ ...brief, script: t.slice(0, SPEECH_SCRIPT_MAX_CHARS) })}
        multiline
        placeholder="Paste the text or bullet points. Your coach uses it as a reference — you can still deviate."
        placeholderTextColor={COLORS.mutedForeground}
        className={INPUT}
        style={{ minHeight: 96, maxHeight: 220, textAlignVertical: 'top' }}
      />
      <Text className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
        {isQa
          ? 'Q&A runs as a live back-and-forth: your coach plays the audience and asks the questions this room would ask.'
          : 'How it works: you deliver, your coach listens in silence (pauses are safe), then you get feedback on your words, pace and filler words, hear a model version, and go again.'}
      </Text>
    </View>
  );
};
