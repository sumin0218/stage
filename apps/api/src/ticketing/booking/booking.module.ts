import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module.js';
import { ShowModule } from '../../show/show.module.js';
import { InventoryRepository } from '../inventory.repository.js';
import { InventoryBookingReadiness } from './booking-readiness.reader.js';
import { InventoryService } from './inventory.service.js';
import { InventoryStudioController } from './studio.controller.js';

// Capacity, allocations, quotas and reclaims (docs/architecture/contexts.md). For now UC-08 only, and
// the booking readiness publishing reads (docs/adr/0015-publish-readiness-port.md).
@Module({
  imports: [AuthModule, ShowModule],
  controllers: [InventoryStudioController],
  providers: [InventoryRepository, InventoryService, InventoryBookingReadiness],
})
export class BookingModule {}
