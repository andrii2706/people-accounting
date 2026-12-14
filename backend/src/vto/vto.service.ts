import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { todayIso } from '../common/utils/dates.utils.js';
import { fileNamePart } from '../common/utils/file-response.utils.js';
import { fieldErrors } from '../common/validators/validators.js';
import { buildVtoStatement } from '../documents/vto.builder.js';
import { Tck } from '../dictionaries/tck.entity.js';
import { Employee } from '../employees/entities/employee.entity.js';
import { LegalEntitiesService } from '../legal-entities/legal-entities.service.js';
import { OutgoingLetter } from '../letters/entities/outgoing-letter.entity.js';
import { ReportsService } from '../reports/reports.service.js';
import type { IsoDate } from '../shared/interfaces/common.interface.js';
import type {
  VtoDeadlineView,
  VtoDisposalSnapshot,
  VtoDriverView,
  VtoPreview,
  VtoSettingsView,
  VtoStatementSnapshot,
  VtoVehicleView,
} from '../shared/interfaces/vto.interface.js';
import { VtoSettings } from './entities/vto-settings.entity.js';
import { VtoVehicle } from './entities/vto-vehicle.entity.js';
import { samePlate } from './utils/vto-plate.utils.js';
import { latestVtoLetter, nearestVtoPeriod, vtoDaysLeft, vtoSentIn } from './utils/vto-deadline.utils.js';
import { buildDisposalSnapshot, withDisposalNotices } from './utils/vto-disposal.utils.js';
import { vtoDriverViews } from './utils/vto-driver.utils.js';
import { vtoSettingsRow, vtoSettingsView } from './utils/vto-settings.utils.js';
import { buildVtoSnapshot, vtoOrg, vtoWarnings } from './utils/vto-snapshot.utils.js';
import { compareVehicles, vtoVehicleNew, vtoVehiclePatch, vtoVehicleView } from './utils/vto-vehicle.utils.js';
import { VTO_DRIVER_NOT_FOUND, VTO_NOT_DISPOSED, VTO_PLATE_TAKEN, VTO_VEHICLE_NOT_FOUND } from './vto.constants.js';
import type { CreateVtoVehicleDto, UpdateVtoVehicleDto, VtoSettingsDto } from './vto.dto.js';

/** The statement on a date with what it was made of (the preview warns from the same data). */
interface VtoStatementParts {
  snapshot: VtoStatementSnapshot;
  tckId: string | null;
  vehicles: VtoVehicleView[];
  cards: Employee[];
}

/**
 * «Транспорт (ВТО)»: the vehicles and machinery of a legal entity, the settings of its statement, the statement on a
 * date (frozen into a letter by LettersService.createVtoLetter) and its deadline. Access to the legal entity is checked
 * by the controller.
 */
@Injectable()
export class VtoService {
  constructor(
    @InjectRepository(VtoVehicle) private readonly vehicleRepo: Repository<VtoVehicle>,
    @InjectRepository(VtoSettings) private readonly settingsRepo: Repository<VtoSettings>,
    @InjectRepository(Employee) private readonly employeeRepo: Repository<Employee>,
    @InjectRepository(Tck) private readonly tckRepo: Repository<Tck>,
    @InjectRepository(OutgoingLetter) private readonly letterRepo: Repository<OutgoingLetter>,
    private readonly legalEntities: LegalEntitiesService,
    private readonly reports: ReportsService,
  ) {}

  /**
   * Every vehicle of the legal entity: the ones it has first, then those taken off the books — these with the notice
   * about the disposal (p. 15) and, while none is sent, its 7-day term.
   */
  async vehicles(legalEntityId: string): Promise<VtoVehicleView[]> {
    await this.legalEntities.get(legalEntityId);
    const [rows, notices] = await Promise.all([this.vehicleRows(legalEntityId), this.disposalLetters(legalEntityId)]);
    return withDisposalNotices(rows.map(vtoVehicleView), notices).sort(
      (a, b) => Number(!!a.disposedAt) - Number(!!b.disposedAt) || compareVehicles(a, b),
    );
  }

  async createVehicle(legalEntityId: string, dto: CreateVtoVehicleDto): Promise<VtoVehicleView> {
    await this.legalEntities.get(legalEntityId);
    const row = this.vehicleRepo.create(vtoVehicleNew(legalEntityId, dto));
    await this.assertDriver(legalEntityId, row.driverEmployeeId, 'CreateVtoVehicleDto');
    await this.assertPlateFree(row);
    const saved = await this.vehicleRepo.save(row);
    return this.vehicle(legalEntityId, saved.id);
  }

  async updateVehicle(legalEntityId: string, id: string, dto: UpdateVtoVehicleDto): Promise<VtoVehicleView> {
    const row = await this.vehicleRow(legalEntityId, id);
    const patch = vtoVehiclePatch(dto);
    Object.assign(row, patch);
    if (row.acquiredAt && row.disposedAt && row.disposedAt < row.acquiredAt) {
      throw fieldErrors(
        [{ field: 'disposedAt', message: 'Дата зняття з обліку раніша за дату, з якої транспорт є' }],
        'UpdateVtoVehicleDto',
      );
    }
    if (patch.driverEmployeeId) await this.assertDriver(legalEntityId, patch.driverEmployeeId, 'UpdateVtoVehicleDto');
    await this.assertPlateFree(row);
    // otherwise TypeORM takes the id from the loaded relation instead of driverEmployeeId
    delete (row as Partial<VtoVehicle>).driver;
    await this.vehicleRepo.save(row);
    return this.vehicle(legalEntityId, id);
  }

  /** Only a vehicle entered by mistake is removed — the usual way is the date it was taken off the books. */
  async removeVehicle(legalEntityId: string, id: string): Promise<void> {
    const row = await this.vehicleRow(legalEntityId, id);
    await this.vehicleRepo.delete({ id: row.id });
  }

  async settings(legalEntityId: string): Promise<VtoSettingsView> {
    const entity = await this.legalEntities.get(legalEntityId);
    const row = await this.settingsRepo.findOneBy({ legalEntityId });
    // the main TCK of the legal entity is offered only while none is chosen
    const main = row?.tckId ? null : await this.legalEntities.mainTck(legalEntityId);
    return vtoSettingsView(legalEntityId, row, {
      tckId: main?.id ?? null,
      headPosition: entity.headPosition,
      headName: entity.headName,
      phone: entity.phone,
    });
  }

  /** A merge: only the keys sent change (see vtoSettingsRow). */
  async saveSettings(legalEntityId: string, dto: VtoSettingsDto): Promise<VtoSettingsView> {
    await this.legalEntities.get(legalEntityId);
    if (dto.tckId && !(await this.tckRepo.existsBy({ id: dto.tckId }))) {
      throw fieldErrors([{ field: 'tckId', message: 'ТЦК не знайдено — оберіть зі списку' }], 'VtoSettingsDto');
    }
    const stored = await this.settingsRepo.findOneBy({ legalEntityId });
    await this.settingsRepo.save(this.settingsRepo.create({ legalEntityId, ...vtoSettingsRow(dto, stored) }));
    return this.settings(legalEntityId);
  }

  /** The statement on the date and its addressee (the TCK of the settings). */
  async statement(legalEntityId: string, date: IsoDate): Promise<VtoStatementParts> {
    const entity = await this.legalEntities.get(legalEntityId);
    const [settings, rows, cards] = await Promise.all([
      this.settings(legalEntityId),
      this.vehicleRows(legalEntityId),
      this.reports.cardsAsOf(date, legalEntityId),
    ]);
    const tck = settings.tckId ? await this.tckRepo.findOneBy({ id: settings.tckId }) : null;
    const vehicles = rows.map(vtoVehicleView);
    const snapshot = buildVtoSnapshot({
      reportDate: date,
      org: vtoOrg(entity),
      tckName: tck?.name ?? '',
      settings,
      vehicles,
      cards,
    });
    return { snapshot, tckId: tck?.id ?? null, vehicles, cards };
  }

  /** «Переглянути»: the statement on the date (not saved) and what to check before forming it. */
  async preview(legalEntityId: string, date: IsoDate): Promise<VtoPreview> {
    const { snapshot, vehicles, cards } = await this.statement(legalEntityId, date);
    const live = await this.employeeRepo.find({
      where: { legalEntityId, isDriver: true },
      select: { id: true },
      loadEagerRelations: false,
    });
    return { snapshot, warnings: vtoWarnings(snapshot, { vehicles, cards, liveDriverIds: live.map((e) => e.id) }) };
  }

  /** The statement alone (Annex 1) on the date as a .docx — the same snapshot the preview shows. */
  async statementDocx(legalEntityId: string, date: IsoDate): Promise<{ buffer: Buffer; filename: string }> {
    const { snapshot, tckId } = await this.statement(legalEntityId, date);
    const [org, responsible, tck, letterhead] = await Promise.all([
      this.legalEntities.requisites(legalEntityId),
      this.legalEntities.responsible(legalEntityId),
      tckId ? this.tckRepo.findOneBy({ id: tckId }) : null,
      this.legalEntities.letterheadSettings(legalEntityId),
    ]);
    // no cover letter, so no number; the statement is signed on its date
    const buffer = await buildVtoStatement({
      letter: { number: '', date },
      snapshot,
      org,
      tck,
      letterhead,
      responsible,
    });
    return { buffer, filename: `Відомість ВТО ${fileNamePart(snapshot.org.shortName)} ${date}.docx` };
  }

  /** The drivers working today, to assign to vehicles. */
  async drivers(legalEntityId: string, today: IsoDate = todayIso()): Promise<VtoDriverView[]> {
    await this.legalEntities.get(legalEntityId);
    const [cards, rows] = await Promise.all([
      this.reports.cardsAsOf(today, legalEntityId),
      this.vehicleRows(legalEntityId),
    ]);
    return vtoDriverViews(cards, rows.map(vtoVehicleView), today);
  }

  /** The nearest deadline and whether the statement of its half-year has been handed over. */
  async deadline(legalEntityId: string, today: IsoDate = todayIso()): Promise<VtoDeadlineView> {
    await this.legalEntities.get(legalEntityId);
    const period = nearestVtoPeriod(today);
    const letters = await this.letterRepo.find({
      where: { legalEntityId, type: 'VTO_STATEMENT' },
      select: { id: true, number: true, date: true, status: true, params: true, createdAt: true },
      loadEagerRelations: false,
    });
    return {
      ...period,
      daysLeft: vtoDaysLeft(today, period),
      sent: vtoSentIn(letters, period),
      lastLetter: latestVtoLetter(letters, period),
    };
  }

  /**
   * The notice about the vehicles taken off the books (p. 15: within 7 days of the disposal) and its addressee — the
   * TCK of the settings of the statement. Every vehicle must be one of the legal entity and taken off the books.
   */
  async disposal(
    legalEntityId: string,
    vehicleIds: string[],
  ): Promise<{ snapshot: VtoDisposalSnapshot; tckId: string | null }> {
    const entity = await this.legalEntities.get(legalEntityId);
    const ids = [...new Set(vehicleIds)];
    const rows = await this.vehicleRepo.find({ where: { legalEntityId, id: In(ids) }, relations: { driver: true } });
    if (rows.length !== ids.length) throw new NotFoundException(VTO_VEHICLE_NOT_FOUND);
    if (rows.some((r) => !r.disposedAt)) {
      throw fieldErrors([{ field: 'vehicleIds', message: VTO_NOT_DISPOSED }], 'CreateVtoDisposalLetterDto');
    }
    const settings = await this.settings(legalEntityId);
    const tck = settings.tckId ? await this.tckRepo.findOneBy({ id: settings.tckId }) : null;
    const snapshot = buildDisposalSnapshot(vtoOrg(entity), tck?.name ?? '', rows.map(vtoVehicleView));
    return { snapshot, tckId: tck?.id ?? null };
  }

  /** The «Повідомлення про відчуження» letters of the legal entity (what the vehicles table links to). */
  private disposalLetters(legalEntityId: string) {
    return this.letterRepo.find({
      where: { legalEntityId, type: 'VTO_DISPOSAL_NOTICE' },
      select: { id: true, number: true, date: true, status: true, params: true, createdAt: true },
      loadEagerRelations: false,
    });
  }

  private vehicleRows(legalEntityId: string): Promise<VtoVehicle[]> {
    return this.vehicleRepo.find({ where: { legalEntityId }, relations: { driver: true } });
  }

  /** A vehicle of the legal entity — one of another is answered as missing. */
  private async vehicleRow(legalEntityId: string, id: string): Promise<VtoVehicle> {
    const row = await this.vehicleRepo.findOne({ where: { id, legalEntityId }, relations: { driver: true } });
    if (!row) throw new NotFoundException(VTO_VEHICLE_NOT_FOUND);
    return row;
  }

  private async vehicle(legalEntityId: string, id: string): Promise<VtoVehicleView> {
    return vtoVehicleView(await this.vehicleRow(legalEntityId, id));
  }

  /** The employee working on the vehicle is one of the legal entity. */
  private async assertDriver(legalEntityId: string, employeeId: string | null, request: string): Promise<void> {
    if (!employeeId) return;
    if (await this.employeeRepo.existsBy({ id: employeeId, legalEntityId })) return;
    throw fieldErrors([{ field: 'driverEmployeeId', message: VTO_DRIVER_NOT_FOUND }], request);
  }

  /** A plate is the only one among the vehicles of the legal entity not taken off the books (in either layout). */
  private async assertPlateFree(v: Partial<VtoVehicle>): Promise<void> {
    if (!v.plateNumber || v.disposedAt) return;
    const active = await this.vehicleRepo.find({
      where: { legalEntityId: v.legalEntityId, disposedAt: IsNull() },
      select: { id: true, plateNumber: true },
    });
    if (active.some((o) => o.id !== v.id && samePlate(o.plateNumber, v.plateNumber))) {
      throw new ConflictException(VTO_PLATE_TAKEN);
    }
  }
}
