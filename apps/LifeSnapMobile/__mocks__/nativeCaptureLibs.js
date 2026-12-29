// Jest mocks for native capture modules (camera, file picker, file system, recorder).
module.exports = {
  imagePicker: {
    launchCamera: jest.fn().mockResolvedValue({ assets: [{ base64: 'ZmFrZQ==', type: 'image/jpeg', fileName: 'foto.jpg' }] }),
    launchImageLibrary: jest.fn().mockResolvedValue({ didCancel: true }),
  },
  documentPicker: {
    pick: jest.fn().mockResolvedValue([{ uri: 'content://doc/1', name: 'boleto.pdf', type: 'application/pdf' }]),
    keepLocalCopy: jest.fn().mockResolvedValue([{ status: 'success', sourceUri: 'content://doc/1', localUri: 'file:///cache/boleto.pdf' }]),
    isErrorWithCode: (e) => !!e && typeof e.code === 'string',
    errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED' },
    types: { pdf: 'application/pdf', images: 'image/*', audio: 'audio/*' },
  },
  fs: {
    readFile: jest.fn().mockResolvedValue('ZmFrZQ=='),
    unlink: jest.fn().mockResolvedValue(undefined),
  },
  sound: {
    __esModule: true,
    default: { startRecorder: jest.fn().mockResolvedValue('file:///cache/rec.m4a'), stopRecorder: jest.fn().mockResolvedValue('file:///cache/rec.m4a') },
    OutputFormatAndroidType: { MPEG_4: 2 },
    AudioEncoderAndroidType: { AAC: 3 },
  },
};
Object.assign(module.exports.fs, {
  DocumentDirectoryPath: '/data/files',
  exists: jest.fn().mockResolvedValue(false),
  mkdir: jest.fn().mockResolvedValue(undefined),
  copyFile: jest.fn().mockResolvedValue(undefined),
  writeFile: jest.fn().mockResolvedValue(undefined),
  readDir: jest.fn().mockResolvedValue([]),
});
