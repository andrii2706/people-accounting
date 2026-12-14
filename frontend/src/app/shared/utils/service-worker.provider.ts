import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  type EnvironmentProviders,
  inject,
  isDevMode,
  PLATFORM_ID,
  provideAppInitializer,
} from '@angular/core';

/**
 * The installable application (PWA / Google Play): registers public/sw.js in a production build in the browser.
 * Only this check is in the initial bundle; the registration itself is a lazy chunk.
 */
export function provideServiceWorker(): EnvironmentProviders {
  return provideAppInitializer(() => {
    const production = !isDevMode();
    const browser = isPlatformBrowser(inject(PLATFORM_ID));
    const doc = inject(DOCUMENT);
    if (!production || !browser) return;
    void import('./service-worker.utils').then((sw) =>
      sw.registerServiceWorker({ production, browser, doc }),
    );
  });
}
