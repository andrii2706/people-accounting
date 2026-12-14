import type { Routes } from '@angular/router';
import { accountantGuard, termsGuard } from '../../shared/guards/auth.guard';
import {
  entityInfoResolver,
  invoiceResolver,
  subscriptionResolver,
  termsResolver,
} from './resolvers/account.resolvers';

/**
 * The agreement, the plans and the payments — outside the shell (they work while access is suspended). The
 * accountant works only here: «Мої оплати», the requisites of his legal entity, his profile and accessibility.
 */
export const ACCOUNT_ROUTES: Routes = [
  {
    path: '',
    canActivateChild: [termsGuard],
    loadComponent: () =>
      import('./account-layout/account-layout.component').then((m) => m.AccountLayoutComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'subscription' },
      {
        path: 'terms',
        title: 'Оферта · Військовий облік',
        resolve: { data: termsResolver },
        runGuardsAndResolvers: 'always',
        loadComponent: () => import('./terms/terms.component').then((m) => m.TermsComponent),
      },
      {
        path: 'plans',
        // the plan is chosen by the heads — the accountant only reads «Мої оплати»
        canActivate: [accountantGuard],
        title: 'Тарифи · Військовий облік',
        resolve: { data: subscriptionResolver },
        runGuardsAndResolvers: 'always',
        loadComponent: () => import('./plans/plans.component').then((m) => m.PlansComponent),
      },
      {
        path: 'subscription',
        title: 'Мої оплати · Військовий облік',
        resolve: { data: subscriptionResolver },
        runGuardsAndResolvers: 'always',
        loadComponent: () =>
          import('./subscription/subscription.component').then((m) => m.SubscriptionComponent),
      },
      {
        // one invoice to print or save as PDF, with the payment orders that paid it
        path: 'invoices/:id',
        title: 'Рахунок · Військовий облік',
        resolve: { invoice: invoiceResolver },
        loadComponent: () => import('./invoice/invoice.component').then((m) => m.InvoiceComponent),
      },
      {
        // the general requisites of the own legal entity, read-only (the accountant; no people but the head)
        path: 'entity',
        title: 'Юридична особа · Військовий облік',
        resolve: { entity: entityInfoResolver },
        loadComponent: () =>
          import('./entity-info/entity-info.component').then((m) => m.EntityInfoComponent),
      },
      {
        // the accountant's own profile: the password, the code from the app
        path: 'profile',
        title: 'Мій профіль · Військовий облік',
        loadComponent: () => import('../profile/profile.component').then((m) => m.ProfileComponent),
      },
      {
        path: 'accessibility',
        title: 'Доступність · Військовий облік',
        loadComponent: () =>
          import('../accessibility/accessibility.component').then((m) => m.AccessibilityComponent),
      },
    ],
  },
];
