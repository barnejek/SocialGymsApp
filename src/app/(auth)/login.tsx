import React from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GraduationCap, Heart, MessagesSquare, type LucideIcon } from 'lucide-react-native';
import { useAuth } from '../../components/AuthProvider';
import type { UserPersona } from '../../lib/mockBackend';
import { COLORS } from '../../constants/colors';

const OPTIONS: Array<{ persona: UserPersona; icon: LucideIcon; title: string; body: string; preview?: boolean }> = [
  {
    persona: 'b2c_user',
    icon: MessagesSquare,
    title: 'For me',
    body: 'Rehearse a raise, a first meeting, a speech. Out loud, with a coach.',
  },
  {
    persona: 'b2b_autism_user',
    icon: Heart,
    title: 'For a child, with a carer',
    body: 'Calm, predictable practice for autistic children. No scores on screen.',
    preview: true,
  },
  {
    persona: 'b2b_educator',
    icon: GraduationCap,
    title: 'For a team or school',
    body: 'Training modules and an example of the reporting view.',
    preview: true,
  },
];

export default function LoginScreen() {
  const { login } = useAuth();

  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }}>
        <Image
          source={require('../../../assets/images/sg_app_small.png')}
          style={{ width: 72, height: 65 }}
          contentFit="contain"
          accessibilityLabel="Social Gyms"
        />
        <Text className="mt-6 text-4xl font-bold leading-tight text-foreground">
          Rehearse the conversation <Text className="text-primary">before it counts.</Text>
        </Text>
        <Text className="mt-3 text-base leading-relaxed text-muted-foreground">
          Who is it for? You can change this later in your profile.
        </Text>

        <View className="mt-8 gap-3">
          {OPTIONS.map(({ persona, icon: Icon, title, body, preview }) => (
            <TouchableOpacity
              key={persona}
              onPress={() => login(persona)}
              accessibilityRole="button"
              accessibilityLabel={`${title}. ${body}`}
              className={`flex-row items-start rounded-2xl border bg-surface p-5 ${
                preview ? 'border-border' : 'border-primary/60'
              }`}
            >
              <View className={`mr-4 h-11 w-11 items-center justify-center rounded-xl ${preview ? 'bg-muted' : 'bg-primary'}`}>
                <Icon size={22} color={preview ? COLORS.foreground : COLORS.primaryForeground} />
              </View>
              <View className="flex-1">
                <View className="flex-row flex-wrap items-center gap-2">
                  <Text className="text-lg font-semibold text-foreground">{title}</Text>
                  {preview && (
                    <Text className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">Preview</Text>
                  )}
                </View>
                <Text className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
