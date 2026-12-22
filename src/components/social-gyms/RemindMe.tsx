import React from 'react';
import { Alert, Linking, Text, TouchableOpacity } from 'react-native';
import { CalendarPlus } from 'lucide-react-native';
import { COLORS } from '../../constants/colors';
import { buildReminder } from '../../lib/reminder';
import type { Situation } from '../../lib/share';
import { track } from '../../lib/track';
import { WEB_URL } from '../../lib/webUrl';

/**
 * Homework without a reminder is forgotten by dinner. Opens Google Calendar with
 * the event filled in. The web version also offers an .ics file; doing that here
 * would take a new native module, so it waits for the next build that needs one.
 */
export const RemindMe = ({ homework, situation }: { homework: string; situation: Situation | null }) => {
  const add = async () => {
    try {
      await Linking.openURL(buildReminder({ homework, situation, siteUrl: WEB_URL, now: new Date() }).googleUrl);
      track('reminder_added', situation?.slug);
    } catch {
      Alert.alert("Couldn't open a calendar", 'Write the homework down before you leave this screen.');
    }
  };
  return (
    <TouchableOpacity
      onPress={() => { void add(); }}
      accessibilityRole="button"
      accessibilityHint="Opens Google Calendar with tomorrow at 6 pm filled in"
      className="mt-4 h-11 flex-row items-center self-start rounded-full border border-border bg-surface px-5"
    >
      <CalendarPlus size={16} color={COLORS.foreground} />
      <Text className="ml-2 text-sm font-semibold text-foreground">Remind me tomorrow</Text>
    </TouchableOpacity>
  );
};
