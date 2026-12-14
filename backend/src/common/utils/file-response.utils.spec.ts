import { describe, expect, it } from 'vitest';
import { fileNamePart } from './file-response.utils.js';

describe('fileNamePart', () => {
  it('назва ТЦК у назві файлу — без символів, яких не дозволяє Windows', () => {
    expect(fileNamePart('Галицько-Франківський ОРТЦК та СП (м. Львів)')).toBe(
      'Галицько-Франківський ОРТЦК та СП (м. Львів)',
    );
    expect(fileNamePart('ТЦК "Схід" / відділ: 2 *')).toBe('ТЦК Схід відділ 2');
  });
});
