import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, Text, View } from 'react-native';
import { useFrame } from '../folder2/Design';

/** Date, time and weather at the top of the home screen, like any phone's lock screen. */
const CODES: [number[], string, string][] = [
  [[0], 'Clear', '☀︎'], [[1, 2], 'Partly cloudy', '⛅︎'], [[3], 'Cloudy', '☁︎'], [[45, 48], 'Fog', '☁︎'],
  [[51, 53, 55, 56, 57], 'Drizzle', '☂︎'], [[61, 63, 65, 66, 67, 80, 81, 82], 'Rain', '☂︎'],
  [[71, 73, 75, 77, 85, 86], 'Snow', '❄︎'], [[95, 96, 99], 'Storms', '⚡︎'],
];

export function HomeGlance({ timeZone = 'auto', hour24 = false, hidden = false, onHidden }: {
  timeZone?: string; hour24?: boolean; hidden?: boolean; onHidden?: (hidden: boolean) => void;
}) {
  const { top } = useFrame();
  const [now, setNow] = useState(new Date());
  const [weather, setWeather] = useState<{ temp: number; label: string; icon: string } | null>(null);

  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        // Never ask on open (Helux comes first). Weather shows once location was allowed elsewhere (e.g. "near me").
        const { status } = await Location.getForegroundPermissionsAsync();
        if (status !== 'granted') return;
        const pos = await Location.getLastKnownPositionAsync() ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
        if (!pos) return;
        const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${pos.coords.latitude.toFixed(2)}&longitude=${pos.coords.longitude.toFixed(2)}&current=temperature_2m,weather_code&temperature_unit=fahrenheit`);
        const data = await r.json() as { current?: { temperature_2m: number; weather_code: number } };
        if (!alive || !data.current) return;
        const code = CODES.find(([codes]) => codes.includes(data.current!.weather_code)) ?? CODES[0]!;
        setWeather({ temp: Math.round(data.current.temperature_2m), label: code[1], icon: code[2] });
      } catch { /* weather is a nice-to-have; the clock still shows */ }
    };
    void load();
    const t = setInterval(load, 15 * 60 * 1000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const zone = timeZone === 'auto' ? undefined : timeZone;
  const date = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: zone });
  const time = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: !hour24, timeZone: zone }).replace(/\s?[AP]M$/i, '');
  const toggle = <Pressable onPress={() => onHidden?.(!hidden)} hitSlop={14} style={{ padding: 2 }}
    accessibilityLabel={hidden ? 'Show date, time and weather' : 'Hide date, time and weather'}>
    <Ionicons name={hidden ? 'chevron-down' : 'chevron-up'} size={16} color="rgba(255,255,255,0.6)" />
  </Pressable>;
  if (hidden) return <View style={{ position: 'absolute', top: top(56), left: 0, right: 0, alignItems: 'center' }}>{toggle}</View>;
  return <View pointerEvents="box-none" style={{ position: 'absolute', top: top(56), left: 0, right: 0, alignItems: 'center' }}>
    {toggle}
    <Text style={{ fontFamily: 'InterSemibold', fontSize: 16, color: 'rgba(255,255,255,0.82)', marginTop: 2 }}>{date}</Text>
    <Text style={{ fontFamily: 'SpaceGroteskSemibold', fontSize: 78, lineHeight: 86, color: '#FFFFFF', letterSpacing: -1 }}>{time}</Text>
    {weather && <Text style={{ fontFamily: 'InterRegular', fontSize: 15, color: 'rgba(255,255,255,0.72)' }}>
      {weather.icon}  {weather.temp}°  {weather.label}
    </Text>}
  </View>;
}
