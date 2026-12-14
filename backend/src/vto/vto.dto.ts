import { applyDecorators } from '@nestjs/common';
import { PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { DateField, OptionalStr, PhoneField, Rule } from '../common/validators/validators.js';
import { MESSAGE } from '../military/employee-rules.js';
import type { VtoContactRole, VtoDisposalBasis } from '../shared/interfaces/vto.interface.js';
import { normalizePlate } from './utils/vto-plate.utils.js';
import {
  VTO_CONTACT_ROLES,
  VTO_DISPOSAL_BASES,
  VTO_DISPOSED_TO_MAX,
  VTO_LIMITS,
  VTO_MIN_YEAR,
} from './vto.constants.js';

const COUNT_MESSAGE = `Ціле число від 0 до ${VTO_LIMITS.count}`;
const trimmed = (v: unknown) => (typeof v === 'string' ? v.trim() : v);

/** A count of the form (containers, repairs): optional, a whole number ≥ 0. */
const Count = () =>
  applyDecorators(
    IsOptional(),
    IsInt({ message: COUNT_MESSAGE }),
    Min(0, { message: COUNT_MESSAGE }),
    Max(VTO_LIMITS.count, { message: COUNT_MESSAGE }),
  );

/** «Додати транспорт»: a vehicle or a piece of machinery (a trailer too). */
export class CreateVtoVehicleDto {
  @Transform(({ value }) => trimmed(value))
  @IsString({ message: 'Вкажіть тип транспортного засобу' })
  @IsNotEmpty({ message: 'Вкажіть тип транспортного засобу' })
  @MaxLength(VTO_LIMITS.type, { message: MESSAGE.tooLong(VTO_LIMITS.type) })
  type: string;

  @Transform(({ value }) => trimmed(value))
  @IsString({ message: 'Вкажіть марку' })
  @IsNotEmpty({ message: 'Вкажіть марку' })
  @MaxLength(VTO_LIMITS.brand, { message: MESSAGE.tooLong(VTO_LIMITS.brand) })
  brand: string;

  /** Upper case, no spaces; empty — machinery without a plate. */
  @Transform(({ value }) => (typeof value === 'string' ? normalizePlate(value) : value))
  @OptionalStr(VTO_LIMITS.plateNumber)
  plateNumber?: string;

  @Transform(({ value }) => trimmed(value))
  @OptionalStr(VTO_LIMITS.technicalCondition)
  technicalCondition?: string;

  @IsOptional()
  @ValidateIf((o: CreateVtoVehicleDto) => o.manufactureYear !== null)
  @IsInt({ message: 'Рік випуску — чотири цифри' })
  @Min(VTO_MIN_YEAR, { message: `Рік випуску — не раніше ${VTO_MIN_YEAR}` })
  @Rule((v: number) => v <= new Date().getFullYear() + 1, 'Рік випуску не може бути в майбутньому')
  manufactureYear?: number | null;

  /** Thousand UAH. */
  @IsOptional()
  @ValidateIf((o: CreateVtoVehicleDto) => o.residualValue !== null)
  @IsNumber({ maxDecimalPlaces: 3 }, { message: 'Вартість у тис. грн — число, до трьох знаків після коми' })
  @Min(0, { message: 'Вартість не може бути від’ємною' })
  @Max(VTO_LIMITS.residualValue, { message: 'Завелика вартість' })
  residualValue?: number | null;

  @DateField() acquiredAt?: string | null;

  @DateField()
  @Rule(
    (v: string, dto) => !dto.acquiredAt || v >= (dto.acquiredAt as string),
    'Дата зняття з обліку раніша за дату, з якої транспорт є',
  )
  disposedAt?: string | null;

  /** Sold, written off, handed over (for the notice to the TCK); null — not said. */
  @IsOptional()
  @ValidateIf((o: CreateVtoVehicleDto) => o.disposalBasis !== null)
  @IsIn(VTO_DISPOSAL_BASES, { message: 'Оберіть: продано, списано або передано' })
  disposalBasis?: VtoDisposalBasis | null;

  /** The new owner: the name and the code (ЄДРПОУ / РНОКПП). */
  @Transform(({ value }) => trimmed(value))
  @OptionalStr(VTO_DISPOSED_TO_MAX)
  disposedTo?: string;

  @IsOptional()
  @ValidateIf((o: CreateVtoVehicleDto) => o.driverEmployeeId !== null)
  @IsUUID('all', { message: 'Оберіть працівника зі списку' })
  driverEmployeeId?: string | null;

  @Transform(({ value }) => trimmed(value))
  @OptionalStr(VTO_LIMITS.notes)
  notes?: string;
}

/** Editing a vehicle: only the fields sent change. */
export class UpdateVtoVehicleDto extends PartialType(CreateVtoVehicleDto) {}

/** One head to be notified (section 4). */
export class VtoContactDto {
  @IsIn(VTO_CONTACT_ROLES, { message: 'Оберіть: директор, заступник (головний інженер) або кадровик' })
  role: VtoContactRole;

  @Transform(({ value }) => trimmed(value)) @OptionalStr(VTO_LIMITS.contactText) position?: string;
  @Transform(({ value }) => trimmed(value)) @OptionalStr(VTO_LIMITS.contactText) fullName?: string;
  @PhoneField() officePhone?: string;
  @Transform(({ value }) => trimmed(value)) @OptionalStr(VTO_LIMITS.garageLocation) address?: string;
  @PhoneField() mobilePhone?: string;
}

/** Section 6: one column of the containers (available or assigned). */
export class VtoContainerCountsDto {
  @Count() barrels100to150?: number;
  @Count() barrels200to250?: number;
  @Count() barrels300to350?: number;
  @Count() barrels400to500?: number;
  @Count() canisters?: number;
  @Count() handPumps?: number;
}

export class VtoContainersDto {
  @IsOptional() @ValidateNested() @Type(() => VtoContainerCountsDto) available?: VtoContainerCountsDto;
  @IsOptional() @ValidateNested() @Type(() => VtoContainerCountsDto) assigned?: VtoContainerCountsDto;
}

/** Section 7: one row of the repair capabilities. */
export class VtoRepairRowDto {
  @Transform(({ value }) => trimmed(value)) @OptionalStr(VTO_LIMITS.contactText) specialization?: string;
  @Count() vehiclesCapital?: number;
  @Count() vehiclesMedium?: number;
  @Count() engines?: number;
  @Count() units?: number;
  @Count() tires?: number;
  @Count() repairPlaces?: number;
}

/**
 * «Реквізити відомості», «Тара та ремонт»: a merge — every key is optional, a key not sent keeps its stored value.
 * The requisites page sends tckId, ownershipForm, garageLocation, contacts, alertPhone; the equipment page —
 * containers and repairs.
 */
export class VtoSettingsDto {
  @IsOptional()
  @ValidateIf((o: VtoSettingsDto) => o.tckId !== null)
  @IsUUID('all', { message: 'Оберіть ТЦК зі списку' })
  tckId?: string | null;

  @Transform(({ value }) => trimmed(value)) @OptionalStr(VTO_LIMITS.ownershipForm) ownershipForm?: string;
  @Transform(({ value }) => trimmed(value)) @OptionalStr(VTO_LIMITS.garageLocation) garageLocation?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(VTO_CONTACT_ROLES.length, { message: 'Не більше трьох керівників: директор, заступник, кадровик' })
  @ValidateNested({ each: true })
  @Type(() => VtoContactDto)
  @Rule(
    (v: VtoContactDto[]) => new Set(v.map((c) => c.role)).size === v.length,
    'Кожен керівник — лише один раз: директор, заступник (головний інженер), кадровик',
  )
  contacts?: VtoContactDto[];

  @PhoneField() alertPhone?: string;

  @IsOptional() @ValidateNested() @Type(() => VtoContainersDto) containers?: VtoContainersDto;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(VTO_LIMITS.repairs, { message: `Не більше ${VTO_LIMITS.repairs} рядків` })
  @ValidateNested({ each: true })
  @Type(() => VtoRepairRowDto)
  repairs?: VtoRepairRowDto[];
}
