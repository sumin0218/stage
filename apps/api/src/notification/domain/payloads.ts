import { z } from 'zod';

// The values a mail needs, carried in outbox_events.payload so the worker calls no other context
// (docs/architecture/contexts.md, 공유하는 식별자). The payload is cleared once the event is processed.

export const verificationPurposes = ['ACCOUNT', 'SCHOOL', 'ATTENDEE'] as const;
export type VerificationPurpose = (typeof verificationPurposes)[number];

export const emailVerificationPayload = z.strictObject({
  to: z.email(),
  verificationCode: z.string().regex(/^\d{6}$/),
  purpose: z.enum(verificationPurposes),
  expiresAt: z.iso.datetime({ offset: true }),
});

export type EmailVerificationPayload = z.infer<typeof emailVerificationPayload>;

// UC-30: the applicant learns the decision at their account email. A rejection carries its reason.
export const clubApplicationDecidedPayload = z.discriminatedUnion('status', [
  z.strictObject({ to: z.email(), clubName: z.string().min(1), status: z.literal('APPROVED') }),
  z.strictObject({
    to: z.email(),
    clubName: z.string().min(1),
    status: z.literal('REJECTED'),
    rejectReason: z.string().min(1),
  }),
]);

export type ClubApplicationDecidedPayload = z.infer<typeof clubApplicationDecidedPayload>;
