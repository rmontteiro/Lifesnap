import { PermissionsAndroid, Platform } from 'react-native';
import { launchCamera } from 'react-native-image-picker';
import { pick } from '@react-native-documents/picker';
import { readFile, unlink } from '@dr.pogodin/react-native-fs';
import { chooseFile, choosePhoto, startRecording, stopRecording, takePhoto } from '../src/capture/nativeCapture';

test('a camera photo becomes a photo record with base64 and a size limit on the picture', async () => {
  expect(await takePhoto()).toEqual({ kind: 'photo', mimeType: 'image/jpeg', dataBase64: 'ZmFrZQ==' });
  expect((launchCamera as jest.Mock).mock.calls[0][0]).toMatchObject({ includeBase64: true, maxWidth: 2000 });
});

test('cancelling the gallery returns null', async () => {
  expect(await choosePhoto()).toBeNull();
});

test('a picked PDF is copied locally, read as base64 and the copy deleted', async () => {
  expect(await chooseFile()).toEqual({ kind: 'document', mimeType: 'application/pdf', dataBase64: 'ZmFrZQ==' });
  expect(readFile).toHaveBeenCalledWith('/cache/boleto.pdf', 'base64');
  expect(unlink).toHaveBeenCalledWith('/cache/boleto.pdf');
});

test('cancelling the file picker returns null', async () => {
  (pick as jest.Mock).mockRejectedValueOnce({ code: 'OPERATION_CANCELED' });
  expect(await chooseFile()).toBeNull();
});

test('audio is recorded as m4a after the microphone permission and sent as audio/mp4', async () => {
  Platform.OS = 'android';
  const spy = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
  await startRecording();
  expect(spy).toHaveBeenCalled();
  expect(await stopRecording()).toEqual({ kind: 'audio', mimeType: 'audio/mp4', dataBase64: 'ZmFrZQ==' });
});

test('recording without microphone permission is refused', async () => {
  Platform.OS = 'android';
  jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
  await expect(startRecording()).rejects.toThrow(/microfone/);
});
