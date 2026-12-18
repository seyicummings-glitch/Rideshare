import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Animated, Text, View } from 'react-native';

import { GoldButton, LinkText, Logo, night, NightPage } from '@/components/night';

export default function WelcomeScreen() {
  const appear = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(appear, { toValue: 1, duration: 900, useNativeDriver: true }).start();
  }, [appear]);
  const rise = appear.interpolate({ inputRange: [0, 1], outputRange: [24, 0] });

  return (
    <NightPage car dim={0}>
      <Animated.View style={{ flex: 1, opacity: appear, transform: [{ translateY: rise }] }}>
        <View style={{ marginTop: 36 }}>
          <Logo />
        </View>
        <View style={{ marginTop: 44 }}>
          <Text style={{ color: night.text, fontSize: 40, fontWeight: '800' }}>Welcome to</Text>
          <Text style={{ color: night.gold, fontSize: 44, fontWeight: '800', marginTop: -2 }}>RideShare</Text>
          <Text style={{ color: '#E4E7EF', fontSize: 19, lineHeight: 27, marginTop: 12 }}>
            Find rides, share seats,{'\n'}and travel together safely.
          </Text>
        </View>
        <View style={{ flex: 1, minHeight: 200 }} />
        <GoldButton title="Get Started" onPress={() => router.push('/register')} />
        <Text style={{ color: '#E4E7EF', textAlign: 'center', fontSize: 16, marginTop: 18, marginBottom: 8 }}>
          Already have an account? <LinkText onPress={() => router.push('/login')}>Log In</LinkText>
        </Text>
      </Animated.View>
    </NightPage>
  );
}
