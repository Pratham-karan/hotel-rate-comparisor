import { z } from 'zod';

const SAFE_CITY_REGEX = /^[a-zA-Z0-9\s,.'-]+$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const WORKFLOW_ID_REGEX = /^[a-zA-Z0-9_-]{5,128}$/;

export function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidIsoCalendarDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return (
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day
  );
}

export const citySchema = z
  .string({ required_error: 'City is required' })
  .trim()
  .min(2, 'City must be at least 2 characters')
  .max(80, 'City must be at most 80 characters')
  .regex(SAFE_CITY_REGEX, 'City contains unsupported characters');

export const isoDateSchema = z
  .string({ required_error: 'Date is required' })
  .trim()
  .refine(isValidIsoCalendarDate, 'Invalid calendar date (expected YYYY-MM-DD)');

export const supplierModeSchema = z.enum([
  'normal',
  'delay',
  'timeout',
  'empty',
  'error',
  'flaky',
]);

export const supplierSimulationSchema = z
  .object({
    mode: supplierModeSchema.optional(),
    delayMs: z.number().int().min(0).max(15000).optional(),
    failCount: z.number().int().min(0).max(5).optional(),
    priceOverride: z.number().finite().positive().max(100000).optional(),
  })
  .strict();

export const searchHotelsSchema = z
  .object({
    city: citySchema,
    checkIn: isoDateSchema,
    checkOut: isoDateSchema,
    simulation: z
      .object({
        supplierA: supplierSimulationSchema.optional(),
        supplierB: supplierSimulationSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const today = getLocalTodayIso();
    if (data.checkIn < today) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['checkIn'],
        message: 'Check-in date cannot be in the past',
      });
    }
    if (data.checkOut <= data.checkIn) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['checkOut'],
        message: 'Check-out date must be after check-in date',
      });
    }
    const nights =
      (Date.parse(`${data.checkOut}T00:00:00Z`) - Date.parse(`${data.checkIn}T00:00:00Z`)) /
      86_400_000;
    if (nights > 365) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['checkOut'],
        message: 'Stay duration cannot exceed 365 nights',
      });
    }
  });

export const supplierQuerySchema = z
  .object({
    city: citySchema,
    checkIn: isoDateSchema,
    checkOut: isoDateSchema,
    mode: supplierModeSchema.optional(),
    delayMs: z.coerce.number().int().min(0).max(15000).optional(),
    failCount: z.coerce.number().int().min(0).max(5).optional(),
    priceOverride: z.coerce.number().finite().positive().max(100000).optional(),
    attemptKey: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9_:-]{1,128}$/)
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.checkOut <= data.checkIn) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['checkOut'],
        message: 'Check-out date must be after check-in date',
      });
    }
  });

export const workflowIdSchema = z
  .string()
  .trim()
  .regex(WORKFLOW_ID_REGEX, 'Invalid workflowId');
