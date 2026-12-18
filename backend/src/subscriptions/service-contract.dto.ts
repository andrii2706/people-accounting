import { IsNotEmpty, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { IsIsoDate } from '../common/validators/validators.js';

/** «Додати договір»: the fields that come with the PDF (multipart). */
export class CreateServiceContractDto {
  @IsUUID('4', { message: 'Оберіть юрособу' })
  legalEntityId: string;

  @IsString()
  @IsNotEmpty({ message: 'Вкажіть номер договору' })
  @MaxLength(50, { message: 'Номер договору — до 50 символів' })
  @Matches(/^[\p{L}\p{N}/._ -]+$/u, { message: 'Номер договору — літери, цифри, «/», «-», «.»' })
  number: string;

  @IsIsoDate()
  date: string;
}
