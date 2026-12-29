import { Controller, Get, Inject, Param } from '@nestjs/common';
import { ImageStorage } from '../storage/image-storage.js';
import { showPageImages, showPageResponse } from './show-page.response.js';
import { ShowPageService } from './show-page.service.js';

// UC-22: the audience API of show. No session: /public routes take none (docs/architecture/api.md,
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
}
