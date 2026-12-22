import React, { useEffect, useState } from 'react';
import { Alert, Linking, View, Text, ScrollView, Switch, TouchableOpacity } from 'react-native';
import { Camera as ExpoCamera } from 'expo-camera';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../components/AuthProvider';
import { Camera, Play, ShieldCheck, Heart } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { personaTheme } from '../../constants/themes';
import { childCameraAllowed, setChildCameraAllowed } from '../../lib/childCamera';

// Carer portal renders under the calm autism theme.
const CALM = personaTheme('b2b_autism_user').colors;

export default function AutismHomeScreen() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const firstName = user?.name.split(' ')[0] ?? 'friend';
  const iepGoals = user?.autismProfile?.iepGoals ?? [];

  const [camera, setCamera] = useState(false);
  useEffect(() => { void childCameraAllowed().then(setCamera); }, []);

  const saveCamera = (on: boolean) => {
    setCamera(on);
    setChildCameraAllowed(on).catch(() => setCamera(!on));
  };

  const askForCamera = async () => {
    const res = await ExpoCamera.requestCameraPermissionsAsync().catch(() => null);
    if (res?.granted) { saveCamera(true); return; }
    Alert.alert('The camera is off for this app', 'You can turn it on in Settings, then come back here.', [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open Settings', onPress: () => { void Linking.openSettings(); } },
    ]);
  };

  // Turning it on takes a second, deliberate yes; turning it off never does.
  const onCameraChange = (on: boolean) => {
    if (!on) { saveCamera(false); return; }
    Alert.alert(
      `Use the camera with ${firstName}?`,
      "The app estimates your child's feelings from their face so the coach can slow down or ease off. Estimates can be wrong, and may be less accurate for autistic children. Video stays on this phone. The numbers go to the coach (Google Gemini) and to scoring.",
      [
        { text: 'Keep it off', style: 'cancel' },
        { text: 'Turn on', onPress: () => { void askForCamera(); } },
      ],
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top']}>
      <ScrollView className="flex-1 px-6 pt-6">
        <View className="flex-row justify-between items-center mb-8">
          <View className="mr-3 flex-1">
            <Text className="text-3xl font-bold text-foreground">Today's learner: {firstName}</Text>
            <Text className="text-muted-foreground mt-1">For carers: check this before you start</Text>
          </View>
          <TouchableOpacity onPress={logout} className="px-4 py-2 bg-surface rounded-full border border-border">
            <Text className="text-xs text-foreground font-medium">Change mode</Text>
          </TouchableOpacity>
        </View>

        {/* Carer Info Panel */}
        <View className="bg-surface/50 border border-primary/30 rounded-2xl p-6 mb-6">
          <View className="flex-row items-center mb-4">
            <ShieldCheck color={CALM.primary} size={24} />
            <Text className="text-foreground font-bold text-lg ml-2">How the coach behaves</Text>
          </View>
          <Text className="text-muted-foreground text-sm mb-4 leading-relaxed">
            The coach speaks literally and slowly, avoids metaphors, and says what happens next. It never asks for eye
            contact, and your child never sees a score.
          </Text>
        </View>

        {/* Camera consent: the carer's decision, off by default */}
        <View className="bg-surface border border-border rounded-2xl p-6 mb-6">
          <View className="flex-row items-center">
            <Camera color={CALM.primary} size={24} />
            <Text className="flex-1 text-foreground font-bold text-lg ml-2">Camera in sessions</Text>
            <Switch
              value={camera}
              onValueChange={onCameraChange}
              accessibilityLabel={`Use the camera in ${firstName}'s sessions`}
              trackColor={{ false: CALM.border, true: CALM.primary }}
            />
          </View>
          <Text className="text-muted-foreground text-sm mt-3 leading-relaxed">
            {camera
              ? `On. The app estimates ${firstName}'s feelings from their face. Video stays on this phone. You can turn it off at any time.`
              : `Off. The coach goes by what ${firstName} says.`}
          </Text>
        </View>

        {/* IEP Goals */}
        <View className="bg-surface border border-border rounded-2xl p-6 mb-8">
          <View className="flex-row items-center mb-4">
            <Heart color={CALM.primary} size={24} />
            <Text className="text-foreground font-bold text-lg ml-2">Goals to practice (example)</Text>
          </View>
          
          <View className="space-y-4">
            {iepGoals.map((goal, i) => (
              <View key={goal} className="flex-row items-start mb-4">
                <View className="h-6 w-6 rounded-full bg-primary/20 items-center justify-center mr-3 mt-0.5">
                  <Text className="text-primary text-xs font-bold">{i + 1}</Text>
                </View>
                <View className="flex-1">
                  <Text className="text-foreground font-medium">{goal}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* Low Stimulus Start Button */}
        <TouchableOpacity 
          onPress={() => router.push('/(tabs)/train')}
          className="bg-primary/90 rounded-2xl p-6 mb-12 flex-row items-center justify-center"
        >
          <Play color="#ffffff" size={24} fill="#ffffff" />
          <Text className="text-white font-bold text-xl ml-3">Begin Session</Text>
        </TouchableOpacity>

      </ScrollView>
    </SafeAreaView>
  );
}
