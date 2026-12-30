import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LOCATION_PARTS, barcodeAmountMinor, buildConfirmedEvent, canConfirm, countBefore, formatBarcode, highUncertaintyFields, validBarcode, type Category, type ExtraDate, type ExtractionV1, type LocationPart } from '@lifesnap/shared';
import { endSeriesBefore, getLocalRecord, saveConfirmedRecord, singleDateId, skipOccurrence, type LocalRecord } from '../records/localRecords';
import { familyProblem } from '../family/familyMessages';
import { eventFromRecord, getAnyRecord, isShared, readFamilyState, sharesAvailability, type FamilyState } from '../family/familyStore';
import { syncFamilyIfMember } from '../family/familySync';
import { can } from '../family/roles';
import { recordsChanged } from '../sync/recordsChanged';
import { getFirebaseAuth } from '../firebase';
import { currentUid, hasGoogleAccount } from '../auth/session';
import { AiConsent } from '../privacy/AiConsent';
import { giveAiConsent, hasAiConsent } from '../privacy/consent';
import { api, type DemoMember, type RecordForAnalysis } from '../api';
import { aiUnavailable, manualExtraction, reviewMembers, type AiUnavailable } from '../review/reviewStart';
import { amountInput, isDateIso, isTime, formatAmount, parseAmount, shortDateLabel } from '../agenda/agendaLogic';
import { DEFAULT_MINUTES, addMinutes, endOf, endProblem, isBusy, kindOf, occurrenceOf, ruleFrom, scheduleLabel, seriesConflicts, type ScheduleFields } from '../agenda/schedule';
import { movedRule } from '../agenda/repeatLabels';
import { alertsOf, type ReminderAlert, type ReminderOption } from '../reminders/reminderLogic';
import { DiscardGuard } from '../ui/DiscardGuard';
import { AlertsEditor } from '../ui/AlertsEditor';
import { RepeatField } from '../ui/RepeatField';
import { boldSelection, listLine } from '../ui/formatting';
import { createMeetRoom } from '../meet/createMeetRoom';
import { FindTime, type Picked } from '../ui/FindTime';
import { OriginalRecord } from '../ui/OriginalRecord';
import { DateRow, whenLabel } from '../ui/DateRow';
import { DateField, TimeField } from '../ui/DateTimeFields';
import { CHECK_PAYEE } from '../share/copyBarcode';
import { markUsage } from '../usage/usage';
import { ScheduleEditor, type Doubtful } from '../ui/ScheduleFields';
import { EVENT_COLORS, categoryColor, colors, memberColor } from '../ui/theme';
import { listAllRecords } from '../family/familyStore';
import { t } from '../i18n';

const CATEGORIES: { value: Category; label: string }[] = [
  { value: 'bill', label: t('Conta') },
  { value: 'prescription', label: t('Receita') },
  { value: 'school', label: t('Escola') },
  { value: 'other', label: t('Outro') },
];

const FIELD_LABELS: Record<string, string> = {
  category: t('Categoria'),
  title: t('Título'),
  dueDate: t('Data'),
  dueTime: t('Hora'),
  repeat: t('Repetição'),
  'end.date': t('Data do fim'),
  'end.time': t('Hora do fim'),
  amountMinor: t('Valor'),
  currency: t('Moeda'),
  assigneeHint: t('Pessoa sugerida'),
  action: t('O que fazer'),
  additionalInfo: t('Informações complementares'),
  'location.address': t('Endereço ou nome do lugar'),
  'location.neighborhood': t('Bairro'),
  'location.city': t('Cidade'),
  'location.state': t('Estado ou província'),
  'location.country': t('País'),
};

/** Shown after tapping "Bairro, cidade, estado e país"; the address (or name of the place) is always visible. */
const AREA_PARTS = LOCATION_PARTS.filter((p) => p !== 'address');

/** Fields that live under "Mais detalhes"; the sheet opens by itself when the AI doubts one of them. */
const DETAIL_FIELDS = ['category', 'amountMinor', 'currency', 'assigneeHint', 'action'];

type FieldKey = Exclude<keyof ExtractionV1, 'schemaVersion' | 'location' | 'additionalInfo' | 'end' | 'repeat' | 'moreDates' | 'barcode'>;

type OtherDate = ExtraDate & { keep: boolean };

/** One of the other dates as a confirmed record; the person saw it on the screen. */
function extractionFromOther(d: OtherDate): ExtractionV1 {
  const f = <T,>(value: T | null) => (value === null ? { value: null, uncertainty: 'missing' as const } : { value, uncertainty: 'low' as const });
  return {
    schemaVersion: 1,
    category: f(d.category),
    title: f(d.title.trim()),
    dueDate: f(d.dueDate),
    amountMinor: f(d.amountMinor),
    currency: f(d.amountMinor === null ? null : 'BRL'),
    assigneeHint: f<string>(null),
    action: f<string>(null),
  };
}

function extractionFromRecord(r: LocalRecord): ExtractionV1 {
  const f = <T,>(value: T | null | undefined) => (value === null || value === undefined || value === ''
    ? { value: null, uncertainty: 'missing' as const }
    : { value: value as T, uncertainty: 'low' as const });
  return {
    schemaVersion: 1,
    category: f(r.category),
    title: f(r.title),
    dueDate: f(r.dueDate),
    dueTime: f(r.dueTime),
    end: { date: f(r.endDate), time: f(r.endTime) },
    ...(r.repeat ? { repeat: { rule: { value: r.repeat, uncertainty: 'low' as const } } } : {}),
    amountMinor: f(r.amountMinor),
    currency: f(r.currency),
    assigneeHint: f(r.assigneeHint),
    action: f(r.action),
    location: Object.fromEntries(LOCATION_PARTS.map((part) => [part, f(r.location?.[part])])),
  };
}

/**
 * Quick create/edit, like Google Calendar's event sheet: title, date and time first; the rest under
 * "Mais detalhes". The AI only suggests: fields it doubts are yellow until the person checks them.
 *
 * Params: `record` (analyse with AI), `manual` (fill by hand), `editId` (change a saved record),
 * `presetDate` (the day tapped in the agenda).
 */
export default function ReviewScreen({ route, navigation }: any) {
  const did: string = route?.params?.did ?? route?.params?.editId ?? `doc-${Date.now()}`;
  const record: RecordForAnalysis | undefined = route?.params?.record;
  const manual: boolean = !!route?.params?.manual;
  const editId: string | undefined = route?.params?.editId;
  /** For a repeating record: which date was opened and what the change applies to. */
  const date: string | undefined = isDateIso(route?.params?.date) ? route.params.date : undefined;
  const scope: 'one' | 'following' | 'all' = route?.params?.scope ?? 'all';
  const presetDate: string | undefined = isDateIso(route?.params?.presetDate) ? route.params.presetDate : undefined;

  const [extraction, setExtraction] = useState<ExtractionV1 | null>(null);
  const [members, setMembers] = useState<DemoMember[]>([]);
  const [assigneeUid, setAssigneeUid] = useState<string | null>(null);
  const [reminder, setReminder] = useState<ReminderOption>('default');
  /** The list of notifications; null while the person has not changed the default. */
  const [alerts, setAlerts] = useState<ReminderAlert[] | null>(null);
  const [zones, setZones] = useState<{ startZone: string | null; endZone: string | null }>({ startZone: null, endZone: null });
  /** null = decided by the kind of item. */
  const [busy, setBusy] = useState<boolean | null>(null);
  const [color, setColor] = useState<string | null>(null);
  const [link, setLink] = useState('');
  /** The other dates of the same paper; the ones kept are saved together with the main one. */
  const [others, setOthers] = useState<OtherDate[]>([]);
  /** With several dates the screen is a list; the pencils open what is to be changed. */
  const [showForm, setShowForm] = useState(false);
  const [openOthers, setOpenOthers] = useState<number[]>([]);
  const [barcode, setBarcode] = useState('');
  const [emailAlerts, setEmailAlerts] = useState(false);
  /** Free text. The AI may suggest the meeting link, password or room; what the person typed is never replaced. */
  const [additionalInfo, setAdditionalInfo] = useState('');
  const [family, setFamily] = useState<FamilyState | null>(null);
  /** Off by default: a record only leaves the phone when the person chooses to share it. */
  const [shared, setShared] = useState(false);
  const [participants, setParticipants] = useState<string[]>([]);
  /** "Só eu": the family does not even see that the time is busy. */
  const [onlyMe, setOnlyMe] = useState(false);
  const [finding, setFinding] = useState(false);
  /** Where the cursor is in "Informações complementares", for the formatting buttons. */
  const selection = useRef({ start: 0, end: 0 });
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [existing, setExisting] = useState<LocalRecord | null>(null);
  const [amountText, setAmountText] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const [showArea, setShowArea] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [edited, setEdited] = useState(false);
  /** Message for the agenda once the record is saved; also turns the "discard?" warning off. */
  const [savedFlash, setSavedFlash] = useState<string | null>(null);
  // The content only leaves the phone after the person agreed (LGPD): null = still checking.
  const needsAi = !!record && !manual && !editId;
  const [aiChoice, setAiChoice] = useState<'ask' | 'ai' | 'manual' | null>(needsAi ? null : 'ai');
  const [aiNote, setAiNote] = useState<AiUnavailable | null>(null);
  /** Goes up each time the same record is sent to the AI again. */
  const [attempt, setAttempt] = useState(0);
  const openedPlans = useRef(false);

  useEffect(() => {
    if (!needsAi) return undefined;
    let cancelled = false;
    hasAiConsent(currentUid())
      .catch(() => false)
      .then((ok) => {
        if (!cancelled) setAiChoice(ok ? 'ai' : 'ask');
      });
    return () => {
      cancelled = true;
    };
  }, [needsAi]);

  const onAgree = async () => {
    try {
      await giveAiConsent(currentUid());
      setAiChoice('ai');
    } catch (e: any) {
      Alert.alert(t('Não foi possível continuar'), e?.message ?? t('Tente novamente.'));
    }
  };

  useEffect(() => {
    if (aiChoice === null || aiChoice === 'ask') return undefined;
    let cancelled = false;
    (async () => {
      // The person responsible defaults to whoever is signed in; the family comes from the copy
      // on the phone, so the record can be saved even when the server is offline.
      let result: ExtractionV1;
      let saved: LocalRecord | null = null;
      if (editId) {
        saved = (await getLocalRecord(editId)) ?? (await getAnyRecord(editId));
        let shown = saved;
        if (saved?.repeat && date && scope !== 'all') {
          shown = occurrenceOf(saved, date);
          // One date alone does not repeat; from a date on, a count goes down by the dates already past.
          shown = { ...shown, repeat: scope === 'one' ? undefined : ruleFrom(saved.repeat, saved.dueDate, date) };
        }
        result = shown ? extractionFromRecord(shown) : manualExtraction();
      } else if (manual || aiChoice === 'manual') {
        result = manualExtraction(record);
      } else {
        try {
          const res = await (record ? api.analyzeRecord(record) : api.extractDemo(did));
          result = res.extraction;
          if (record) markUsage('read');
        } catch (e: unknown) {
          result = manualExtraction(record);
          if (!cancelled) setAiNote(aiUnavailable(e));
        }
      }
      // A day tapped in the agenda fills the date when the AI did not find one.
      if (presetDate && result.dueDate.value === null) result = { ...result, dueDate: { value: presetDate, uncertainty: 'low' } };
      // A new item with a time and no end lasts half an hour; a saved one without end is an instant.
      const start = result.dueTime?.value;
      if (!editId && isTime(start) && !result.end?.time.value) {
        const date = result.end?.date.value ?? result.dueDate.value;
        const later = isDateIso(date) ? addMinutes(date, start, DEFAULT_MINUTES) : { date: null, time: addMinutes('2000-01-01', start, DEFAULT_MINUTES).time };
        result = {
          ...result,
          end: {
            date: later.date ? { value: later.date, uncertainty: 'low' } : { value: null, uncertainty: 'missing' },
            time: { value: later.time, uncertainty: 'low' },
          },
        };
      }
      const user = getFirebaseAuth().currentUser;
      const familyState = await readFamilyState();
      const fromServer = familyState?.info?.members ?? [];
      if (cancelled) return;
      const mems = user ? reviewMembers(user, fromServer) : fromServer;
      setExtraction(result);
      setMembers(mems);
      setExisting(saved);
      setFamily(familyState);
      // Reading with the AI again keeps the choice made here.
      if (saved) setShared(isShared(saved, familyState));
      setAmountText(amountInput(result.amountMinor.value));
      setAssigneeUid(saved?.assigneeUid ?? mems[0]?.uid ?? null);
      setReminder(saved?.reminder ?? 'default');
      setAlerts(saved?.alerts ?? null);
      setZones({ startZone: saved?.startZone ?? null, endZone: saved?.endZone ?? null });
      setBusy(saved?.busy ?? null);
      setColor(saved?.color ?? null);
      setLink(saved?.link ?? '');
      setEmailAlerts(!!saved?.emailAlerts);
      setOthers((result.moreDates ?? []).map((d) => ({ ...d, keep: true })));
      setBarcode(saved?.barcode ?? result.barcode ?? '');
      // A doubt or a missing field needs the whole form.
      setShowForm(!!editId || highUncertaintyFields(result).length > 0 || !result.title.value || !result.dueDate.value);
      setOpenOthers([]);
      setParticipants(saved?.participants ?? []);
      setOnlyMe(saved?.visibility === 'private');
      if (saved) setAdditionalInfo(saved.additionalInfo ?? '');
      // Reading with the AI again keeps what was typed here and adds the suggestion below it.
      const suggested = result.additionalInfo?.text.value;
      if (suggested) setAdditionalInfo((typed) => (typed.trim() ? `${typed.trimEnd()}\n${suggested}` : suggested));
      setShowDetails(highUncertaintyFields(result).some((f) => DETAIL_FIELDS.includes(f)));
      setShowArea(AREA_PARTS.some((part) => !!result.location?.[part]?.value));
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [did, record, manual, editId, presetDate, date, scope, aiChoice, attempt]);

  const retryAi = useCallback(() => {
    setLoading(true);
    setAiNote(null);
    // What is written in "Informações complementares" stays, so leaving still has to ask first.
    setEdited(additionalInfo.trim() !== '');
    setAttempt((n) => n + 1);
  }, [additionalInfo]);

  const onRetryAi = () => {
    if (!edited) {
      retryAi();
      return;
    }
    Alert.alert(t('Ler com a IA de novo?'), t('O que você preencheu aqui será trocado pela leitura da IA.'), [
      { text: t('Continuar aqui'), style: 'cancel' },
      { text: t('Ler com a IA'), onPress: retryAi },
    ]);
  };

  const openPlans = () => {
    openedPlans.current = true;
    navigation.navigate('Subscription');
  };

  const openSignIn = () => {
    openedPlans.current = true;
    navigation.navigate('SignIn');
  };

  // Back from the sign-in or subscription screen: read the same photo or audio again, unless something was typed.
  useEffect(
    () =>
      navigation?.addListener?.('focus', () => {
        if (!openedPlans.current) return;
        openedPlans.current = false;
        if (!edited) retryAi();
      }),
    [navigation, edited, retryAi],
  );

  const uncertainFields = useMemo(() => (extraction ? highUncertaintyFields(extraction) : []), [extraction]);
  const doubt = (f: FieldKey) => uncertainFields.includes(f);

  const dueTime = isTime(extraction?.dueTime?.value) ? extraction.dueTime.value : null;

  const schedule: ScheduleFields = {
    dueDate: extraction?.dueDate.value ?? '',
    dueTime,
    endDate: extraction?.end?.date.value ?? null,
    endTime: extraction?.end?.time.value ?? null,
    ...zones,
  };
  const repeat = extraction?.repeat?.rule.value ?? null;
  const setRepeat = (rule: string | null) => {
    setEdited(true);
    setExtraction((prev) => (prev ? { ...prev, repeat: rule ? { rule: { value: rule, uncertainty: 'low' } } : undefined } : prev));
  };
  const shownAlerts = alertsOf({ alerts, reminder, dueTime });

  const setSchedule = (next: ScheduleFields, touched: Doubtful[]) => {
    setEdited(true);
    setZones({ startZone: next.startZone ?? null, endZone: next.endZone ?? null });
    // Whole days have no notifications in minutes or hours.
    if (!next.dueTime && alerts?.some((a) => a.unit === 'min' || a.unit === 'hour')) {
      setAlerts(alerts.map((a) => (a.unit === 'min' || a.unit === 'hour' ? { amount: 1, unit: 'day', at: '09:00' } : a)));
    }
    setExtraction((prev) => {
      if (!prev) return prev;
      // A part the person touched is checked; the others keep the AI's doubt.
      const field = (value: string | null | undefined, before: { uncertainty: 'low' | 'high' | 'missing' } | undefined, key: Doubtful) =>
        value
          ? { value, uncertainty: touched.includes(key) || before?.uncertainty !== 'high' ? ('low' as const) : ('high' as const) }
          : { value: null, uncertainty: 'missing' as const };
      const rule = prev.repeat?.rule.value;
      return {
        ...prev,
        // "Every Monday" moved to a Tuesday becomes every Tuesday.
        ...(rule && prev.dueDate.value && next.dueDate
          ? { repeat: { rule: { ...prev.repeat!.rule, value: movedRule(rule, prev.dueDate.value, next.dueDate) } } }
          : {}),
        dueDate: field(next.dueDate, prev.dueDate, 'dueDate'),
        dueTime: field(next.dueTime, prev.dueTime, 'dueTime'),
        end: { date: field(next.endDate, prev.end?.date, 'endDate'), time: field(next.endTime, prev.end?.time, 'endTime') },
      };
    });
  };

  const checkSchedule = () => {
    setEdited(true);
    setExtraction((prev) => {
      if (!prev) return prev;
      const ok = <T extends { uncertainty: string; value: unknown }>(f: T): T => (f.uncertainty === 'high' ? { ...f, uncertainty: 'low' } : f);
      return {
        ...prev,
        dueDate: ok(prev.dueDate),
        dueTime: prev.dueTime && ok(prev.dueTime),
        end: prev.end && { date: ok(prev.end.date), time: ok(prev.end.time) },
      };
    });
  };
  const scheduleDoubt = (f: Doubtful) => uncertainFields.includes(f === 'endDate' ? 'end.date' : f === 'endTime' ? 'end.time' : f);

  const setField = <K extends FieldKey>(field: K, value: NonNullable<ExtractionV1[K]>['value']) => {
    setEdited(true);
    setExtraction((prev) =>
      prev ? { ...prev, [field]: value === null || value === '' ? { value: null, uncertainty: 'missing' } : { value, uncertainty: 'low' } } : prev,
    );
  };

  /** "Está certo": the person checked a field the AI doubted. */
  const checkField = (field: FieldKey) => {
    setEdited(true);
    setExtraction((prev) => (prev ? { ...prev, [field]: { ...prev[field], uncertainty: 'low' } } : prev));
  };

  const setLocation = (part: LocationPart, value: string) => {
    setEdited(true);
    setExtraction((prev) =>
      prev
        ? { ...prev, location: { ...prev.location, [part]: value === '' ? { value: null, uncertainty: 'missing' } : { value, uncertainty: 'low' } } }
        : prev,
    );
  };

  const doubtfulParts = LOCATION_PARTS.filter((part) => uncertainFields.includes(`location.${part}`));

  /** "Está certo" for every part of the place the AI doubted. */
  const checkLocation = () => {
    setEdited(true);
    setExtraction((prev) => {
      if (!prev) return prev;
      const location = { ...prev.location };
      for (const part of doubtfulParts) location[part] = { value: location[part]?.value ?? null, uncertainty: 'low' };
      return { ...prev, location };
    });
  };

  const locationInput = (part: LocationPart, placeholder: string) => (
    <TextInput
      key={part}
      style={[styles.input, doubtfulParts.includes(part) && styles.doubt]}
      value={extraction?.location?.[part]?.value ?? ''}
      onChangeText={(v) => setLocation(part, v)}
      placeholder={placeholder}
      placeholderTextColor={colors.placeholder}
      accessibilityLabel={FIELD_LABELS[`location.${part}`]}
      autoCapitalize="words"
    />
  );

  /** The person wrote in the field or checked what the AI suggested: there is no doubt left. */
  const checkInfo = () => {
    setEdited(true);
    setExtraction((prev) => (prev ? { ...prev, additionalInfo: undefined } : prev));
  };

  const setAmount = (text: string) => {
    setAmountText(text);
    setEdited(true);
    const cents = parseAmount(text);
    setExtraction((prev) =>
      prev
        ? {
            ...prev,
            amountMinor: cents === null ? { value: null, uncertainty: 'missing' } : { value: cents, uncertainty: 'low' },
            currency: cents === null ? prev.currency : { value: prev.currency.value ?? 'BRL', uncertainty: 'low' },
          }
        : prev,
    );
  };

  const kept = others.filter((d) => d.keep);
  const untitled = kept.some((d) => !d.title.trim());
  const setOther = (index: number, change: Partial<OtherDate>) => {
    setEdited(true);
    setOthers((list) => list.map((d, i) => (i === index ? { ...d, ...change } : d)));
  };
  /** A code belongs to one bill of one month. */
  const showBarcode = !extraction?.repeat && existing?.source !== 'family' && (!!barcode || extraction?.category.value === 'bill');
  const wrongCode = showBarcode && !!barcode.trim() && !validBarcode(barcode);
  const codeAmount = showBarcode ? barcodeAmountMinor(barcode) : null;

  const missingRequired = !extraction?.title.value || !extraction?.dueDate.value;
  const wrongEnd = missingRequired ? null : endProblem(schedule);
  const confirmable = !!extraction && canConfirm(extraction, uncertainFields) && uncertainFields.length === 0 && !wrongEnd && !untitled && !wrongCode;
  const saveHint = missingRequired
    ? t('Preencha título e data para salvar.')
    : wrongEnd
      ? wrongEnd
    : uncertainFields.length > 0
      ? t('Confira os campos em amarelo: {0}.', uncertainFields.map((f) => FIELD_LABELS[f] ?? f).join(', '))
      : untitled
        ? t('Dê um nome a cada data marcada ou desmarque-a.')
        : wrongCode
          ? t('O código de barras não confere. Corrija ou apague.')
          : null;

  /** End as it is stored: nothing for an instant or a single whole day. */
  const storedEnd = () => {
    const kind = kindOf(schedule);
    const end = endOf(schedule);
    return {
      endDate: kind !== 'instant' && end.date > schedule.dueDate ? end.date : null,
      endTime: kind === 'timed' ? end.time : null,
      startZone: kind === 'allDay' ? null : zones.startZone,
      endZone: kind === 'allDay' ? null : zones.endZone,
    };
  };

  /** Asks before saving over another busy item. */
  const acceptsConflict = async (category: string | null) => {
    const others = await listAllRecords().catch(() => []);
    const item = { id: existing?.id ?? did, ...schedule, ...storedEnd(), repeat, exdates: existing?.exdates, category, busy: busy ?? existing?.busy };
    const clashes = seriesConflicts(item, others);
    if (clashes.length === 0) return true;
    const list = clashes.slice(0, 3).map((c) => `• ${c.title}: ${scheduleLabel(c, new Date())}`).join('\n');
    const more = clashes.length > 3 ? t('\ne mais {0}', clashes.length - 3) : '';
    return new Promise<boolean>((resolve) =>
      Alert.alert(
        t('Conflito de horário'),
        t('Neste horário já existe:\n{0}{1}', list, more),
        [
          { text: t('Voltar'), style: 'cancel', onPress: () => resolve(false) },
          { text: t('Salvar assim mesmo'), onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      ),
    );
  };

  /** Shared by someone else: it is changed on the server, not on this phone. */
  const fromFamily = existing?.source === 'family';
  /** The record being changed repeats. */
  const series = !!existing?.repeat && !!date;
  const onCreateRoom = async () => {
    setCreatingRoom(true);
    try {
      const url = await createMeetRoom();
      if (url) {
        setEdited(true);
        setLink(url);
      }
    } catch (e: any) {
      Alert.alert(t('Não foi possível criar a sala'), e?.message ?? t('Tente novamente.'));
    } finally {
      setCreatingRoom(false);
    }
  };
  /** A time chosen in "Encontrar um horário" fills the event; who else takes part is invited. */
  const onPicked = ({ participants: invited, ...when }: Picked) => {
    setFinding(false);
    setSchedule({ ...when, startZone: null, endZone: null }, ['dueDate', 'dueTime', 'endDate', 'endTime']);
    if (!invited.length) return;
    setParticipants((list) => [...new Set([...list, ...invited])]);
    // The invited only see what is shared.
    setShared(true);
  };
  /** Sends only what changed here, so what others changed meanwhile in the other fields stays. */
  const saveInFamily = async (x: ExtractionV1, item: LocalRecord) => {
    const before = eventFromRecord(item);
    const end = storedEnd();
    const after = eventFromRecord({
      ...item,
      ...buildConfirmedEvent(x, item.sourceDocumentId, item.timezone, item.confirmedBy, assigneeUid ?? item.assigneeUid),
      dueTime,
      endDate: end.endDate ?? undefined,
      endTime: end.endTime ?? undefined,
      startZone: end.startZone ?? undefined,
      endZone: end.endZone ?? undefined,
      repeat: repeat ?? undefined,
      participants: participants.length ? participants : undefined,
    });
    // A field that was emptied is missing in `after` and is sent as null.
    const keys = Object.keys({ ...before, ...after }) as Array<keyof typeof before>;
    const changes = Object.fromEntries(
      keys.filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k])).map((k) => [k, after[k] ?? null]),
    );
    if (Object.keys(changes).length === 0) return;
    try {
      await api.updateFamilyEvent(item.id, changes);
    } catch (e) {
      throw new Error(familyProblem(e));
    }
    await syncFamilyIfMember();
  };

  const onSave = async () => {
    if (!extraction || !confirmable) return;
    setSaving(true);
    try {
      const date = extraction.dueDate.value as string;
      if (!(await acceptsConflict(extraction.category.value))) return;
      if (fromFamily && existing) {
        await saveInFamily(extraction, existing);
      } else if (record || manual || editId) {
        // Records are stored only on this phone; only the AI analysis went to the server.
        const uid = currentUid();
        // One date (or a date and the next ones) of a series is saved apart from the series.
        const series = existing?.repeat && date && scope !== 'all' ? existing : null;
        const split = series && (scope === 'one' || countBefore(series.repeat!, series.dueDate, date!) > 0) ? series : null;
        await saveConfirmedRecord({
          id: split ? singleDateId(split.id, date!) : did,
          repeat,
          seriesId: split && scope === 'one' ? split.id : undefined,
          participants,
          visibility: onlyMe ? 'private' : undefined,
          source: existing?.source ?? (record ? record.kind : 'manual'),
          extraction,
          reviewedUncertainFields: [],
          assigneeUid: assigneeUid ?? uid,
          confirmedBy: uid,
          dueTime,
          reminder: alerts ? (alerts.length === 0 ? 'none' : 'default') : reminder,
          ...storedEnd(),
          alerts,
          busy,
          color,
          link,
          barcode: showBarcode ? barcode.trim() : null,
          additionalInfo,
          emailAlerts,
          attachments: split?.attachments,
          done: split ? !!split.doneDates?.includes(date!) && scope === 'one' : existing?.done ?? false,
          family: family?.info ? (shared ? { fid: family.info.fid, uid: family.uid } : null) : split?.family,
        });
        for (const [index, other] of kept.entries()) {
          const time = isTime(other.dueTime) ? other.dueTime : null;
          const later = time ? addMinutes(other.dueDate, time, DEFAULT_MINUTES) : null;
          await saveConfirmedRecord({
            id: `${did}-d${index + 1}`,
            source: record ? record.kind : 'manual',
            extraction: extractionFromOther(other),
            reviewedUncertainFields: [],
            assigneeUid: assigneeUid ?? uid,
            confirmedBy: uid,
            dueTime: time,
            endDate: later && later.date > other.dueDate ? later.date : null,
            endTime: later?.time ?? null,
            visibility: onlyMe ? 'private' : undefined,
            family: family?.info && shared ? { fid: family.info.fid, uid: family.uid } : null,
          });
        }
        if (split) await (scope === 'one' ? skipOccurrence(split.id, date!) : endSeriesBefore(split.id, date!));
        recordsChanged();
      } else {
        await api.confirmDemo(did, [], assigneeUid ?? currentUid());
      }
      markUsage('save');
      setSavedFlash(
        kept.length > 0
          ? t('{0} datas salvas', kept.length + 1)
          : `${editId ? t('Alterado') : t('Salvo')} · ${shortDateLabel(date, new Date())}${dueTime ? t(' às {0}', dueTime) : ''}`,
      );
    } catch (e: any) {
      Alert.alert(t('Não foi possível salvar'), e?.message ?? t('Tente novamente.'));
    } finally {
      setSaving(false);
    }
  };

  // After the render that turned the "discard?" warning off, so leaving is not blocked.
  // pop: go back to the existing Main, otherwise the phone's back button would reopen this form.
  useEffect(() => {
    if (savedFlash) navigation.navigate('Main', { flash: savedFlash }, { pop: true });
  }, [savedFlash, navigation]);

  if (aiChoice === 'ask') return <AiConsent onAgree={onAgree} onManual={() => setAiChoice('manual')} />;

  if (loading || !extraction) {
    const reading = !!record && aiChoice === 'ai';
    return (
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={{ padding: 16 }}>
          {reading ? <Text style={styles.h1}>{t('Lendo o registro')}</Text> : null}
          {record ? <OriginalRecord record={record} /> : null}
          {reading ? (
            <>
              <Text style={styles.searching}>{t('Procurando datas, valores e nomes')}</Text>
              <Text style={styles.note}>{t('Nada é salvo antes de você conferir.')}</Text>
            </>
          ) : null}
          {[0, 1].map((i) => (
            <View key={i} style={styles.skeleton}>
              <View style={styles.skeletonTile} />
              <View style={{ flex: 1, gap: 10 }}>
                <View style={[styles.skeletonLine, { width: '60%' }]} />
                <View style={styles.skeletonLine} />
              </View>
            </View>
          ))}
          <ActivityIndicator style={{ marginTop: 16 }} color={colors.primary} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  const compact = others.length > 0 && !showForm;
  const heading = compact ? t('Confira {0} datas', others.length + 1) : editId ? t('Editar registro') : manual || aiChoice === 'manual' || aiNote ? t('Novo registro') : t('Confira o que a IA leu');

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <DiscardGuard active={(edited || (!!record && !aiNote)) && savedFlash === null} editing={!!editId} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        <Text style={styles.h1}>{heading}</Text>
        {record ? <OriginalRecord record={record} /> : null}
        {aiNote ? (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>{aiNote.message}</Text>
            {aiNote.signIn ? (
              <Pressable accessibilityRole="button" style={styles.bannerAction} onPress={openSignIn}>
                <Text style={styles.bannerLink}>{t('Entrar com o Google')}</Text>
              </Pressable>
            ) : null}
            {aiNote.seePlans ? (
              <Pressable accessibilityRole="button" style={styles.bannerAction} onPress={openPlans}>
                <Text style={styles.bannerLink}>{t('Ver planos ou usar código')}</Text>
              </Pressable>
            ) : null}
            {aiNote.canRetry ? (
              <Pressable accessibilityRole="button" style={styles.bannerAction} onPress={onRetryAi}>
                <Text style={styles.bannerLink}>{t('Tentar de novo com a IA')}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : uncertainFields.length > 0 ? (
          <Text style={styles.note}>{t('A IA ficou em dúvida nos campos em amarelo. Corrija ou toque em “Está certo”.')}</Text>
        ) : null}

        {compact ? (
          <>
            {members.length > 1 ? (
              <View style={styles.whoCard}>
                <Text style={styles.whoTitle}>{t('De quem é este papel?')}</Text>
                <View style={styles.chips}>
                  {members.map((m) => (
                    <Pressable
                      key={m.uid}
                      style={[styles.who, assigneeUid === m.uid && styles.whoOn]}
                      onPress={() => {
                        setEdited(true);
                        setAssigneeUid(m.uid);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: assigneeUid === m.uid }}
                    >
                      <Text style={styles.chipText}>{m.displayName ?? t('Sem nome')}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
            <DateRow
              category={extraction.category.value}
              title={extraction.title.value ?? ''}
              sub={[whenLabel(extraction.dueDate.value!, dueTime), formatAmount(extraction.amountMinor.value, extraction.currency.value)].filter(Boolean).join(' · ')}
              editLabel={t('Alterar {0}', extraction.title.value ?? '')}
              onEdit={() => setShowForm(true)}
            />
          </>
        ) : (
          <>
        <TextInput
          style={[styles.titleInput, doubt('title') && styles.doubt]}
          value={extraction.title.value ?? ''}
          onChangeText={(v) => setField('title', v)}
          placeholder={t('Adicionar título')}
          placeholderTextColor={colors.placeholder}
          accessibilityLabel={t('Título')}
          autoFocus={manual}
        />
        {doubt('title') ? <CheckButton onPress={() => checkField('title')} /> : null}

        <ScheduleEditor value={schedule} onChange={setSchedule} doubt={scheduleDoubt} />
        {series && scope === 'one' ? (
          <Text style={[styles.note, { marginTop: 8 }]}>{t('A mudança vale só para esta data.')}</Text>
        ) : (
          <RepeatField date={schedule.dueDate} value={repeat} onChange={setRepeat} highlight={uncertainFields.includes('repeat')} />
        )}
        {uncertainFields.includes('repeat') ? <CheckButton onPress={() => setRepeat(repeat)} /> : null}
        {(['dueDate', 'dueTime', 'endDate', 'endTime'] as const).some(scheduleDoubt) ? <CheckButton onPress={checkSchedule} /> : null}
        <Pressable style={styles.findBtn} onPress={() => setFinding(true)} accessibilityRole="button">
          <Text style={styles.moreText}>{t('Encontrar um horário')}</Text>
        </Pressable>

          </>
        )}

        {others.length > 0 ? (
          <View>
            {compact ? null : <Text style={styles.label}>{t('Outras datas neste papel')}</Text>}
            {others.map((d, i) => (!openOthers.includes(i) && !(d.uncertainty === 'high' && d.keep) ? (
              <DateRow
                key={i}
                category={d.category}
                title={d.title}
                sub={[whenLabel(d.dueDate, d.dueTime), formatAmount(d.amountMinor, 'BRL'), d.keep ? null : t('não será salva')].filter(Boolean).join(' · ')}
                off={!d.keep}
                editLabel={t('Alterar {0}', d.title)}
                onEdit={() => setOpenOthers((list) => [...list, i])}
              />
            ) : (
              <View key={i} style={[styles.otherCard, d.uncertainty === 'high' && d.keep && styles.doubtBox]}>
                <View style={styles.otherHead}>
                  <Switch value={d.keep} onValueChange={(keep) => setOther(i, { keep })} accessibilityLabel={t('Salvar {0}', d.title)} />
                  <TextInput
                    style={[styles.otherTitle, !d.keep && styles.otherOff]}
                    value={d.title}
                    onChangeText={(title) => setOther(i, { title })}
                    editable={d.keep}
                    multiline
                    accessibilityLabel={t('Nome da data {0}', i + 2)}
                  />
                </View>
                {d.keep ? (
                  <View style={styles.otherWhen}>
                    <View style={{ flex: 3 }}>
                      <DateField label={t('Data {0}', i + 2)} value={d.dueDate} onChange={(dueDate) => setOther(i, { dueDate, uncertainty: 'low' })} />
                    </View>
                    <View style={{ flex: 2 }}>
                      <TimeField label={t('Hora da data {0}', i + 2)} value={d.dueTime} onChange={(dueTime) => setOther(i, { dueTime, uncertainty: 'low' })} />
                    </View>
                  </View>
                ) : null}
                {d.amountMinor !== null ? <Text style={styles.note}>{formatAmount(d.amountMinor, 'BRL')}</Text> : null}
                {d.uncertainty === 'high' && d.keep ? <Text style={styles.note}>{t('A IA ficou em dúvida: compare com o papel.')}</Text> : null}
              </View>
            )))}
          </View>
        ) : null}

        {compact ? (
          <Pressable style={styles.moreBtn} onPress={() => setShowForm(true)} accessibilityRole="button">
            <Text style={styles.moreText}>{t('Mais opções (lembretes, família, local)')}</Text>
          </Pressable>
        ) : (
          <>

        {showBarcode ? (
          <View>
            <Text style={styles.label}>{t('Código de barras do boleto (opcional)')}</Text>
            <TextInput
              style={[styles.input, wrongCode && styles.doubt]}
              value={validBarcode(barcode) ? formatBarcode(barcode) : barcode}
              onChangeText={(text) => {
                setEdited(true);
                setBarcode(text);
              }}
              placeholder={t('47 ou 48 números')}
              placeholderTextColor={colors.placeholder}
              keyboardType="numbers-and-punctuation"
              multiline
              accessibilityLabel={t('Código de barras do boleto')}
            />
            {validBarcode(barcode) ? <Text style={styles.note}>{t('Dígitos conferidos. {0}', CHECK_PAYEE)}</Text> : null}
            {wrongCode ? <Text style={styles.note}>{t('Os dígitos não conferem. Compare com o boleto.')}</Text> : null}
            {codeAmount !== null && codeAmount !== extraction.amountMinor.value ? (
              <Text style={[styles.note, { color: colors.doubtText }]}>{t('O valor dentro do código é {0}. Confira o valor.', formatAmount(codeAmount, 'BRL'))}</Text>
            ) : null}
          </View>
        ) : null}

        {finding ? (
          <FindTime family={family?.info ? family : null} excludeId={existing?.id} onUse={onPicked} onClose={() => setFinding(false)} />
        ) : null}

        <Text style={styles.label}>{t('Local (opcional)')}</Text>
        {locationInput('address', t('Endereço ou nome do lugar'))}
        {showArea ? (
          <View style={styles.area}>{AREA_PARTS.map((part) => locationInput(part, FIELD_LABELS[`location.${part}`]))}</View>
        ) : (
          <Pressable style={styles.areaBtn} onPress={() => setShowArea(true)} accessibilityRole="button">
            <Text style={styles.moreText}>{t('+ Bairro, cidade, estado e país')}</Text>
          </Pressable>
        )}
        {doubtfulParts.length > 0 ? <CheckButton onPress={checkLocation} /> : null}

        {fromFamily ? (
          <Text style={[styles.note, styles.familyNote]}>{t('As mudanças valem para toda a família.')}</Text>
        ) : (
          <>
            <Text style={styles.label}>{t('Lembretes (até 5)')}</Text>
            <AlertsEditor
              value={shownAlerts}
              allDay={!dueTime}
              onChange={(next) => {
                setEdited(true);
                setAlerts(next);
              }}
            />
            {shownAlerts.length && hasGoogleAccount() ? (
              <View style={styles.shareRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.shareTitle}>{t('Avisar também por e-mail')}</Text>
                  <Text style={styles.shareText}>{t('Para o e-mail da sua conta. O título e a data vão para o servidor do LifeSnap.')}</Text>
                </View>
                <Switch
                  value={emailAlerts}
                  onValueChange={(v) => {
                    setEdited(true);
                    setEmailAlerts(v);
                  }}
                  accessibilityLabel={t('Avisar também por e-mail')}
                />
              </View>
            ) : null}

            <Text style={styles.label}>{t('Na agenda')}</Text>
            <View style={styles.chips}>
              {[true, false].map((value) => {
                const selected = isBusy({ ...schedule, ...storedEnd(), category: extraction.category.value, busy }) === value;
                return (
                  <Pressable
                    key={String(value)}
                    style={[styles.chip, selected && styles.chipActive]}
                    onPress={() => {
                      setEdited(true);
                      setBusy(value);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <Text style={styles.chipText}>{value ? t('Ocupado') : t('Disponível')}</Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>{t('Cor')}</Text>
            <View style={styles.chips}>
              {[{ value: '', label: t('Cor da categoria'), hex: categoryColor(extraction.category.value) }, ...EVENT_COLORS].map((c) => {
                const selected = (color ?? '') === c.value;
                return (
                  <Pressable
                    key={c.value || 'category'}
                    style={[styles.swatch, selected && styles.swatchActive]}
                    onPress={() => {
                      setEdited(true);
                      setColor(c.value || null);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={c.label}
                  >
                    <View style={[styles.swatchDot, { backgroundColor: c.hex }]}>
                      {c.value ? null : <Text style={styles.swatchAuto}>A</Text>}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>{t('Link da reunião (opcional)')}</Text>
            <TextInput
              style={styles.input}
              value={link}
              onChangeText={(v) => {
                setEdited(true);
                setLink(v);
              }}
              placeholder="https://meet.google.com/…"
              placeholderTextColor={colors.placeholder}
              accessibilityLabel={t('Link da reunião')}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
            {link.trim() ? null : (
              <Pressable style={styles.textBtn} onPress={onCreateRoom} disabled={creatingRoom} accessibilityRole="button">
                <Text style={styles.moreText}>{creatingRoom ? t('Criando a sala…') : t('+ Criar sala do Meet')}</Text>
              </Pressable>
            )}

            <Text style={styles.label}>{t('Informações complementares (opcional)')}</Text>
            <TextInput
              style={[styles.input, styles.multiline, uncertainFields.includes('additionalInfo') && styles.doubt]}
              value={additionalInfo}
              onChangeText={(v) => {
                checkInfo();
                setAdditionalInfo(v);
              }}
              placeholder={t('Ex.: link da reunião, senha, sala')}
              placeholderTextColor={colors.placeholder}
              accessibilityLabel={t('Informações complementares')}
              multiline
              onSelectionChange={(e) => {
                selection.current = e.nativeEvent.selection;
              }}
            />
            <View style={styles.formatRow}>
              {([[t('Negrito'), boldSelection], [t('• Lista'), listLine]] as const).map(([label, format]) => (
                <Pressable
                  key={label}
                  style={styles.textBtn}
                  onPress={() => {
                    checkInfo();
                    setAdditionalInfo((text) => format(text, selection.current));
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.moreText}>{label}</Text>
                </Pressable>
              ))}
            </View>
            {uncertainFields.includes('additionalInfo') ? <CheckButton onPress={checkInfo} /> : null}
          </>
        )}

        {family?.info && !fromFamily && (can(family.info.role, 'edit') || shared) ? (
          <View style={styles.shareRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.shareTitle}>{t('Compartilhar com a família')}</Text>
              <Text style={styles.shareText}>
                {t('Todos da família verão este compromisso. Observações e informações complementares ficam só com você.')}
              </Text>
            </View>
            <Switch
              value={shared}
              onValueChange={(v) => {
                setEdited(true);
                setShared(v);
              }}
              accessibilityLabel={t('Compartilhar com a família')}
            />
          </View>
        ) : null}

        {family?.info && !fromFamily && !shared && sharesAvailability(family) ? (
          <View>
            <Text style={styles.label}>{t('Sem compartilhar, a família vê')}</Text>
            <View style={styles.chips}>
              {[false, true].map((value) => (
                <Pressable
                  key={String(value)}
                  style={[styles.chip, onlyMe === value && styles.chipActive]}
                  onPress={() => {
                    setEdited(true);
                    setOnlyMe(value);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: onlyMe === value }}
                >
                  <Text style={styles.chipText}>{value ? t('Só eu') : t('Só Ocupado')}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {family?.info && can(family.info.role, 'edit') && (shared || fromFamily) ? (
          <View>
            <Text style={styles.label}>{t('Convidados')}</Text>
            <View style={styles.chips}>
              {members.filter((m) => m.uid !== family.uid).map((m) => {
                const selected = participants.includes(m.uid);
                return (
                  <Pressable
                    key={m.uid}
                    style={[styles.chip, styles.memberChip, selected && styles.chipActive]}
                    onPress={() => {
                      setEdited(true);
                      setParticipants((list) => (selected ? list.filter((u) => u !== m.uid) : [...list, m.uid]));
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={t('Convidar {0}', m.displayName ?? t('Sem nome'))}
                  >
                    <View style={[styles.memberDot, { backgroundColor: memberColor(m.uid) }]} />
                    <Text style={styles.chipText}>{m.displayName ?? t('Sem nome')}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        <Pressable style={styles.moreBtn} onPress={() => setShowDetails(!showDetails)} accessibilityRole="button">
          <Text style={styles.moreText}>{showDetails ? t('Menos detalhes ▲') : t('Mais detalhes (categoria, valor, responsável) ▼')}</Text>
        </Pressable>

        {showDetails ? (
          <View>
            <Text style={styles.label}>{t('Categoria')}</Text>
            <View style={[styles.chips, doubt('category') && styles.doubtBox]}>
              {CATEGORIES.map((c) => (
                <Pressable
                  key={c.value}
                  style={[styles.chip, extraction.category.value === c.value && { backgroundColor: categoryColor(c.value) }]}
                  onPress={() => setField('category', c.value)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: extraction.category.value === c.value }}
                >
                  <Text style={[styles.chipText, extraction.category.value === c.value && { color: colors.onCategory }]}>{c.label}</Text>
                </Pressable>
              ))}
            </View>
            {doubt('category') ? <CheckButton onPress={() => checkField('category')} /> : null}

            <Text style={styles.label}>{t('Valor (R$)')}</Text>
            <TextInput
              style={[styles.input, doubt('amountMinor') && styles.doubt]}
              value={amountText}
              onChangeText={setAmount}
              placeholder={t('Ex.: 120,50')}
              placeholderTextColor={colors.placeholder}
              keyboardType="decimal-pad"
              accessibilityLabel={t('Valor em reais')}
            />
            {doubt('amountMinor') ? <CheckButton onPress={() => checkField('amountMinor')} /> : null}
            {doubt('currency') ? (
              <Text style={styles.note}>
                {t('Moeda sugerida: {0}', extraction.currency.value ?? '—')}{' '}<Text style={styles.bannerLink} onPress={() => checkField('currency')}>{t('Está certo')}</Text>
              </Text>
            ) : null}

            <Text style={styles.label}>{t('O que fazer')}</Text>
            <TextInput
              style={[styles.input, doubt('action') && styles.doubt]}
              value={extraction.action.value ?? ''}
              onChangeText={(v) => setField('action', v)}
              placeholder={t('Ex.: Pagar, Levar documento')}
              placeholderTextColor={colors.placeholder}
              accessibilityLabel={t('O que fazer')}
            />
            {doubt('action') ? <CheckButton onPress={() => checkField('action')} /> : null}

            {extraction.assigneeHint.value ? (
              <Text style={[styles.note, doubt('assigneeHint') && { color: colors.doubtText }]}>
                {t('A IA sugeriu: {0}', extraction.assigneeHint.value)}
                {doubt('assigneeHint') ? <Text style={styles.bannerLink} onPress={() => checkField('assigneeHint')}>{'  '}{t('Está certo')}</Text> : null}
              </Text>
            ) : null}

            <Text style={styles.label}>{t('Responsável')}</Text>
            <View style={styles.chips}>
              {members.map((m) => (
                <Pressable
                  key={m.uid}
                  style={[styles.chip, styles.memberChip, assigneeUid === m.uid && styles.chipActive]}
                  onPress={() => {
                    setEdited(true);
                    setAssigneeUid(m.uid);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: assigneeUid === m.uid }}
                >
                  <View style={[styles.memberDot, { backgroundColor: memberColor(m.uid) }]} />
                  <Text style={styles.chipText}>{m.displayName ?? t('Sem nome')}</Text>
                </Pressable>
              ))}
            </View>
            {family?.info && !fromFamily && !shared && assigneeUid !== family.uid && members.some((m) => m.uid === assigneeUid) ? (
              <Text style={[styles.note, { marginTop: 8 }]}>{t('Para esta pessoa ver o compromisso, ligue “Compartilhar com a família”.')}</Text>
            ) : null}
          </View>
        ) : null}
          </>
        )}
      </ScrollView>

      <View style={styles.footer} testID="footer">
        {saveHint ? <Text style={styles.saveHint}>{saveHint}</Text> : null}
        <Pressable
          style={[styles.saveBtn, (!confirmable || saving) && { opacity: 0.5 }]}
          onPress={onSave}
          disabled={!confirmable || saving}
          accessibilityRole="button"
          testID="save"
        >
          <Text style={styles.saveText}>{saving ? t('Salvando…') : kept.length > 0 ? t('Salvar as {0} datas', kept.length + 1) : t('Salvar')}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function CheckButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.checkBtn} accessibilityRole="button" accessibilityLabel={t('Está certo')}>
      <Text style={styles.checkText}>{t('✓ Está certo')}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  searching: { color: colors.text, fontSize: 17, fontWeight: '700', marginTop: 12, marginBottom: 4 },
  skeleton: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 },
  skeletonTile: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.surfaceRaised },
  skeletonLine: { height: 10, borderRadius: 5, backgroundColor: colors.surfaceRaised },
  whoCard: { backgroundColor: colors.doubtBackground, borderRadius: 16, padding: 14, marginVertical: 8, gap: 10 },
  whoTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  who: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 2, borderColor: 'transparent' },
  whoOn: { borderColor: colors.primary },
  otherCard: { backgroundColor: colors.surface, borderRadius: 12, padding: 12, marginBottom: 8, gap: 8 },
  otherHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  otherTitle: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '700', paddingVertical: 4 },
  otherOff: { color: colors.textMuted, fontWeight: '400' },
  otherWhen: { flexDirection: 'row', gap: 8 },
  safe: { flex: 1, backgroundColor: colors.background },
  loadingText: { color: colors.textMuted, textAlign: 'center', marginTop: 12 },
  h1: { color: colors.text, fontSize: 20, fontWeight: '800', marginBottom: 8 },
  note: { color: colors.textMuted, marginBottom: 8, lineHeight: 20 },
  banner: { backgroundColor: colors.doubtBackground, borderRadius: 10, padding: 12, marginBottom: 12 },
  bannerText: { color: colors.doubtText, fontSize: 14, lineHeight: 20 },
  bannerAction: { minHeight: 44, justifyContent: 'center' },
  bannerLink: { color: colors.link, fontWeight: '700', marginTop: 6 },
  titleInput: { color: colors.text, fontSize: 22, fontWeight: '700', borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: 10, marginBottom: 12 },
  doubt: { backgroundColor: colors.doubtBackground, borderColor: colors.doubtBorder, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10 },
  doubtBox: { backgroundColor: colors.doubtBackground, borderRadius: 12, padding: 6 },
  swatch: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
  swatchActive: { borderColor: colors.text },
  swatchDot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  swatchAuto: { color: colors.onCategory, fontWeight: '800' },
  label: { color: colors.textSoft, fontWeight: '700', marginTop: 18, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { backgroundColor: colors.surface, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9 },
  chipActive: { backgroundColor: colors.primarySoft },
  chipText: { color: colors.text, fontWeight: '600' },
  memberChip: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  memberDot: { width: 10, height: 10, borderRadius: 5 },
  input: { backgroundColor: colors.surface, borderRadius: 10, color: colors.text, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  multiline: { minHeight: 96, textAlignVertical: 'top' },
  area: { gap: 8, marginTop: 8 },
  areaBtn: { minHeight: 44, justifyContent: 'center' },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: 12, padding: 14, marginTop: 20 },
  familyNote: { marginTop: 18 },
  textBtn: { minHeight: 44, justifyContent: 'center' },
  formatRow: { flexDirection: 'row', gap: 24 },
  findBtn: { borderColor: colors.border, borderWidth: 1, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  shareTitle: { color: colors.text, fontWeight: '700' },
  shareText: { color: colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 2 },
  moreBtn: { marginTop: 20, paddingVertical: 10 },
  moreText: { color: colors.link, fontWeight: '700' },
  checkBtn: { alignSelf: 'flex-start', marginTop: 6, paddingVertical: 4 },
  checkText: { color: colors.doubtBorder, fontWeight: '700' },
  // In the normal flow, not position absolute: absolute children ignore the SafeAreaView padding and end up behind the navigation bar.
  footer: { padding: 16, backgroundColor: colors.background, borderTopWidth: 1, borderTopColor: colors.border },
  saveHint: { color: colors.textMuted, fontSize: 12, marginBottom: 8, textAlign: 'center' },
  saveBtn: { backgroundColor: colors.primary, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  saveText: { color: colors.onPrimary, fontSize: 16, fontWeight: '800' },
});
