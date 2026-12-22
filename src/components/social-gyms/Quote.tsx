import React from 'react';
import { Text, View } from 'react-native';

/** The user's own words, first try over second. The second one is what they keep. */
export const Quote = ({ label, text, strong = false }: { label: string; text: string; strong?: boolean }) => (
  <View className={`mb-3 rounded-2xl border p-5 ${strong ? 'border-engagement/50 bg-engagement/10' : 'border-border bg-surface'}`}>
    <Text className={`text-sm font-medium ${strong ? 'text-engagement' : 'text-muted-foreground'}`}>{label}</Text>
    <Text className={`mt-2 leading-snug ${strong ? 'text-xl font-semibold text-foreground' : 'text-lg text-muted-foreground'}`}>“{text}”</Text>
  </View>
);
