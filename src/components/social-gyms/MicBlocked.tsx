import React from 'react';
import { Linking, Text, TouchableOpacity, View } from 'react-native';

export const MicBlocked = () => (
  <View className="mt-5 rounded-2xl border border-destructive/50 bg-destructive/10 p-5" accessibilityLiveRegion="assertive">
    <Text className="text-sm font-semibold text-foreground">Your microphone is off for this app</Text>
    <Text className="mt-1 text-sm leading-relaxed text-muted-foreground">
      Turn it on in Settings, then come back and start.
    </Text>
    <TouchableOpacity
      onPress={() => { void Linking.openSettings(); }}
      accessibilityRole="button"
      className="mt-3 h-11 justify-center self-start rounded-full border border-border bg-surface px-5"
    >
      <Text className="text-sm font-semibold text-foreground">Open Settings</Text>
    </TouchableOpacity>
  </View>
);
