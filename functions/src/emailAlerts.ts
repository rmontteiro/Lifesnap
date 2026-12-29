import type { Firestore } from 'firebase-admin/firestore';
import { parseLang, type Lang } from './lang';

/**
 * E-mail reminders. The phone sends the title and the line of each notification it already computed;
 * the server keeps only the ones still to be sent, in emailReminders/{uid}, and sends them to the
 * verified e-mail of the account itself (never to an address chosen by the caller).
 */

export const MAX_ITEMS = 100;
export const MAX_PER_DAY = 30;
const MAX_TEXT = 200;
const MAX_AHEAD_MS = 400 * 86400000;
/** A message that could not be sent for this long is dropped. */
const GIVE_UP_MS = 86400000;

export interface EmailItem { at: number; title: string; body: string }
interface EmailDoc { items: EmailItem[]; nextAt: number | null; day?: string; sent?: number; lang?: Lang }

const MESSAGE: Record<Lang, { subject: string; footer: string }> = {
  pt: { subject: 'Lembrete', footer: 'Para não receber mais, desligue "Avisar também por e-mail" no registro, no app LifeSnap.' },
  en: { subject: 'Reminder', footer: 'To stop receiving these, turn off "Also remind by email" on the record, in the LifeSnap app.' },
  es: { subject: 'Recordatorio', footer: 'Para dejar de recibirlos, desactiva "Avisar también por correo" en el registro, en la app LifeSnap.' }
};

export class EmailAlertError extends Error {}

const line = (v: unknown) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, MAX_TEXT) : '');

export function parseItems(input: unknown, now: number): EmailItem[] {
  if (!Array.isArray(input) || input.length > MAX_ITEMS) throw new EmailAlertError('Invalid list of reminders.');
  return input.map((raw) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const at = item.at;
    const title = line(item.title);
    if (typeof at !== 'number' || !Number.isFinite(at) || at > now + MAX_AHEAD_MS || !title) throw new EmailAlertError('Invalid reminder.');
    return { at, title, body: line(item.body) };
  }).filter((item) => item.at > now);
}

const nextAt = (items: EmailItem[]) => (items.length ? Math.min(...items.map((i) => i.at)) : null);

/** Replaces the reminders still to come; the ones already due stay until they are sent. */
export async function setEmailReminders(args: { db: Firestore; uid: string; items: unknown; now: number; lang?: unknown }): Promise<{ count: number }> {
  const { db, uid, now } = args;
  const items = parseItems(args.items, now);
  const lang = parseLang(args.lang);
  const ref = db.doc(`emailReminders/${uid}`);
  await db.runTransaction(async (tx) => {
    const doc = (await tx.get(ref)).data() as EmailDoc | undefined;
    // Turning every alert off also removes what was due but not yet sent.
    const due = items.length ? (doc?.items ?? []).filter((i) => i.at <= now) : [];
    const all = [...due, ...items];
    if (!all.length && !doc) return;
    tx.set(ref, { items: all, nextAt: nextAt(all), ...(lang === 'pt' ? {} : { lang }), ...(doc?.day ? { day: doc.day, sent: doc.sent ?? 0 } : {}) });
  });
  return { count: items.length };
}

export type SendEmail = (to: string, subject: string, text: string) => Promise<void>;

/** Sends what is due. Each message is taken from the list before it goes, so it is not sent twice. */
export async function sendDueEmails(args: {
  db: Firestore;
  now: number;
  emailOf: (uid: string) => Promise<string | null>;
  send: SendEmail;
}): Promise<number> {
  const { db, now, emailOf, send } = args;
  const waiting = await db.collection('emailReminders').where('nextAt', '<=', now).limit(100).get();
  let total = 0;
  for (const { ref, id: uid } of waiting.docs) {
    const day = new Date(now).toISOString().slice(0, 10);
    let message = MESSAGE.pt;
    const due = await db.runTransaction(async (tx) => {
      const doc = (await tx.get(ref)).data() as EmailDoc | undefined;
      if (!doc) return [];
      message = MESSAGE[doc.lang ?? 'pt'];
      const rest = doc.items.filter((i) => i.at > now);
      const used = doc.day === day ? doc.sent ?? 0 : 0;
      const taken = doc.items.filter((i) => i.at <= now && i.at > now - GIVE_UP_MS).slice(0, Math.max(0, MAX_PER_DAY - used));
      tx.set(ref, { items: rest, nextAt: nextAt(rest), day, sent: used + taken.length, ...(doc.lang ? { lang: doc.lang } : {}) });
      return taken;
    });
    if (!due.length) continue;
    const to = await emailOf(uid);
    if (!to) continue;
    const failed: EmailItem[] = [];
    for (const item of due) {
      try {
        await send(to, `${message.subject}: ${item.title}`, `${item.title}\n${item.body}\n\n${message.footer}`);
        total++;
      } catch {
        failed.push(item);
      }
    }
    if (failed.length) {
      await db.runTransaction(async (tx) => {
        const doc = (await tx.get(ref)).data() as EmailDoc | undefined;
        if (!doc) return;
        const items = [...failed, ...doc.items];
        tx.set(ref, { ...doc, items, nextAt: nextAt(items), sent: Math.max(0, (doc.sent ?? 0) - failed.length) });
      });
    }
  }
  return total;
}
