import type { contactSubmissions } from '#lib/server/db/schema.ts';
import type { InferSelectModel } from 'drizzle-orm';
import type { ContactSubmissionInput } from '#lib/server/validators/contact.ts';

export type ContactSubmission = InferSelectModel<typeof contactSubmissions>;

export type CreateContactSubmissionInput = ContactSubmissionInput & {
  ipAddress?: string | null;
  userAgent?: string | null;
};

export type ContactEmailData = {
  name: string;
  email: string;
  company: string | null;
  inquiryType: string;
  message: string;
  occasion?: string | null;
  preferredDates?: string | null;
  guestCount?: number | null;
  budget?: string | null;
  submittedAt: Date;
  ipAddress?: string | null;
};
