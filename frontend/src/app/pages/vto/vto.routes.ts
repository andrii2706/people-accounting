import type { Routes } from '@angular/router';
import { vtoEntityResolver } from './resolvers/vto.resolvers';

/** Feature module «Транспорт (ВТО)»: the vehicles, the requisites of the statement, the containers and repairs. */
export const VTO_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'vehicles' },
  {
    path: 'vehicles',
    title: 'Транспорт і техніка · Військовий облік',
    resolve: { entity: vtoEntityResolver },
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
    loadComponent: () => import('./vehicles/vehicles.component').then((m) => m.VehiclesComponent),
  },
  {
    path: 'requisites',
    title: 'Реквізити відомості ВТО · Військовий облік',
    resolve: { entity: vtoEntityResolver },
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
    loadComponent: () =>
      import('./requisites/requisites.component').then((m) => m.RequisitesComponent),
  },
  {
    path: 'equipment',
    title: 'Тара та ремонт · Військовий облік',
    resolve: { entity: vtoEntityResolver },
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
    loadComponent: () =>
      import('./equipment/equipment.component').then((m) => m.EquipmentComponent),
  },
];
