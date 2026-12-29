import { Controller, Get, Inject, Param } from '@nestjs/common';
import { ImageStorage } from '../storage/image-storage.js';
import { performerPageResponse, showPageImages, showPageResponse } from './show-page.response.js';
import { ShowPageService } from './show-page.service.js';

// UC-20, UC-22: the audience API of show. No session: /public routes take none (docs/architecture/api.md,
// 인증과 권한). Slugs that are not slugs are NOT_FOUND in the service, as the spec answers only 404 here.
@Controller('public')
export class ShowPublicController {
  constructor(
    @Inject(ShowPageService) private readonly pages: ShowPageService,
    @Inject(ImageStorage) private readonly storage: ImageStorage,
  ) {}

  @Get('clubs/:clubSlug/shows/:showSlug')
  async getShowPage(@Param('clubSlug') clubSlug: string, @Param('showSlug') showSlug: string) {
    const page = await this.pages.published(clubSlug, showSlug);
    return showPageResponse(page, await showPageImages(this.storage, page));
  }

  @Get('clubs/:clubSlug/shows/:showSlug/performers/:artistSlug')
  async getPerformerPage(
    @Param('clubSlug') clubSlug: string,
    @Param('showSlug') showSlug: string,
    @Param('artistSlug') artistSlug: string,
  ) {
    const found = await this.pages.performer(clubSlug, showSlug, artistSlug);
    return performerPageResponse(found, await showPageImages(this.storage, found.page));
  }
}
