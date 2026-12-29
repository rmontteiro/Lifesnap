import React from 'react';
import { Alert, Linking, Text, type StyleProp, type TextStyle } from 'react-native';
import { colors } from './theme';
import { t } from '../i18n';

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
  Linking.openURL(url).catch(() => Alert.alert(t('Não foi possível abrir o link'), t('Copie o link e abra no navegador.')));
};

export interface FormattedPiece extends TextPiece { bold?: boolean }

/** The simple formatting of free text: **bold**, lines starting with "- " as a list, and links. */
export function formattedPieces(text: string): FormattedPiece[] {
  return text
    .replace(/^[ \t]*[-*] /gm, '•  ')
    .split(/\*\*([^*\n]+)\*\*/)
    .flatMap((part, i) => linkPieces(part).map(p => (i % 2 ? { ...p, bold: true } : p)));
}

/** Free text that can be copied, with its formatting and links that open when tapped. */
export function LinkedText({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  return (
    <Text style={style} selectable>
      {formattedPieces(text).map((p, i) =>
        p.url ? (
          <Text key={i} style={{ color: colors.link, textDecorationLine: 'underline', fontWeight: p.bold ? '700' : undefined }} onPress={() => open(p.url!)} accessibilityRole="link">
            {p.text}
          </Text>
        ) : p.bold ? (
          <Text key={i} style={{ fontWeight: '700' }}>{p.text}</Text>
        ) : (
          p.text
        ),
      )}
    </Text>
  );
}
