import { fail, type Actions } from '@sveltejs/kit';
import { logger } from '#lib/server/logger.ts';
import { contactSubmissionSchema } from '#lib/server/validators/contact.ts';
import { createContactSubmission } from '#lib/server/services/contact.ts';
import { checkRateLimit } from '#lib/server/rate-limit.ts';
import { validateCsrfTokenFromForm } from '#lib/server/csrf.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  return {
    csrfToken: locals.csrfToken
  };
};

export const actions: Actions = {
  default: async ({ request, getClientAddress, locals }) => {
    const ip = getClientAddress();

    // Rate limit: the Inquiry policy allows 5 submissions per hour per
    // client IP. A successful Inquiry resets no counter (only login does).
    const decision = await checkRateLimit('inquiry', ip);
    if (decision.status === 'unavailable') {
      logger.error('Rate limiter unavailable, rejecting contact submission');
      return fail(503, {
        error: 'Service temporarily unavailable. Please try again shortly.',
      });
    }
    if (decision.status === 'denied') {
      return fail(429, {
        error: `Too many submissions. Please try again in ${Math.ceil(decision.retryAfterSeconds / 60)} minutes.`,
        rateLimited: true,
      });
    }

    const formData = await request.formData();

    // CSRF validation
    if (!validateCsrfTokenFromForm(formData, locals.csrfToken)) {
      return fail(403, {
        error: 'Invalid CSRF token',
      });
    }
    const data = {
      name: formData.get('name'),
      email: formData.get('email'),
      company: formData.get('company'),
      inquiryType: formData.get('inquiryType'),
      message: formData.get('message'),
      honeypot: formData.get('website'),
      occasion: formData.get('occasion') ?? undefined,
      preferredDates: formData.get('preferredDates') ?? undefined,
      guestCount: formData.get('guestCount') ?? null,
      budget: formData.get('budget') ?? undefined,
    };

    const validated = contactSubmissionSchema.safeParse(data);

    if (!validated.success) {
      const errors = validated.error.flatten();
      return fail(400, {
        error: 'Please check your input and try again.',
        fieldErrors: errors.fieldErrors,
        formData: data,
      });
    }

    const userAgent = request.headers.get('user-agent');

    try {
      await createContactSubmission({
        ...validated.data,
        ipAddress: ip,
        userAgent,
      });

      // No reset on success: a successful Inquiry must not hand back
      // attempts from any other policy's budget (only login resets).

      return {
        success: true,
        message: 'Thank you for your message. We will get back to you soon!',
      };
    } catch (error) {
      logger.error({ err: error }, 'Contact form submission error');

      if (error instanceof Error && ['Invalid submission', 'Vérifiez les champs du formulaire et réessayez.'].includes(error.message)) {
        return fail(400, {
          error: 'There was a problem with your submission. Please try again.',
        });
      }

      return fail(500, {
        error: 'An error occurred while processing your submission. Please try again later.',
      });
    }
  },
};
