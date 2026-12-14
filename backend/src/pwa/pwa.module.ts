import { Module } from '@nestjs/common';
import { AssetLinksController } from './asset-links.controller.js';

/** The installable application: Digital Asset Links of the Google Play app (the rest lives in the frontend). */
@Module({ controllers: [AssetLinksController] })
export class PwaModule {}
