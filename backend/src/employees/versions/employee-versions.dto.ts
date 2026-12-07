import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { IsIsoDate } from '../../common/validators/validators.js';
import { MESSAGE } from '../../military/employee-rules.js';
import { ChangeMetaDto } from '../employees.dto.js';
import { RESTORE_REASON_MAX } from './employee-versions.constants.js';

/** «Показати дані станом на…». */
export class VersionAsOfQueryDto {
  @IsIsoDate({}, { message: 'Вкажіть дату' }) date: string;
}

/** «Повернути попередні дані»: the whole card of the version, or only the chosen fields. */
export class RestoreVersionDto {
  /** Keys of the fields to restore; without them — every field that differs. */
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty({ message: 'Оберіть хоча б одне поле' })
  @ArrayMaxSize(100)
  @IsString({ each: true })
  fields?: string[];

  // spaces alone are not a reason
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Вкажіть причину повернення' })
  @IsNotEmpty({ message: 'Вкажіть причину повернення' })
  @MaxLength(RESTORE_REASON_MAX, { message: MESSAGE.tooLong(RESTORE_REASON_MAX) })
  reason: string;

  /** The date and the grounds for the TCK notice — as on a save of the card. */
  @IsOptional()
  @ValidateNested()
  @Type(() => ChangeMetaDto)
  changeMeta?: ChangeMetaDto;
}
