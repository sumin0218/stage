import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { BookingReadiness } from './domain/publish.js';

// What publishing reads from ticketing: the capacity and booking opening of a show with free tickets
// (R58, docs/adr/0015-publish-readiness-port.md). show sits below ticketing and never imports it, so
// ticketing implements this and hands it over through ShowFacade.provideBookingReadiness when the app
// starts. It reads inside the caller's transaction and locks nothing.
export interface BookingReadinessReader {
  // Undefined until the show's inventory is first saved.
  bookingReadiness(showId: string): Promise<BookingReadiness | undefined>;
}

// Holds the reader ticketing provided. Publishing and readiness call read(); an app started without
// ticketing fails at bootstrap instead of at the first publish.
@Injectable()
export class BookingReadinessPort implements OnApplicationBootstrap {
  private reader: BookingReadinessReader | undefined;

  provide(reader: BookingReadinessReader): void {
    if (this.reader && this.reader !== reader) throw new Error('booking readiness is provided twice');
    this.reader = reader;
  }

  read(showId: string): Promise<BookingReadiness | undefined> {
    if (!this.reader) throw new Error('booking readiness is not provided');
    return this.reader.bookingReadiness(showId);
  }

  onApplicationBootstrap(): void {
    if (!this.reader) throw new Error('booking readiness is not provided: TicketingModule provides it');
  }
}
