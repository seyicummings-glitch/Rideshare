import { Pressable, Text, View } from 'react-native';

import { colors } from './ui';

/** Two or more side-by-side tabs, like "Upcoming | History". */
export function Segments({ options, selected, onSelect }: { options: string[]; selected: number; onSelect: (i: number) => void }) {
  return (
    <View style={{ flexDirection: 'row', margin: 16, marginBottom: 0, backgroundColor: '#E5E7EB', borderRadius: 12, padding: 3 }}>
      {options.map((o, i) => (
        <Pressable
          key={o}
          onPress={() => onSelect(i)}
          style={{ flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center', backgroundColor: i === selected ? '#fff' : 'transparent' }}
        >
          <Text style={{ fontWeight: '600', color: i === selected ? colors.brand : colors.muted }}>{o}</Text>
        </Pressable>
      ))}
    </View>
  );
}
