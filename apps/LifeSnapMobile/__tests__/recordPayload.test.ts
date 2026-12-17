import {
  CaptureError, MAX_AUDIO_SECONDS, MAX_FILE_BYTES, MAX_PDF_PAGES, fileRecord, kindForMime, resolveMimeType, serverLimitMessage, textRecord,
} from '../src/capture/recordPayload';

const b64 = 'ZmFrZS1ieXRlcw=='; // base64 of "fake-bytes"

test('resolves MIME types from the picker or the file name', () => {
  expect(resolveMimeType('image/jpg')).toBe('image/jpeg');
  expect(resolveMimeType('audio/mp4; codecs=aac')).toBe('audio/mp4');
  expect(resolveMimeType(null, 'conta.PDF')).toBe('application/pdf');
  expect(resolveMimeType('application/octet-stream', 'gravacao.m4a')).toBe('audio/mp4');
  expect(resolveMimeType(null, 'planilha.xlsx')).toBeNull();
  expect(kindForMime('video/mp4')).toBeNull();
});

test('builds records for photo, PDF and audio', () => {
  expect(fileRecord({ base64: b64, mimeType: 'image/jpeg' })).toEqual({ kind: 'photo', mimeType: 'image/jpeg', dataBase64: b64 });
  expect(fileRecord({ base64: b64, mimeType: null, fileName: 'boleto.pdf' }).kind).toBe('document');
  expect(fileRecord({ base64: b64, mimeType: 'audio/mp4', kind: 'audio' }).kind).toBe('audio');
  // A photo picked from the file picker is still sent as a photo.
  expect(fileRecord({ base64: b64, mimeType: 'image/png', fileName: 'x.png' }).kind).toBe('photo');
});

test('rejects unsupported, empty and oversized files before sending', () => {
  expect(() => fileRecord({ base64: b64, mimeType: 'video/mp4' })).toThrow(CaptureError);
  expect(() => fileRecord({ base64: '', mimeType: 'image/jpeg' })).toThrow(CaptureError);
  const big = 'A'.repeat(Math.ceil((MAX_FILE_BYTES + 10) / 3) * 4);
  expect(() => fileRecord({ base64: big, mimeType: 'image/jpeg' })).toThrow(/7 MB/);
});

test('text records are trimmed and limited', () => {
  expect(textRecord('  Reunião de pais dia 20  ')).toEqual({ kind: 'text', text: 'Reunião de pais dia 20' });
  expect(() => textRecord('   ')).toThrow(CaptureError);
  expect(() => textRecord('x'.repeat(8001))).toThrow(CaptureError);
});

describe('serverLimitMessage', () => {
  it('explains audio and PDF limits in Portuguese', () => {
    expect(serverLimitMessage({ details: { reason: 'audio-too-long' } })).toContain('5 minutos');
    expect(serverLimitMessage({ details: { reason: 'pdf-too-long' } })).toContain('10 páginas');
  });

  it('returns null for other errors', () => {
    expect(serverLimitMessage(new Error('rede'))).toBeNull();
    expect(serverLimitMessage({ details: { reason: 'outra' } })).toBeNull();
    expect(serverLimitMessage(null)).toBeNull();
  });

  it('exposes the limits used by the server', () => {
    expect(MAX_AUDIO_SECONDS).toBe(300);
    expect(MAX_PDF_PAGES).toBe(10);
  });
});
