import React, { useState } from 'react';
import { ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { useAuth } from '../../components/AuthProvider';
import { COLORS } from '../../constants/colors';

export default function ProfileScreen() {
  const router = useRouter();
  const { user, setFirstName, logout } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [status, setStatus] = useState<'idle' | 'saved' | 'failed'>('idle');
  const dirty = name.trim() !== (user?.name ?? '');

  const save = async () => {
    try {
      await setFirstName(name);
      setStatus('saved');
    } catch {
      setStatus('failed');
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top']}>
      <View className="flex-row items-center px-4 py-3">
        <TouchableOpacity
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Back"
          className="h-11 w-11 items-center justify-center rounded-full border border-border bg-surface"
        >
          <ArrowLeft size={20} color={COLORS.foreground} />
        </TouchableOpacity>
        <Text className="ml-4 text-xl font-bold text-foreground">Profile</Text>
      </View>

      <ScrollView className="flex-1 px-6 pt-4" contentContainerStyle={{ paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
        <Text className="text-sm font-medium text-foreground">First name</Text>
        <TextInput
          value={name}
          onChangeText={(t) => { setName(t); setStatus('idle'); }}
          placeholder="What should we call you?"
          placeholderTextColor={COLORS.mutedForeground}
          accessibilityLabel="First name"
          maxLength={40}
          autoComplete="name-given"
          returnKeyType="done"
          onSubmitEditing={() => { if (dirty) void save(); }}
          className="mt-2 rounded-xl border border-border bg-surface p-4 text-base text-foreground"
        />
        <TouchableOpacity
          onPress={save}
          disabled={!dirty}
          accessibilityRole="button"
          className={`mt-3 items-center rounded-full bg-primary py-4 ${dirty ? '' : 'opacity-40'}`}
        >
          <Text className="font-bold text-primary-foreground">Save name</Text>
        </TouchableOpacity>
        {status !== 'idle' && (
          <Text className="mt-2 text-sm text-muted-foreground" accessibilityLiveRegion="polite">
            {status === 'saved' ? 'Name saved on this phone.' : "Couldn't save your name. Try again."}
          </Text>
        )}

        <Text className="mt-10 text-base font-semibold text-foreground">Your data</Text>
        <Text className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Your voice is streamed to Google's Gemini to run the conversation, and the transcript is sent for scoring. We
          don't save recordings or transcripts. Video is analyzed on this phone; only the resulting numbers reach your
          coach. Your scores and streak are saved to an anonymous account on this phone, so they don't carry over to
          other devices yet.
        </Text>

        <TouchableOpacity
          onPress={logout}
          accessibilityRole="button"
          className="mt-10 items-center rounded-full border border-border py-4"
        >
          <Text className="font-semibold text-foreground">Change who it's for</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}
