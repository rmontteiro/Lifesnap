/**
 * @format
 */

import {
  canConfirm,
  highUncertaintyFields,
  isExtractionV1,
  type ExtractionV1,
} from '@lifesnap/shared';

const demoExtraction: ExtractionV1 = {
  schemaVersion: 1,
  category: { value: 'other', uncertainty: 'high' },
  title: { value: null, uncertainty: 'missing' },
  dueDate: { value: null, uncertainty: 'missing' },
  amountMinor: { value: null, uncertainty: 'missing' },
  currency: { value: null, uncertainty: 'missing' },
  assigneeHint: { value: null, uncertainty: 'missing' },
  action: { value: null, uncertainty: 'missing' },
};

describe('ReviewScreen confirmation logic (@lifesnap/shared contracts)', () => {
  test('demo extraction satisfies the shared schema', () => {
    expect(isExtractionV1(demoExtraction)).toBe(true);
  });

  test('cannot confirm while required fields are missing', () => {
    expect(canConfirm(demoExtraction, highUncertaintyFields(demoExtraction))).toBe(false);
  });

  test('can confirm after filling title/date and reviewing uncertain fields', () => {
    const edited: ExtractionV1 = {
      ...demoExtraction,
      title: { value: 'Conta de luz', uncertainty: 'low' },
      dueDate: { value: '2026-01-10', uncertainty: 'low' },
    };
    expect(canConfirm(edited, highUncertaintyFields(edited))).toBe(true);
  });
});
