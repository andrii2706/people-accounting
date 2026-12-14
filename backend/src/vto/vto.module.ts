import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tck } from '../dictionaries/tck.entity.js';
import { Employee } from '../employees/entities/employee.entity.js';
import { OutgoingLetter } from '../letters/entities/outgoing-letter.entity.js';
import { ReportsModule } from '../reports/reports.module.js';
import { VtoSettings } from './entities/vto-settings.entity.js';
import { VtoVehicle } from './entities/vto-vehicle.entity.js';
import { VtoController } from './vto.controller.js';
import { VtoService } from './vto.service.js';

/**
 * «Транспорт (ВТО)»: the vehicles and machinery of the legal entities and the statement of the military transport duty
 * (by 20 June and by 20 December). Its letter is formed by the letters module (type VTO_STATEMENT).
 */
@Module({
  imports: [TypeOrmModule.forFeature([VtoVehicle, VtoSettings, Employee, Tck, OutgoingLetter]), ReportsModule],
  controllers: [VtoController],
  providers: [VtoService],
  exports: [VtoService],
})
export class VtoModule {}
