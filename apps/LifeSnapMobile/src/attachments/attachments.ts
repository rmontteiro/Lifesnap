import { NativeModules } from 'react-native';
import { DocumentDirectoryPath, copyFile, exists, mkdir, readDir, readFile, unlink, writeFile } from '@dr.pogodin/react-native-fs';
import { errorCodes, isErrorWithCode, keepLocalCopy, pick, types } from '@react-native-documents/picker';
import { launchImageLibrary } from 'react-native-image-picker';
import { listLocalRecords, updateRecord, type Attachment, type LocalRecord } from '../records/localRecords';
import { t } from '../i18n';

/**
 * Photos and files attached to a record. They stay on the phone, in the app's own folder, named
 * only by their id; the Drive backup takes a copy (recordBackup.ts).
 */

export const MAX_ATTACHMENTS = 10;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export class AttachmentError extends Error {}

const folder = () => `${DocumentDirectoryPath}/anexos`;
export const attachmentPath = (id: string) => `${folder()}/${id.replace(/[^a-zA-Z0-9-]/g, '')}`;
const newId = () => `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const localPath = (uri: string) => decodeURIComponent(uri.replace(/^file:\/\//, ''));

interface Source { uri: string; name: string; mime: string; size: number }

async function choosePhoto(): Promise<Source | null> {
  const result = await launchImageLibrary({ mediaType: 'photo', selectionLimit: 1 });
  if (result.errorCode) throw new AttachmentError(result.errorMessage ?? t('Não foi possível abrir as fotos.'));
  const asset = result.assets?.[0];
  if (result.didCancel || !asset?.uri) return null;
  return { uri: asset.uri, name: asset.fileName ?? 'foto.jpg', mime: asset.type ?? 'image/jpeg', size: asset.fileSize ?? 0 };
}

async function chooseFile(): Promise<Source | null> {
  try {
    const [picked] = await pick({ type: [types.allFiles], allowMultiSelection: false });
    if (!picked) return null;
    if ((picked.size ?? 0) > MAX_ATTACHMENT_BYTES) throw new AttachmentError(t('O arquivo passa de 10 MB.'));
    const name = picked.name ?? 'arquivo';
    const [copy] = await keepLocalCopy({ files: [{ uri: picked.uri, fileName: name }], destination: 'cachesDirectory' });
    if (copy.status !== 'success') throw new AttachmentError(t('Não foi possível ler o arquivo escolhido.'));
    return { uri: copy.localUri, name, mime: picked.type ?? 'application/octet-stream', size: picked.size ?? 0 };
  } catch (error) {
    if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED) return null;
    throw error;
  }
}

/** Lets the person choose a photo or a file and keeps a copy with the record. Null = cancelled. */
export async function addAttachment(record: LocalRecord, from: 'photo' | 'file'): Promise<LocalRecord | null> {
  if ((record.attachments?.length ?? 0) >= MAX_ATTACHMENTS) throw new AttachmentError(t('Até {0} anexos por registro.', MAX_ATTACHMENTS));
  const source = await (from === 'photo' ? choosePhoto() : chooseFile());
  if (!source) return null;
  if (source.size > MAX_ATTACHMENT_BYTES) throw new AttachmentError(t('O arquivo passa de 10 MB.'));
  const attachment: Attachment = { id: newId(), name: source.name.slice(0, 120), mime: source.mime, size: source.size };
  await mkdir(folder());
  await copyFile(localPath(source.uri), attachmentPath(attachment.id));
  return updateRecord(record.id, r => ({ attachments: [...(r.attachments ?? []), attachment] }));
}

/** Takes it out of the record; the file goes at the next cleanup, so another date of a series keeps it. */
export function removeAttachment(recordId: string, attachmentId: string): Promise<LocalRecord | null> {
  return updateRecord(recordId, r => ({ attachments: r.attachments?.filter(a => a.id !== attachmentId) }));
}

/** Opens the file in the app of the phone that knows its type. */
export async function openAttachment(a: Attachment): Promise<void> {
  if (!(await exists(attachmentPath(a.id)))) throw new AttachmentError(t('O arquivo não está neste celular. Restaure o backup do Drive.'));
  try {
    await NativeModules.FileOpener.open(attachmentPath(a.id), a.mime, a.name);
  } catch {
    throw new AttachmentError(t('Nenhum aplicativo deste celular abre este tipo de arquivo.'));
  }
}

export const readAttachment = (id: string): Promise<string> => readFile(attachmentPath(id), 'base64');
export const hasAttachment = (id: string): Promise<boolean> => exists(attachmentPath(id));
export async function writeAttachment(id: string, base64: string): Promise<void> {
  await mkdir(folder());
  await writeFile(attachmentPath(id), base64, 'base64');
}

/** Removes every attached file (account deletion with "apagar registros"). */
export async function eraseAttachments(): Promise<void> {
  if (await exists(folder())) await unlink(folder());
}

/** Deletes the files no record points to. Run when the app opens, after any "Desfazer" is over. */
export async function cleanupAttachments(): Promise<void> {
  if (!(await exists(folder()))) return;
  const records = await listLocalRecords();
  // An empty list may also be a list that could not be read: nothing is deleted then.
  if (!records.length) return;
  const used = new Set(records.flatMap(r => r.attachments?.map(a => a.id) ?? []));
  for (const file of await readDir(folder())) if (!used.has(file.name)) await unlink(file.path);
}
