import { Pressable, Text, View } from 'react-native';

import { colors } from './ui';

/** Two or more side-by-side tabs, like "Upcoming | History". */
export function Segments({ options, selected, onSelect }: { options: string[]; selected: number; onSelect: (i: number) => void }) {
  return (
    <View style={{ flexDirection: 'row', margin: 16, marginBottom: 0, backgroundColor: colors.card, borderRadius: 14, padding: 4, borderWidth: 1, borderColor: colors.border }}>
      {options.map((o, i) => (
        <Pressable
          key={o}
          onPress={() => onSelect(i)}
          style={{ flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center', backgroundColor: i === selected ? colors.brand : 'transparent' }}
        >
          <Text style={{ fontWeight: '600', color: i === selected ? colors.onBrand : colors.muted }}>{o}</Text>
        </Pressable>
      ))}
    </View>
  );
}
