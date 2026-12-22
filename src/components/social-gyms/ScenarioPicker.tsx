import React, { type ReactNode } from 'react';
import { Pressable, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Check, Mic, PenLine, type LucideIcon } from 'lucide-react-native';
import { SITUATIONS, SITUATION_GROUPS, featuredSituations, type Situation } from '../../lib/share';
import { isSpeechBriefReady } from '../../lib/speech';
import type { SpeechBrief, TopicId } from '../../lib/topics';
import { SpeechSetup } from './SpeechSetup';
import { COLORS } from '../../constants/colors';

/** Minimum characters before a custom scenario is considered usable (same as web). */
export const CUSTOM_SCENARIO_MIN_CHARS = 15;
const CUSTOM_SCENARIO_MAX_CHARS = 400;

interface Props {
  selected: TopicId | null;
  onSelect: (id: TopicId) => void;
  customText: string;
  onCustomTextChange: (text: string) => void;
  speechBrief: SpeechBrief;
  onSpeechBriefChange: (brief: SpeechBrief) => void;
  /** Continue from a filled-in form (custom, speech). */
  onContinue: () => void;
  /** Catalog situations go straight to the pre-session screen. */
  onPick: (id: TopicId) => void;
  /** One line out loud, about a minute. */
  onQuick: (s: Situation) => void;
  /** Dating lives behind the 18+ gate in the Skills tab, never in this list. */
  onOpenDating: () => void;
}

const FormCard = ({
  icon: Icon, title, body, open, onOpen, children,
}: {
  icon: LucideIcon; title: string; body: string; open: boolean; onOpen: () => void; children: ReactNode;
}) => (
  <View className={`mb-3 rounded-2xl border bg-surface ${open ? 'border-primary' : 'border-border'}`}>
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      className="flex-row items-start p-5"
    >
      <View className={`mr-4 h-11 w-11 items-center justify-center rounded-xl ${open ? 'bg-primary' : 'bg-muted'}`}>
        <Icon size={20} color={open ? COLORS.primaryForeground : COLORS.foreground} />
      </View>
      <View className="flex-1">
        <Text className="text-base font-semibold text-foreground">{title}</Text>
        <Text className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</Text>
      </View>
      {open && <Check size={18} color={COLORS.primary} />}
    </Pressable>
    {open && children}
  </View>
);

export const ScenarioPicker = ({
  selected, onSelect, customText, onCustomTextChange, speechBrief, onSpeechBriefChange, onContinue, onPick, onQuick, onOpenDating,
}: Props) => {
  const customOpen = selected === 'custom';
  const speechOpen = selected === 'speech';
  const customTooShort = customText.trim().length < CUSTOM_SCENARIO_MIN_CHARS;
  const ready = customOpen ? !customTooShort : speechOpen ? isSpeechBriefReady(speechBrief) : false;

  const continueButton = (
    <TouchableOpacity
      onPress={onContinue}
      disabled={!ready}
      accessibilityRole="button"
      className={`h-12 items-center justify-center rounded-full bg-primary ${ready ? '' : 'opacity-40'}`}
    >
      <Text className="font-bold text-primary-foreground">Continue</Text>
    </TouchableOpacity>
  );

  return (
    <View className="px-6 pb-12 pt-6">
      <Text className="text-3xl font-bold text-foreground">What do you want to rehearse?</Text>
      <Text className="mb-6 mt-2 text-base leading-relaxed text-muted-foreground">
        Bring your own situation, or pick one and Alex will set the scene.
      </Text>

      <View className="mb-6 rounded-2xl border border-primary/50 bg-surface p-5">
        <Text className="text-base font-semibold text-foreground">Only got a minute?</Text>
        <Text className="mb-4 mt-1 text-sm leading-relaxed text-muted-foreground">
          Say one line, get one thing to change, say it again.
        </Text>
        <View className="flex-row flex-wrap">
          {featuredSituations.map((s) => (
            <TouchableOpacity
              key={s.slug}
              onPress={() => onQuick(s)}
              accessibilityRole="button"
              accessibilityLabel={`${s.title}, one line`}
              className="mb-2 mr-2 h-11 justify-center rounded-full border border-border bg-surface-2 px-4"
            >
              <Text className="text-sm font-medium text-foreground">{s.title}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <FormCard
        icon={PenLine}
        title="My own situation"
        body="Describe it in a sentence or two. Alex plays the other person."
        open={customOpen}
        onOpen={() => onSelect('custom')}
      >
        <View className="px-5 pb-5">
          <TextInput
            value={customText}
            onChangeText={(t) => onCustomTextChange(t.slice(0, CUSTOM_SCENARIO_MAX_CHARS))}
            multiline
            accessibilityLabel="Describe your situation"
            placeholder="I need to tell my landlord the rent increase is too much. He's friendly but never backs down."
            placeholderTextColor={COLORS.mutedForeground}
            className="rounded-xl border border-border bg-surface-2 px-3 py-2.5 text-base text-foreground"
            style={{ minHeight: 96, textAlignVertical: 'top' }}
          />
          <Text className="mb-4 mt-2 text-xs text-muted-foreground">
            {customTooShort ? 'A sentence is enough.' : 'Alex will set the scene from this.'}
          </Text>
          {continueButton}
        </View>
      </FormCard>

      <FormCard
        icon={Mic}
        title="A speech"
        body="Rehearse the opening, the core, the close or the whole thing. Alex listens in silence, then coaches your words, pace and filler words."
        open={speechOpen}
        onOpen={() => onSelect('speech')}
      >
        <SpeechSetup brief={speechBrief} onChange={onSpeechBriefChange} />
        <View className="px-5 pb-5">{continueButton}</View>
      </FormCard>

      {SITUATION_GROUPS.map((g) => (
        <View key={g.id} className="mt-6">
          <Text className="mb-3 text-sm font-medium text-muted-foreground">{g.label}</Text>
          {SITUATIONS.filter((s) => s.group === g.id).map((s) => (
            <TouchableOpacity
              key={s.slug}
              onPress={() => onPick(s.topicId)}
              accessibilityRole="button"
              accessibilityLabel={`${s.title}. ${s.line}`}
              className="mb-2.5 rounded-2xl border border-border bg-surface px-5 py-4"
            >
              <Text className="text-base font-semibold text-foreground">{s.title}</Text>
              <Text className="mt-0.5 text-sm text-muted-foreground">{s.line}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ))}

      <TouchableOpacity onPress={onOpenDating} accessibilityRole="button" className="mt-4 items-center py-3">
        <Text className="text-sm text-muted-foreground">Dating situations are in Skills (18+)</Text>
      </TouchableOpacity>
    </View>
  );
};
