import { type INestApplication, RequestMethod } from '@nestjs/common';

type PrefixExclusions = NonNullable<Parameters<INestApplication['setGlobalPrefix']>[1]>['exclude'];

/** Digital Asset Links: Android checks this exact path at the root of the domain (not under /api). */
export const ASSET_LINKS_PATH = '.well-known/assetlinks.json';

/** The routes served outside the global «api» prefix (main.ts → setGlobalPrefix exclude). */
export const ROOT_ROUTES: PrefixExclusions = [{ path: ASSET_LINKS_PATH, method: RequestMethod.GET }];

/** The relation that lets the Android app (TWA) open the site full-screen, without the address bar. */
export const HANDLE_ALL_URLS = 'delegate_permission/common.handle_all_urls';
