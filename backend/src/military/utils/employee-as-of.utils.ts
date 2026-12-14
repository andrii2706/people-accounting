/**
 * The card of an employee as it reads on a date: nothing dated after the date stays in it. The lists, the extracts
 * and the operational report for a date are built from such cards, so no column shows the future — a dismissal that
 * came later, a later position, an order or a document issued afterwards.
 *
 * The saved versions of the cards (EmployeeVersionStore) give the values that carry no date of their own (address,
 * rank, deferral, reservation …); this rule is applied on top of them and on the cards that have no version.
 */
import type { EmployeePosition } from '../../employees/entities/employee-position.entity.js';
import type { Employee } from '../../employees/entities/employee.entity.js';
import { positionOrderText } from '../../employees/utils/employee-normalize.utils.js';
import type { IsoDate } from '../../shared/interfaces/common.interface.js';

/** Dated after the day in question (an empty date is never «after»). */
const after = (value: string | null | undefined, date: IsoDate) => !!value && value > date;

/**
 * The position held on the date: the latest one taken on or before it. Positions without a date count as the
 * earliest; when every position is later than the date (the data disagree with the hiring date), the first one.
 */
export function positionAsOf<T extends Pick<EmployeePosition, 'since'>>(positions: T[], date: IsoDate): T | null {
  const sorted = [...positions].sort((a, b) => (a.since ?? '').localeCompare(b.since ?? ''));
  return sorted.findLast((p) => !after(p.since, date)) ?? sorted[0] ?? null;
}

/**
 * A copy of the card without anything dated after the date; the card itself is never changed.
 * A dismissal on the date itself has happened: the person is shown as dismissed from the day of the dismissal.
 */
export function employeeAsOf(live: Employee, date: IsoDate): Employee {
  const e = Object.assign(Object.create(Object.getPrototypeOf(live) as object) as Employee, live);

  // dismissal: still to come — the person works; an order signed later is not known yet
  const dismissedLater = after(e.dismissalDate, date);
  if (dismissedLater) e.dismissalDate = null;
  if (dismissedLater || after(e.dismissalOrderDate, date)) {
    e.dismissalOrderDocName = '';
    e.dismissalOrderNumber = '';
    e.dismissalOrderDate = null;
  }

  // hiring order signed after the date
  if (after(e.hireOrderDate, date)) {
    e.hireOrderDocName = '';
    e.hireOrderNumber = '';
    e.hireOrderDate = null;
  }

  // position: the one held on the date, later appointments and transfers are dropped
  if (e.positions?.length) {
    const current = positionAsOf(e.positions, date)!;
    const latest = positionAsOf(e.positions, '9999-12-31');
    e.positions = e.positions.filter((p) => p === current || !after(p.since, date));
    // the card mirrors its latest position; an earlier one is mirrored the same way
    if (current !== latest) {
      e.position = current.position;
      e.department = current.department ?? '';
      e.positionSince = current.since ?? null;
      e.positionOrder = positionOrderText(current);
    }
    if (after(current.orderDate, date)) {
      e.positionOrder = '';
      // column 17 falls back to the hiring order — it is not the order of a transfer
      if (current !== positionAsOf(e.positions, '')) {
        e.hireOrderDocName = '';
        e.hireOrderNumber = '';
        e.hireOrderDate = null;
      }
    }
  } else if (after(e.positionSince, date)) {
    // no history of positions: the later appointment is unknown on the date — the hiring date and order stay
    e.positionSince = null;
    e.positionOrder = '';
  }

  // military service
  if (after(e.mobilizationOrderDate, date)) e.mobilizationOrderDate = null;
  const mobilizedLater = after(e.mobilizedAt, date);
  if (mobilizedLater) {
    e.mobilizedAt = null;
    e.mobilizationReleaseOrder = '';
  }
  if (mobilizedLater || after(e.demobilizedAt, date)) {
    e.demobilizedAt = null;
    e.readmissionOrder = '';
  }

  // documents issued after the date did not exist; an e-document generated later keeps its details only
  e.militaryDocuments = (e.militaryDocuments ?? [])
    .filter((d) => !after(d.issuedAt, date))
    .map((d) =>
      after(d.generatedDate, date)
        ? Object.assign(Object.create(Object.getPrototypeOf(d) as object) as typeof d, d, {
            generatedDate: null,
            generatedTime: '',
          })
        : d,
    );
  if (after(e.passportIssuedAt, date)) {
    e.passportSeries = '';
    e.passportNumber = '';
    e.passportIssuedBy = '';
    e.passportIssuedAt = null;
  }
  if (after(e.foreignPassportIssuedAt, date)) {
    e.foreignPassportSeries = '';
    e.foreignPassportNumber = '';
    e.foreignPassportIssuedBy = '';
    e.foreignPassportIssuedAt = null;
    e.foreignPassportValidUntil = null;
  }

  // fitness established by a later medical commission
  if (after(e.fitnessDate, date)) {
    e.fitness = '';
    e.fitnessBasis = '';
    e.fitnessDate = null;
  }

  // education documents received later, family members born later
  if (e.educations) e.educations = e.educations.filter((d) => !after(d.documentDate, date));
  if (after(e.educationDocumentDate, date)) {
    e.educationLevel = '';
    e.educationSpecialty = '';
    e.educationDocument = '';
    e.educationDocumentDate = null;
  }
  if (e.familyMembers) e.familyMembers = e.familyMembers.filter((m) => !after(m.birthDate, date));

  return e;
}
