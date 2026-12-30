import type { Firestore } from 'firebase-admin/firestore';
import { leaveFamily } from './family';
import { leaveViewing } from './viewers';

/**
 * Deletes everything the server keeps about one account (Google Play "account deletion" and LGPD art. 18).
 *
 * - users/{uid}: subscription, credits and usage counts are erased.
 * - playPurchaseTokens: the link between a subscription purchase and the account is erased.
 * - playCreditTokens: the hash stays, without the account id, so a one-time purchase cannot be
 *   redeemed again by another account (fraud prevention, stated in the privacy policy).
 * - aptoidePurchases: the same as playCreditTokens.
 * - The login goes last: if something fails before it, the person can still sign in and try again.
 *
 * - usage/{uid}: the usage days sent with consent are erased.
 * - emailReminders/{uid}: the reminders still to be sent by e-mail are erased.
 * - viewing: the accesses to other families end, and the person's name leaves them.
 * - family: the person leaves it and what they shared is erased; if they own it, the whole family is.
 *
 * Other records live on the phone and in the person's own Drive, so there is nothing of them to erase here.
 */
export async function deleteAccountData(args: {
  db: Firestore;
  uid: string;
  deleteLogin: (uid: string) => Promise<void>;
}): Promise<void> {
  const { db, uid, deleteLogin } = args;
  await leaveFamily({ db, uid });
  await leaveViewing({ db, uid });
  const [subscriptionTokens, creditTokens, aptoidePurchases] = await Promise.all([
    db.collection('playPurchaseTokens').where('uid', '==', uid).get(),
    db.collection('playCreditTokens').where('uid', '==', uid).get(),
    db.collection('aptoidePurchases').where('uid', '==', uid).get()
  ]);
  const writer = db.bulkWriter();
  const writes: Promise<unknown>[] = [];
  for (const doc of subscriptionTokens.docs) writes.push(writer.delete(doc.ref));
  for (const doc of [...creditTokens.docs, ...aptoidePurchases.docs]) writes.push(writer.update(doc.ref, { uid: null }));
  await Promise.all([writer.close(), ...writes]);
  await db.doc(`emailReminders/${uid}`).delete();
  await db.doc(`usage/${uid}`).delete();
  await db.recursiveDelete(db.doc(`users/${uid}`));
  try {
    await deleteLogin(uid);
  } catch (error) {
    // Already gone (a repeated request): the result is what the person asked for.
    if ((error as { code?: string })?.code !== 'auth/user-not-found') throw error;
  }
}
