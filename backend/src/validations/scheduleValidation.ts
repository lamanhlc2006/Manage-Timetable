import { z } from 'zod';

const isValidDate = (val: string | Date | undefined | null) => {
  if (val === undefined || val === null) return true;
  return !isNaN(new Date(val).getTime());
};

// Group to attach the event to; null detaches it (GRP-01)
const groupIdSchema = z
  .string()
  .regex(/^[a-f\d]{24}$/i, 'ID nhóm không hợp lệ')
  .nullable()
  .optional();

const recurrenceSchema = z.object({
  type: z.enum(['none', 'daily', 'weekly', 'monthly', 'custom']).optional(),
  interval: z.number().int().min(1).max(365).optional(),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  endDate: z.union([z.string(), z.date()]).nullable().optional().refine(isValidDate, {
    message: 'Ngày kết thúc lặp không hợp lệ',
  }),
  count: z.number().int().min(1).max(1000).optional(),
  exceptions: z.array(z.union([z.string(), z.date()])).optional(),
});

export const createScheduleSchema = z
  .object({
    title: z.string({ message: 'Tiêu đề là bắt buộc' }).trim().min(1, 'Tiêu đề không được để trống'),
    description: z.string().optional(),
    startTime: z
      .union([z.string(), z.date()], { message: 'Thời gian bắt đầu là bắt buộc' })
      .refine(isValidDate, { message: 'Thời gian bắt đầu không hợp lệ' }),
    endTime: z
      .union([z.string(), z.date()], { message: 'Thời gian kết thúc là bắt buộc' })
      .refine(isValidDate, { message: 'Thời gian kết thúc không hợp lệ' }),
    color: z.string().optional(),
    category: z.string().optional(),
    tags: z.array(z.string()).optional(),
    priority: z.enum(['low', 'medium', 'high']).optional(),
    recurrence: recurrenceSchema.optional(),
    isAllDay: z.boolean().optional(),
    reminderMinutes: z.number().int().min(0).max(60 * 24 * 30).nullable().optional(),
    group: groupIdSchema,
    // CAL-21: these used to be stripped by zod, so they could never be set on create
    status: z.enum(['pending', 'completed', 'cancelled']).optional(),
    isPublic: z.boolean().optional(),
    // CAL-22: create even when it overlaps existing events
    force: z.boolean().optional(),
    // PWA-04: idempotency key of an offline-queued create (a retry must not duplicate it)
    clientId: z.string().trim().min(8).max(64).optional(),
    forceCreate: z.boolean().optional(),
  })
  .refine(
    (data) => {
      if (data.isAllDay) return true; // Skip time check for all-day events
      const start = new Date(data.startTime);
      const end = new Date(data.endTime);
      return start < end;
    },
    {
      message: 'Thời gian bắt đầu phải trước thời gian kết thúc',
      path: ['endTime'],
    }
  );

export const updateScheduleSchema = z
  .object({
    title: z.string().trim().min(1, 'Tiêu đề không được để trống').optional(),
    description: z.string().optional(),
    startTime: z
      .union([z.string(), z.date()])
      .optional()
      .refine(isValidDate, { message: 'Thời gian bắt đầu không hợp lệ' }),
    endTime: z
      .union([z.string(), z.date()])
      .optional()
      .refine(isValidDate, { message: 'Thời gian kết thúc không hợp lệ' }),
    color: z.string().optional(),
    category: z.string().optional(),
    tags: z.array(z.string()).optional(),
    priority: z.enum(['low', 'medium', 'high']).optional(),
    status: z.enum(['pending', 'completed', 'cancelled']).optional(),
    recurrence: recurrenceSchema.optional(),
    isAllDay: z.boolean().optional(),
    recurrenceEditMode: z.enum(['all', 'current', 'future']).optional(),
    reminderMinutes: z.number().int().min(0).max(60 * 24 * 30).nullable().optional(),
    group: groupIdSchema,
    isPublic: z.boolean().optional(),
    force: z.boolean().optional(),
    forceCreate: z.boolean().optional(),
  })
  .refine(
    (data) => {
      if (data.isAllDay) return true; // Skip time check for all-day events
      if (data.startTime && data.endTime) {
        const start = new Date(data.startTime);
        const end = new Date(data.endTime);
        return start < end;
      }
      return true;
    },
    {
      message: 'Thời gian bắt đầu phải trước thời gian kết thúc',
      path: ['endTime'],
    }
  );
