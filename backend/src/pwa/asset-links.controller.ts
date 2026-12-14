import { Controller, Get, Header, NotFoundException } from '@nestjs/common';
import { Public } from '../common/decorators/auth.decorators.js';
import { loadEnv } from '../config/env.js';
import type { AppEnv } from '../shared/interfaces/config.interface.js';
import { ASSET_LINKS_PATH, HANDLE_ALL_URLS } from './pwa.constants.js';

export interface AssetLinkStatement {
  relation: string[];
  target: { namespace: 'android_app'; package_name: string; sha256_cert_fingerprints: string[] };
}

/** The statement list for the Android app, or null while the app is not configured. */
export function assetLinksOf(
  env: Pick<AppEnv, 'androidPackageName' | 'androidCertSha256'>,
): AssetLinkStatement[] | null {
  if (!env.androidPackageName || !env.androidCertSha256.length) return null;
  return [
    {
      relation: [HANDLE_ALL_URLS],
      target: {
        namespace: 'android_app',
        package_name: env.androidPackageName,
        sha256_cert_fingerprints: env.androidCertSha256,
      },
    },
  ];
}

/**
 * /.well-known/assetlinks.json at the root of the domain (excluded from the «api» prefix, see main.ts): proves
 * to Android that the Google Play app (TWA) and this site have one owner. Public: it holds only the package name
 * and certificate fingerprints. Without ANDROID_PACKAGE_NAME / ANDROID_CERT_SHA256 — 404.
 */
@Controller()
export class AssetLinksController {
  @Public()
  @Get(ASSET_LINKS_PATH)
  @Header('Cache-Control', 'public, max-age=3600')
  assetLinks(): AssetLinkStatement[] {
    const links = assetLinksOf(loadEnv());
    if (!links) throw new NotFoundException();
    return links;
  }
}
