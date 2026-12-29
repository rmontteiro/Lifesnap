import { PermissionsAndroid, Platform } from 'react-native';
import { launchCamera, launchImageLibrary, type ImagePickerResponse } from 'react-native-image-picker';
import { errorCodes, isErrorWithCode, keepLocalCopy, pick, types } from '@react-native-documents/picker';
import { readFile, unlink } from '@dr.pogodin/react-native-fs';
import Sound from 'react-native-nitro-sound';
import { AudioEncoderAndroidType, OutputFormatAndroidType } from 'react-native-nitro-sound';
import type { RecordForAnalysis } from '../api';
import { CaptureError, fileRecord } from './recordPayload';
import { t } from '../i18n';

/**
 * Native capture. Everything here stays on the phone; only the returned record is sent to the
 * server for AI analysis. `null` means the person cancelled.
 */

// 2000 px keeps bills readable while staying well under the 7 MB limit.
const PHOTO_OPTIONS = { mediaType: 'photo' as const, includeBase64: true, maxWidth: 2000, maxHeight: 2000, quality: 0.8 as const };

function fromImagePicker(result: ImagePickerResponse): RecordForAnalysis | null {
  if (result.didCancel) return null;
  if (result.errorCode === 'permission') throw new CaptureError(t('Permita o acesso à câmera nas configurações do celular.'));
  if (result.errorCode === 'camera_unavailable') throw new CaptureError(t('Câmera indisponível neste aparelho.'));
  if (result.errorCode) throw new CaptureError(result.errorMessage ?? t('Não foi possível abrir a câmera.'));
  const asset = result.assets?.[0];
  if (!asset) return null;
  return fileRecord({ base64: asset.base64, mimeType: asset.type, fileName: asset.fileName, kind: 'photo' });
}

export async function takePhoto(): Promise<RecordForAnalysis | null> {
  return fromImagePicker(await launchCamera({ ...PHOTO_OPTIONS, saveToPhotos: false, cameraType: 'back' }));
}

export async function choosePhoto(): Promise<RecordForAnalysis | null> {
  return fromImagePicker(await launchImageLibrary({ ...PHOTO_OPTIONS, selectionLimit: 1 }));
}

/** PDF, image or audio file chosen from the phone or from Google Drive. */
export async function chooseFile(): Promise<RecordForAnalysis | null> {
  let picked;
  try {
    [picked] = await pick({ type: [types.pdf, types.images, types.audio], allowMultiSelection: false });
  } catch (error) {
    if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED) return null;
    throw error;
  }
  if (!picked) return null;
  const [copy] = await keepLocalCopy({
    files: [{ uri: picked.uri, fileName: picked.name ?? 'documento' }],
    destination: 'cachesDirectory',
  });
  if (copy.status !== 'success') throw new CaptureError(t('Não foi possível ler o arquivo escolhido.'));
  const path = decodeURIComponent(copy.localUri.replace(/^file:\/\//, ''));
  try {
    const base64 = await readFile(path, 'base64');
    return fileRecord({ base64, mimeType: picked.type, fileName: picked.name });
  } finally {
    unlink(path).catch(() => undefined);
  }
}

export async function ensureMicrophonePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
    title: t('Gravar áudio'),
    message: t('O LifeSnap precisa do microfone para gravar um recado.'),
    buttonPositive: t('Permitir'),
    buttonNegative: t('Agora não'),
  });
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

/** AAC in an MP4 container (.m4a): small and accepted by the AI as audio/mp4. */
export async function startRecording(): Promise<void> {
  if (!(await ensureMicrophonePermission())) throw new CaptureError(t('Permita o uso do microfone para gravar.'));
  await Sound.startRecorder(undefined, {
    OutputFormatAndroid: OutputFormatAndroidType.MPEG_4,
    AudioEncoderAndroid: AudioEncoderAndroidType.AAC,
    AudioSamplingRate: 16000,
    AudioChannels: 1,
    AudioEncodingBitRate: 32000,
  });
}

export async function stopRecording(): Promise<RecordForAnalysis> {
  const uri = await Sound.stopRecorder();
  const path = decodeURIComponent(uri.replace(/^file:\/\//, ''));
  try {
    const base64 = await readFile(path, 'base64');
    return fileRecord({ base64, mimeType: 'audio/mp4', kind: 'audio' });
  } finally {
    unlink(path).catch(() => undefined);
  }
}

export async function cancelRecording(): Promise<void> {
  try {
    const uri = await Sound.stopRecorder();
    await unlink(decodeURIComponent(uri.replace(/^file:\/\//, '')));
  } catch {
    // Nothing was recording.
  }
}
