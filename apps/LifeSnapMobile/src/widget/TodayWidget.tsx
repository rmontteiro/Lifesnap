import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import { categoryColor } from '../ui/theme';
import type { WidgetLine } from './widgetLogic';
import { t } from '../i18n';

export const WIDGET_NAME = 'TodayWidget';

type Hex = `#${string}`;

/** Home-screen widget: what is due today and tomorrow, plus a button to add a record. */
export function TodayWidget({ lines, more }: { lines: WidgetLine[]; more: number }) {
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{ height: 'match_parent', width: 'match_parent', backgroundColor: '#151930', borderRadius: 20, padding: 14 }}
    >
      <FlexWidget style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: 'match_parent' }}>
        <TextWidget text={t('Hoje no LifeSnap')} style={{ fontSize: 15, fontWeight: '700', color: '#ffffff' }} />
        <FlexWidget
          clickAction="OPEN_URI"
          clickActionData={{ uri: 'lifesnap://new' }}
          style={{ backgroundColor: '#5261f5', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 }}
        >
          <TextWidget text={t('+ Registrar')} style={{ fontSize: 13, fontWeight: '700', color: '#ffffff' }} />
        </FlexWidget>
      </FlexWidget>
      {lines.length === 0 ? (
        <TextWidget text={t('Nada para hoje nem amanhã.')} style={{ fontSize: 13, color: '#9aa0b4', marginTop: 12 }} />
      ) : (
        lines.map(line => (
          <FlexWidget key={line.id} style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8, width: 'match_parent' }}>
            <FlexWidget style={{ width: 4, height: 28, borderRadius: 2, backgroundColor: categoryColor(line.category) as Hex }} />
            <FlexWidget style={{ marginLeft: 8 }}>
              <TextWidget text={line.title} maxLines={1} truncate="END" style={{ fontSize: 13, fontWeight: '600', color: '#ffffff' }} />
              <TextWidget text={line.when} style={{ fontSize: 11, color: line.when.startsWith(t('Atrasado')) ? '#ffb36b' : '#9aa0b4' }} />
            </FlexWidget>
          </FlexWidget>
        ))
      )}
      {more > 0 ? <TextWidget text={t('+{0} item(ns)', more)} style={{ fontSize: 11, color: '#9aa0b4', marginTop: 8 }} /> : null}
    </FlexWidget>
  );
}
