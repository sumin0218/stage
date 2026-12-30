import { Module } from '@nestjs/common';
import { BookingModule } from './booking/booking.module.js';

// 예매·티켓: booking and, with UC-09 onwards, ticket. They share ticketing/domain and the repositories
// beside it, never each other (apps/api/eslint/context-boundaries.mjs). Nothing calls ticketing yet,
// so there is no facade to export.
@Module({
  imports: [BookingModule],
})
export class TicketingModule {}
