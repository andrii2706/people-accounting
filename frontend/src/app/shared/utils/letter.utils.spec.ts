import type { EmployeeDetails } from '../interfaces/employee.interface';
import type { EmployeeNotice, LetterDetails } from '../interfaces/letter.interface';
import {
  deliveryForm,
  deliveryMethodText,
  deliveryState,
  deliveryUpdate,
  markSentRequest,
  receivedText,
  externalNoticeType,
  staffNoticeError,
  staffNoticeRequest,
  staffNoticeRows,
} from './letter.utils';

describe('externalNoticeType', () => {
  it('hiring, transfer and dismissal keep their type (column 18 of the lists)', () => {
    expect(externalNoticeType('HIRE')).toBe('HIRE');
    expect(externalNoticeType('POSITION')).toBe('POSITION');
    expect(externalNoticeType('DISMISSAL')).toBe('DISMISSAL');
  });

  it('other changes are «зміна облікових даних»', () => {
    expect(externalNoticeType('LAST_NAME')).toBe('DATA');
    expect(externalNoticeType('ACTUAL_ADDRESS')).toBe('DATA');
  });
});

const notice = (
  id: string,
  changeType: string,
  effectiveDate: string,
  number: string,
): EmployeeNotice =>
  ({
    id,
    changeType,
    effectiveDate,
    letter: { id: `l${id}`, number, date: effectiveDate, status: 'SENT', external: true },
  }) as unknown as EmployeeNotice;

const employee = (over: Partial<EmployeeDetails> = {}) =>
  ({
    hireDate: '2025-03-01',
    hireOrderDocName: 'наказ',
    hireOrderNumber: '12-к',
    hireOrderDate: '2025-02-27',
    position: 'старший інженер',
    positionSince: '2026-06-01',
    positions: [
      {
        position: 'інженер',
        department: '',
        since: '2025-03-01',
        orderDocName: '',
        orderNumber: '',
        orderDate: null,
      },
      {
        position: 'старший інженер',
        department: '',
        since: '2026-06-01',
        orderDocName: 'наказ',
        orderNumber: '40-к',
        orderDate: '2026-05-30',
      },
    ],
    dismissalDate: null,
    dismissalOrderDocName: '',
    dismissalOrderNumber: '',
    dismissalOrderDate: null,
    changes: [
      {
        id: 'c1',
        type: 'POSITION',
        effectiveDate: '2026-06-01',
        letter: null,
        skipped: false,
        overdue: true,
        newValue: 'старший інженер',
      },
    ],
    ...over,
  }) as unknown as EmployeeDetails;

describe('staffNoticeRows', () => {
  it('hiring with its notice, a transfer still in the queue', () => {
    const rows = staffNoticeRows(employee(), [notice('n1', 'HIRE', '2025-03-01', '15')]);
    expect(rows.map((r) => r.type)).toEqual(['HIRE', 'POSITION']);
    expect(rows[0].notices.map((n) => n.letter.number)).toEqual(['15']);
    expect(rows[0].detail).toBe('наказ № 12-к від 27.02.2025 · інженер');
    expect(rows[1]).toMatchObject({
      date: '2026-06-01',
      pendingId: 'c1',
      overdue: true,
      notices: [],
    });
    expect(rows[1].detail).toBe('наказ № 40-к від 30.05.2026 · старший інженер');
  });

  it('dismissal appears with the date of dismissal', () => {
    const rows = staffNoticeRows(employee({ dismissalDate: '2026-11-19', changes: [] }), []);
    expect(rows.at(-1)).toMatchObject({ type: 'DISMISSAL', date: '2026-11-19', pendingId: null });
  });

  it('a transfer known only from a notice still shows', () => {
    const rows = staffNoticeRows(employee({ positions: [], changes: [] }), [
      notice('n2', 'POSITION', '2026-01-10', '7'),
    ]);
    expect(rows.find((r) => r.type === 'POSITION')?.notices.map((n) => n.letter.number)).toEqual([
      '7',
    ]);
  });
});

describe('the notice typed in the card form', () => {
  it('the number and the date go together', () => {
    expect(staffNoticeError({ number: '', date: '' })).toBe('');
    expect(staffNoticeError({ number: '15/1', date: '' })).toMatch(/дату/);
    expect(staffNoticeError({ number: ' ', date: '2026-11-21' })).toMatch(/номер/);
    expect(staffNoticeError({ number: '15/1', date: '2026-11-21' })).toBe('');
  });

  it('the hiring: the queued change of the hiring leaves the queue', () => {
    const e = employee({
      id: 'e1',
      changes: [
        { id: 'h1', type: 'HIRE', letter: null, skipped: false },
        { id: 'p1', type: 'POSITION', letter: null, skipped: false },
      ],
    } as never);
    expect(staffNoticeRequest(e, 'HIRE', { number: ' 15 ', date: '2025-03-03' })).toEqual({
      employeeId: 'e1',
      number: '15',
      date: '2025-03-03',
      changeType: 'HIRE',
      effectiveDate: '2025-03-01',
      description: 'про прийняття на посаду інженер',
      changeIds: ['h1'],
    });
    expect(staffNoticeRequest(e, 'HIRE', { number: '', date: '' })).toBeNull();
  });

  it('the dismissal — only with its date', () => {
    expect(
      staffNoticeRequest(employee(), 'DISMISSAL', { number: '7', date: '2026-11-21' }),
    ).toBeNull();
    const e = employee({ dismissalDate: '2026-11-20' });
    expect(staffNoticeRequest(e, 'DISMISSAL', { number: '7', date: '2026-11-21' })).toMatchObject({
      changeType: 'DISMISSAL',
      effectiveDate: '2026-11-20',
      description: 'про звільнення з роботи',
    });
  });
});

describe('передача листа в ТЦК', () => {
  const SENT = { status: 'SENT' as const, sentAt: '2026-11-21T10:00:00Z' };
  const LETTER = {
    ...SENT,
    sentMethod: 'POST',
    sentTrack: 'RR1UA',
    receivedNumber: '',
    receivedDate: null,
  } as unknown as LetterDetails;

  it('стан: чернетка → передано → є файл → отримано ТЦК', () => {
    expect(deliveryState({ status: 'DRAFT' })).toBe('draft');
    expect(deliveryState(SENT)).toBe('sent');
    expect(deliveryState({ ...SENT, proofCount: 2 })).toBe('proof');
    expect(deliveryState({ ...SENT, proofCount: 2, receivedNumber: '45' })).toBe('received');
    expect(deliveryState({ ...SENT, receivedDate: '2026-11-25' })).toBe('received');
  });

  it('тексти: спосіб і трек-номер, вхідний № і дата', () => {
    expect(deliveryMethodText({ ...SENT, sentMethod: 'POST', sentTrack: 'RR1UA' })).toBe(
      'Укрпошта · RR1UA',
    );
    expect(deliveryMethodText({ ...SENT, sentMethod: 'HAND' })).toBe('Нарочно');
    expect(deliveryMethodText(SENT)).toBe('');
    expect(receivedText({ ...SENT, receivedNumber: '45', receivedDate: '2026-11-25' })).toBe(
      'вх. № 45 від 25.11.2026',
    );
    expect(receivedText({ ...SENT, receivedDate: '2026-11-25' })).toBe('отримано від 25.11.2026');
    expect(receivedText(SENT)).toBe('');
  });

  it('позначити переданим: спосіб обов’язковий; трек лише де він є; дата — коли не сьогодні', () => {
    const form = {
      method: '',
      track: ' x ',
      sentDate: '2026-11-21',
      receivedNumber: '',
      receivedDate: '',
    } as const;
    expect(markSentRequest({ ...form }, '2026-11-21')).toBeNull();
    expect(markSentRequest({ ...form, method: 'POST' }, '2026-11-21')).toEqual({
      method: 'POST',
      track: 'x',
    });
    expect(markSentRequest({ ...form, method: 'HAND' }, '2026-11-22')).toEqual({
      method: 'HAND',
      sentDate: '2026-11-21',
    });
  });

  it('зміни передачі: лише те, що змінилося', () => {
    const form = deliveryForm(LETTER);
    expect(deliveryUpdate(form, LETTER)).toEqual({});
    expect(
      deliveryUpdate({ ...form, receivedNumber: ' 45 ', receivedDate: '2026-11-25' }, LETTER),
    ).toEqual({
      receivedNumber: '45',
      receivedDate: '2026-11-25',
    });
    expect(deliveryUpdate({ ...form, method: 'HAND' }, LETTER)).toEqual({
      method: 'HAND',
      track: '',
    });
  });
});
