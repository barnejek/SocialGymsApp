import React, { useMemo } from 'react';
import { View, Text, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Star, Swords } from 'lucide-react-native';
import { useGamification } from '../../components/GamificationProvider';
import { COLORS } from '../../constants/colors';

const formatDate = (iso: string): string => {
  const d = new Date(iso);
  const now = new Date();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return `Today, ${time}`;
  if (sameDay(d, yesterday)) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString([], { month: 'long', day: 'numeric' })}, ${time}`;
};

export default function HistoryScreen() {
  const router = useRouter();
  const { state } = useGamification();

  const realSessions = useMemo(() => {
    const skillTitle = Object.fromEntries((state?.skills ?? []).map((s) => [s.id, s.title]));
    return (state?.recentSessions ?? []).map((s) => ({
      id: s.id,
      date: formatDate(s.created_at),
      topic: skillTitle[s.skill_id] ?? s.skill_id,
      score: s.composite,
      xp: s.xp_awarded,
      challenge: s.was_challenge,
    }));
  }, [state?.recentSessions, state?.skills]);

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top']}>
      <View className="flex-row items-center justify-between px-4 pt-4 pb-6 border-b border-border">
        <TouchableOpacity onPress={() => router.back()} accessibilityLabel="Back" className="h-10 w-10 items-center justify-center bg-surface rounded-full border border-border">
          <ArrowLeft size={20} color={COLORS.foreground} />
        </TouchableOpacity>
        <Text className="text-xl font-bold text-foreground">Your sessions</Text>
        <View className="h-10 w-10" />
      </View>

      <ScrollView className="flex-1 px-6 pt-6" contentContainerStyle={{ paddingBottom: 40 }}>
        {realSessions.length === 0 && (
          <View className="bg-surface border border-border rounded-2xl p-5 mb-6">
            <Text className="text-foreground font-semibold mb-1">No sessions yet</Text>
            <Text className="text-muted-foreground text-sm">
              Finish your first session and it shows up here. Your own situations and speeches aren't saved yet.
            </Text>
          </View>
        )}

        {realSessions.map((session) => (
          <View key={session.id} className="bg-surface border border-border rounded-2xl p-5 mb-4">
            <View className="flex-row justify-between items-start">
              <View className="flex-1 pr-4">
                <View className="flex-row items-center">
                  <Text className="text-foreground font-bold text-lg mb-1">{session.topic}</Text>
                  {session.challenge && (
                    <View className="ml-2 mb-1 flex-row items-center rounded-full border border-primary/40 px-2 py-0.5">
                      <Swords size={10} color={COLORS.primary} />
                      <Text className="text-[10px] text-primary ml-1">Challenge</Text>
                    </View>
                  )}
                </View>
                <Text className="text-muted-foreground text-sm">{session.date}</Text>
              </View>
              <View className="items-end">
                <View className="bg-primary/20 px-3 py-1.5 rounded-lg flex-row items-center">
                  <Star size={16} color={COLORS.primary} fill={COLORS.primary} />
                  <Text className="text-primary font-bold ml-1.5 tabular-nums">{session.score}</Text>
                </View>
                <Text className="text-[11px] text-muted-foreground mt-1.5 tabular-nums">+{session.xp} XP</Text>
              </View>
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
