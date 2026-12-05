import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { flattenValidationErrors } from '../../common/validators/validators.js';
import { DEFAULT_LIST_SECTION } from './lists.constants.js';
import { ListSectionSettingsDto } from './lists.dto.js';

async function errorsOf(payload: Record<string, unknown>) {
  const dto = plainToInstance(ListSectionSettingsDto, payload);
  return flattenValidationErrors(await validate(dto, { whitelist: true, forbidNonWhitelisted: true }));
}

const { template: _template, ...valid } = DEFAULT_LIST_SECTION;
const fields = async (payload: Record<string, unknown>) => (await errorsOf(payload)).map((e) => e.field);

describe('валідація вигляду списку: порядок і підзаголовки', () => {
  it('приймає список критеріїв і 0–3 рівні підзаголовків', async () => {
    expect(await errorsOf(valid)).toEqual([]);
    expect(await errorsOf({ ...valid, sort: ['RANK'], groupBy: ['TCK', 'DEPARTMENT'] })).toEqual([]);
    expect(await errorsOf({ ...valid, groupBy: ['DEPARTMENT', 'CATEGORY', 'TCK'] })).toEqual([]);
  });

  it('відхиляє старий рядок, порожній порядок, повтори й невідомі значення', async () => {
    expect(await fields({ ...valid, sort: 'NAME' })).toContain('sort');
    expect(await fields({ ...valid, sort: [] })).toContain('sort');
    expect(await fields({ ...valid, sort: ['NAME', 'NAME'] })).toContain('sort');
    expect(await fields({ ...valid, sort: ['NAME', 'AGE'] })).toContain('sort');
    expect(await fields({ ...valid, groupBy: 'NONE' })).toContain('groupBy');
    expect(await fields({ ...valid, groupBy: ['NONE'] })).toContain('groupBy');
    expect(await fields({ ...valid, groupBy: ['TCK', 'TCK'] })).toContain('groupBy');
  });
});
