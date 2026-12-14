import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsInt,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsIsoDate, NotFuture } from '../common/validators/validators.js';
import type { ListGroup } from '../shared/interfaces/dictionary.interface.js';
import type { LetterType, LetterStatus, SentMethod } from '../shared/interfaces/letter.interface.js';
import { LETTER_TYPES, NOTICE_STATES, SENT_METHODS } from './letters.constants.js';
import { VTO_DISPOSAL_MAX_VEHICLES } from '../vto/vto.constants.js';

export class CreateChangeNoticeDto {
  @IsUUID() employeeId: string;

  /** Which changes to include; all pending ones when omitted. */
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) changeIds?: string[];

  @IsOptional() @IsIsoDate() date?: string;
  @IsOptional() @IsString() @MaxLength(50) number?: string;
}

/**
 * Notices for several employees at once. Employees are grouped by their TCK:
 * one letter (with one cover letter and inventory) is created per TCK.
 */
export class CreateChangeNoticesDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Оберіть хоча б одного працівника' })
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  employeeIds: string[];

  /** Which changes to include; all pending changes of the selected employees when omitted. */
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) changeIds?: string[];

  @IsOptional() @IsIsoDate() date?: string;
}

export class NoticeQueryDto {
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @IsUUID() letterId?: string;
}

/** «Надіслані»: by the employee's name, the state of the delivery and the date of the letter. */
export class NoticeRegistryQueryDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsIn(NOTICE_STATES) state?: (typeof NOTICE_STATES)[number];
  @IsOptional() @IsIsoDate() from?: string;
  @IsOptional() @IsIsoDate() to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10000) page?: number;
}

export class CreateReportLetterDto {
  @IsIn(['LISTS', 'OPERATIONAL_REPORT']) type: Extract<LetterType, 'LISTS' | 'OPERATIONAL_REPORT'>;

  /** Date the report is made as of. */
  @IsIsoDate() reportDate: string;

  @IsOptional()
  @IsArray()
  @IsIn(['G1', 'G1R', 'G2', 'G2R', 'G3', 'G3R', 'G4', 'G4R'], { each: true })
  groups?: ListGroup[];

  /** For an extract — specific employees. */
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) employeeIds?: string[];

  @IsOptional() @IsUUID() tckId?: string;
  /** Extract about the people registered at `tckId` (lists only). */
  @IsOptional() @IsBoolean() byTck?: boolean;
  /** Sender; required when there are several legal entities. */
  @IsOptional() @IsUUID() legalEntityId?: string;
  /** Formed lists to register (LISTS): the letter prints exactly them. */
  @IsOptional() @IsUUID() snapshotId?: string;
  @IsOptional() @IsIsoDate() date?: string;
  @IsOptional() @IsString() @MaxLength(50) number?: string;
}

export class UpdateLetterDto {
  @IsOptional() @IsString() @MaxLength(50) number?: string;
  @IsOptional() @IsIsoDate() date?: string;
  @IsOptional() @IsString() @MaxLength(500) subject?: string;
  @IsOptional() @IsUUID() tckId?: string;
}

const METHOD_MESSAGE = 'Оберіть спосіб передачі: Укрпошта, нарочно, СЕД або e-mail з КЕП';

/** «Позначити переданим у ТЦК»: how and when it was handed over. */
export class MarkSentDto {
  @IsIn(SENT_METHODS, { message: METHOD_MESSAGE }) method: SentMethod;

  /** Tracking number / EDMS registration number / the e-mail address of the TCK. */
  @IsOptional() @IsString() @MaxLength(100, { message: 'Не більше 100 символів' }) track?: string;

  /** The day it was handed over when it is marked later; today when omitted. */
  @IsOptional() @IsIsoDate() @NotFuture() sentDate?: string;
}

/** Delivery details added later: the tracking number, the TCK incoming number and date from the stamp. */
export class UpdateDeliveryDto {
  @IsOptional() @IsIn(SENT_METHODS, { message: METHOD_MESSAGE }) method?: SentMethod;
  @IsOptional() @IsString() @MaxLength(100, { message: 'Не більше 100 символів' }) track?: string;
  @IsOptional() @IsString() @MaxLength(50, { message: 'Не більше 50 символів' }) receivedNumber?: string;
  @IsOptional() @IsIsoDate({ nullable: true }) @NotFuture() receivedDate?: string | null;
}

/**
 * «Сформувати відомість» (Транспорт (ВТО)): the statement on the date is frozen into a new letter to the TCK chosen in
 * the settings of the statement.
 */
export class CreateVtoLetterDto {
  /** Sender; required when there are several legal entities. */
  @IsOptional() @IsUUID('all', { message: 'Оберіть юридичну особу' }) legalEntityId?: string;

  /** The date the statement is made as of: today or earlier (the cards are not known ahead). */
  @IsIsoDate() @NotFuture() reportDate: string;

  @IsOptional() @IsIsoDate() date?: string;
  @IsOptional() @IsString() @MaxLength(50, { message: 'Не більше 50 символів' }) number?: string;
}

/**
 * «Сформувати повідомлення ТЦК» (Транспорт і техніка): the vehicles taken off the books are frozen into a new letter
 * VTO_DISPOSAL_NOTICE (p. 15 of the Regulation on the military transport duty — within 7 days of the disposal).
 */
export class CreateVtoDisposalLetterDto {
  /** Sender; required when there are several legal entities. */
  @IsOptional() @IsUUID('all', { message: 'Оберіть юридичну особу' }) legalEntityId?: string;

  /** The vehicles of the legal entity taken off the books. */
  @IsArray({ message: 'Оберіть транспорт' })
  @ArrayMinSize(1, { message: 'Оберіть транспорт' })
  @ArrayMaxSize(VTO_DISPOSAL_MAX_VEHICLES, { message: `Не більше ${VTO_DISPOSAL_MAX_VEHICLES} одиниць в одному листі` })
  @IsUUID('all', { each: true, message: 'Оберіть транспорт зі списку' })
  vehicleIds: string[];

  @IsOptional() @IsIsoDate() date?: string;
  @IsOptional() @IsString() @MaxLength(50, { message: 'Не більше 50 символів' }) number?: string;
}

export class LetterQueryDto {
  @IsOptional() @IsIn(LETTER_TYPES) type?: LetterType;
  @IsOptional() @IsIn(['DRAFT', 'SENT']) status?: LetterStatus;
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @IsString() year?: string;
}

/**
 * A notice sent to the TCK before the system (or outside it): entered by hand with its real number and date,
 * so the history of the employee is complete. It can close pending changes it reported.
 */
export class CreateExternalNoticeDto {
  @IsUUID('all', { message: 'Оберіть працівника' }) employeeId: string;

  @IsString()
  @IsNotEmpty({ message: 'Вкажіть вихідний номер листа' })
  @MaxLength(50, { message: 'Не більше 50 символів' })
  number: string;

  @IsIsoDate() @NotFuture() date: string;

  @IsIn(['HIRE', 'POSITION', 'DISMISSAL', 'DATA'], { message: 'Оберіть тип повідомлення' })
  changeType: 'HIRE' | 'POSITION' | 'DISMISSAL' | 'DATA';

  /** Date the reported change took effect; the letter date when omitted. */
  @IsOptional() @IsIsoDate() effectiveDate?: string;

  /** TCK the notice was sent to; the employee's TCK when omitted. */
  @IsOptional() @IsUUID('all', { message: 'Оберіть ТЦК зі списку' }) tckId?: string;

  /** What was reported, in a few words (shown in the history). */
  @IsOptional() @IsString() @MaxLength(1000, { message: 'Не більше 1000 символів' }) description?: string;

  /** Pending changes this notice reported — they leave the queue. */
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) changeIds?: string[];
}
