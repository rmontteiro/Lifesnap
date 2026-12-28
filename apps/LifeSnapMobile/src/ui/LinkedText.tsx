import React from 'react';
import { Alert, Linking, Text, type StyleProp, type TextStyle } from 'react-native';
import { colors } from './theme';

/** Web addresses, plus the meeting services people often write without "https://". */
const LINK = /((?:https?:\/\/|www\.|meet\.google\.com\/|(?:[\w-]+\.)*zoom\.us\/|teams\.(?:microsoft|live)\.com\/)[^\s<>"]+)/i;

export interface TextPiece { text: string; url?: string }

/** Splits a text into plain pieces and links; the punctuation that ends a sentence stays out of the link. */
export function linkPieces(text: string): TextPiece[] {
  const pieces: TextPiece[] = [];
  text.split(LINK).forEach((part, i) => {
    if (!part) return;
    if (i % 2 === 0) {
      pieces.push({ text: part });
      return;
    }
    const link = part.replace(/[.,;:!?)\]]+$/, '');
    pieces.push({ text: link, url: /^https?:\/\//i.test(link) ? link : `https://${link}` });
    if (link.length < part.length) pieces.push({ text: part.slice(link.length) });
  });
  return pieces;
}

const open = (url: string) => {
  Linking.openURL(url).catch(() => Alert.alert('Não foi possível abrir o link', 'Copie o link e abra no navegador.'));
};

/** Free text that can be copied, with links that open when tapped. */
export function LinkedText({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  return (
    <Text style={style} selectable>
      {linkPieces(text).map((p, i) =>
        p.url ? (
          <Text key={i} style={{ color: colors.link, textDecorationLine: 'underline' }} onPress={() => open(p.url!)} accessibilityRole="link">
            {p.text}
          </Text>
        ) : (
          p.text
        ),
      )}
    </Text>
  );
}
