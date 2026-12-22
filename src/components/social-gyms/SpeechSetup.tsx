import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import {
  SPEECH_OCCASION_MAX_CHARS,
  SPEECH_OCCASION_MIN_CHARS,
  SPEECH_SCRIPT_MAX_CHARS,
  SPEECH_SECTIONS,
  SPEECH_TAKE_LENGTHS_SEC,
  describeSpeechPlan,
  formatTakeLength,
  getSpeechSection,
} from '../../lib/speech';
import type { SpeechBrief, SpeechSectionId } from '../../lib/topics';
import { COLORS } from '../../constants/colors';

interface Props {
  brief: SpeechBrief;
  onChange: (brief: SpeechBrief) => void;
}

const LABEL = 'text-sm font-medium text-foreground';
const INPUT = 'mt-2 rounded-xl border border-border bg-surface-2 px-3 py-2.5 text-base text-foreground';

const Option = ({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="radio"
    accessibilityState={{ selected: active }}
    className={`mb-2 mr-2 h-11 justify-center rounded-xl border px-4 ${active ? 'border-primary bg-primary/10' : 'border-border bg-surface-2'}`}
  >
    <Text className={`text-sm font-semibold ${active ? 'text-foreground' : 'text-muted-foreground'}`}>{label}</Text>
  </Pressable>
);

/**
 * Speech brief (mirror of the web form): one question, sensible defaults said
 * out loud, and everything else behind "Change".
 */
export const SpeechSetup = ({ brief, onChange }: Props) => {
  const [open, setOpen] = useState(false);
  const section = getSpeechSection(brief.section);
  const isQa = brief.section === 'qa';
  const tooShort = brief.occasion.trim().length < SPEECH_OCCASION_MIN_CHARS;
  const Chevron = open ? ChevronUp : ChevronDown;

  const pickSection = (id: SpeechSectionId) => {
    const next = getSpeechSection(id);
    onChange({ ...brief, section: id, takeSec: next.defaultTakeSec || brief.takeSec });
  };

  return (
    <View className="px-5 pb-5">
      <Text className={LABEL}>What's the speech, and who's listening?</Text>
      <TextInput
        accessibilityLabel="What's the speech, and who's listening?"
        value={brief.occasion}
        onChangeText={(t) => onChange({ ...brief, occasion: t.slice(0, SPEECH_OCCASION_MAX_CHARS) })}
        multiline
        placeholder="Keynote at our sales conference, 500 people. I want them to leave fired up about next year."
        placeholderTextColor={COLORS.mutedForeground}
        className={INPUT}
        style={{ minHeight: 96, textAlignVertical: 'top' }}
      />
      <Text className="mt-2 text-xs text-muted-foreground">
        {tooShort ? 'A sentence is enough.' : 'Alex will put you in that room.'}
      </Text>

      <Pressable
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        className="mt-4 min-h-14 flex-row items-center justify-between rounded-xl border border-border bg-surface-2 px-4 py-3"
      >
        <Text className="mr-3 flex-1 text-sm font-medium text-foreground">{describeSpeechPlan(brief)}</Text>
        <Text className="mr-1 text-sm text-muted-foreground">{open ? 'Close' : 'Change'}</Text>
        <Chevron size={16} color={COLORS.mutedForeground} />
      </Pressable>

      {open && (
        <View className="mt-5">
          <Text className={LABEL}>Which part?</Text>
          <View className="mt-2 flex-row flex-wrap">
            {SPEECH_SECTIONS.map((s) => (
              <Option key={s.id} label={s.label} active={s.id === brief.section} onPress={() => pickSection(s.id)} />
            ))}
          </View>
          <Text className="text-sm leading-relaxed text-muted-foreground">{section.description}</Text>

          {!isQa && (
            <>
              <Text className={`${LABEL} mt-6`}>How long is one take?</Text>
              <View className="mt-2 flex-row flex-wrap">
                {SPEECH_TAKE_LENGTHS_SEC.map((sec) => (
                  <Option key={sec} label={formatTakeLength(sec)} active={brief.takeSec === sec} onPress={() => onChange({ ...brief, takeSec: sec })} />
                ))}
              </View>
            </>
          )}

          <Text className={`${LABEL} mt-5`}>Script or notes (optional)</Text>
          <TextInput
            accessibilityLabel="Script or notes, optional"
            value={brief.script ?? ''}
            onChangeText={(t) => onChange({ ...brief, script: t.slice(0, SPEECH_SCRIPT_MAX_CHARS) })}
            multiline
            placeholder="Paste the text or bullet points. You can still say it your way."
            placeholderTextColor={COLORS.mutedForeground}
            className={INPUT}
            style={{ minHeight: 96, maxHeight: 220, textAlignVertical: 'top' }}
          />

          <Text className={`${LABEL} mt-6`}>Days until the speech (optional)</Text>
          <TextInput
            accessibilityLabel="Days until the speech, optional"
            value={brief.daysUntil == null ? '' : String(brief.daysUntil)}
            onChangeText={(t) => {
              const digits = t.replace(/[^0-9]/g, '');
              onChange({ ...brief, daysUntil: digits === '' ? null : Math.min(365, Number(digits)) });
            }}
            keyboardType="number-pad"
            placeholder="8"
            placeholderTextColor={COLORS.mutedForeground}
            className={INPUT}
            style={{ width: 110 }}
          />
        </View>
      )}

      <Text className="mt-4 text-sm leading-relaxed text-muted-foreground">
        {isQa
          ? 'Alex plays the audience and asks what this room would ask.'
          : 'You talk and Alex listens in silence, so pauses are safe. Then feedback, a model version, and a second take.'}
      </Text>
    </View>
  );
};
