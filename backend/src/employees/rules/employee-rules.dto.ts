import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';
import { IsIsoDate, NotFuture } from '../../common/validators/validators.js';
import { RULES_BULK_MAX } from './employee-rules.constants.js';

/** «Ознайомлені з правилами»: the chosen employees signed the sheet on this day. */
export class AcknowledgeRulesDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Оберіть працівників' })
  @ArrayMaxSize(RULES_BULK_MAX, { message: `Не більше ${RULES_BULK_MAX} працівників за раз` })
  @IsUUID('4', { each: true, message: 'Некоректний працівник' })
  employeeIds: string[];

  @IsIsoDate({}, { message: 'Вкажіть дату ознайомлення' })
  @NotFuture()
  rulesAcknowledgedAt: string;
}
