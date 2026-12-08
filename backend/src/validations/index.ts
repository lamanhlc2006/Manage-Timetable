/**
 * Request schemas for every route that takes input (OPS-12, AUTH-13, GRP-06, TPL-03, CAL-27).
 * Schedule body schemas live in ./scheduleValidation.
 */
import { z } from 'zod';
import { isValidTimezone } from '../utils/timezone';

// ---------- shared pieces ----------

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'ID không hợp lệ');

export const idParams = z.object({ id: objectIdSchema });
export const idAndUserParams = z.object({ id: objectIdSchema, userId: objectIdSchema });

/** Hex (#rgb, #rrggbb, #rrggbbaa) colour. */
export const colorSchema = z
  .string()
  .trim()
  .regex(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i, 'Màu phải ở dạng hex (#RRGGBB)');

const isValidDateString = (v: string) => !isNaN(new Date(v).getTime());
const dateString = z.string().trim().refine(isValidDateString, 'Ngày giờ không hợp lệ');

/** Type `custom` must explicitly list at least one weekday instead of falling back to daily (REC-11). */
export const hasDaysForCustomRecurrence = (rec: { type?: string; daysOfWeek?: number[] }) =>
  rec.type !== 'custom' || (Array.isArray(rec.daysOfWeek) && rec.daysOfWeek.length > 0);

/** A query param that may arrive once ("a,b") or repeated (?x=a&x=b) — never an object. */
const listParam = z.union([z.string().max(500), z.array(z.string().max(100)).max(50)]);

const timezoneSchema = z.string().trim().refine(isValidTimezone, 'Múi giờ không hợp lệ');

// ---------- auth ----------

export const registerSchema = z.object({
  username: z.string().trim().min(3, 'Tên tài khoản tối thiểu 3 ký tự').max(50),
  email: z.string().trim().toLowerCase().email('Email không hợp lệ').max(254),
  password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự').max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().min(1, 'Vui lòng nhập email').max(254),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu').max(128),
});

export const updateProfileSchema = z.object({
  username: z.string().trim().min(3).max(50).optional(),
  email: z.string().trim().toLowerCase().email('Email không hợp lệ').max(254).optional(),
  bufferMinutes: z.coerce.number().int().min(0).max(60).optional(),
  emailNotifications: z.boolean().optional(),
  notificationEmail: z.union([z.literal(''), z.string().trim().toLowerCase().email('Email nhận thông báo không hợp lệ')]).optional(),
  // '' resets to the app default timezone
  timezone: z.union([z.literal(''), timezoneSchema]).optional(),
  language: z.enum(['vi', 'en']).optional(),
});

export const verifyEmailQuery = z.object({
  token: z.string().trim().min(1, 'Token xác minh không hợp lệ').max(256),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Vui lòng nhập mật khẩu hiện tại').max(128),
  newPassword: z.string().min(6, 'Mật khẩu mới phải có ít nhất 6 ký tự.').max(128),
});

export const toggleSyncSchema = z.object({ enabled: z.boolean() });

// ---------- users (admin) ----------

export const listUsersQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().max(100).optional(),
});
export const userRoleSchema = z.object({ role: z.enum(['admin', 'user']) });
export const userStatusSchema = z.object({ isActive: z.boolean() });

// ---------- category / tag ----------

export const createCategorySchema = z.object({
  name: z.string().trim().min(1, 'Tên danh mục không được để trống').max(50),
  color: colorSchema.optional(),
  icon: z.string().trim().max(16).optional(),
});
export const updateCategorySchema = createCategorySchema.partial();

export const createTagSchema = z.object({
  name: z.string().trim().min(1, 'Tên tag không được để trống').max(50),
  color: colorSchema.optional(),
});
export const updateTagSchema = createTagSchema.partial();

// ---------- templates ----------

const templateEventSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(2000).optional(),
    dayOffset: z.number().int().min(0).max(366).default(0),
    startHour: z.number().int().min(0).max(23),
    startMinute: z.number().int().min(0).max(59).default(0),
    endHour: z.number().int().min(0).max(23),
    endMinute: z.number().int().min(0).max(59).default(0),
    color: colorSchema.optional(),
    category: z.string().trim().max(50).optional(),
  })
  .refine((e) => e.endHour * 60 + e.endMinute > e.startHour * 60 + e.startMinute, {
    message: 'Giờ kết thúc phải sau giờ bắt đầu',
    path: ['endHour'],
  });

export const createTemplateSchema = z.object({
  name: z.string().trim().min(1, 'Tên template không được để trống').max(100),
  description: z.string().trim().max(500).optional(),
  icon: z.string().trim().max(16).optional(),
  category: z.string().trim().max(50).optional(),
  events: z.array(templateEventSchema).min(1, 'Template cần ít nhất 1 sự kiện').max(200),
});

export const applyTemplateSchema = z
  .object({
    // Preferred: the calendar date the user picked (YYYY-MM-DD). An ISO instant still works.
    startDate: z
      .string()
      .trim()
      .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) || isValidDateString(v), 'Ngày bắt đầu không hợp lệ'),
    timezone: timezoneSchema.optional(),
    // Create even if some events overlap existing ones
    force: z.boolean().optional(),
    // TPL-07: optionally turn each template event into a weekly recurring series until repeatUntil
    repeatWeekly: z.boolean().optional(),
    repeatUntil: z
      .string()
      .trim()
      .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) || isValidDateString(v), 'Ngày kết thúc lặp không hợp lệ')
      .optional(),
  })
  .refine((data) => !data.repeatWeekly || !!data.repeatUntil, {
    message: 'Vui lòng chọn ngày kết thúc lặp khi bật lặp hằng tuần',
    path: ['repeatUntil'],
  });

// ---------- groups ----------

export const createGroupSchema = z.object({
  name: z.string().trim().min(1, 'Tên nhóm không được để trống').max(100),
  description: z.string().trim().max(500).optional(),
  color: colorSchema.optional(),
});
export const updateGroupSchema = createGroupSchema.partial();

export const groupRoleEnum = z.enum(['viewer', 'editor'], { message: 'Role phải là viewer hoặc editor' });
export const inviteMemberSchema = z.object({
  username: z.string().trim().min(1, 'Vui lòng nhập username').max(50),
  role: groupRoleEnum.optional(),
});
export const changeMemberRoleSchema = z.object({ role: groupRoleEnum });

// ---------- share ----------

export const createShareSchema = z.object({
  expiresIn: z.coerce.number().min(0).max(24 * 365).optional(),
  password: z.string().max(128).optional(),
  label: z.string().trim().max(100).optional(),
});
export const updateShareSchema = z.object({
  isActive: z.boolean().optional(),
  label: z.string().trim().max(100).optional(),
});
export const shareTokenParams = z.object({ token: z.string().trim().min(1).max(100) });
export const shareRangeQuery = z.object({
  start: dateString.optional(),
  end: dateString.optional(),
});

// ---------- focus sessions ----------

export const createFocusSchema = z.object({
  title: z.string().trim().max(200).optional(),
  category: z.string().trim().max(50).optional(),
  sessionType: z.enum(['focus', 'shortBreak', 'longBreak']).optional(),
  durationMinutes: z.coerce.number().positive('Thời gian tập trung không hợp lệ').max(24 * 60),
  // "<seriesId>" or "<seriesId>_<timestamp>" for an occurrence of a recurring event
  scheduleId: z.string().regex(/^[a-f\d]{24}(_\d+)?$/i, 'Định dạng ID lịch trình không hợp lệ').optional().nullable(),
});
export const focusRangeQuery = z.object({
  startTime: dateString.optional(),
  endTime: dateString.optional(),
  sessionType: z.enum(['focus', 'shortBreak', 'longBreak']).optional(),
});

// ---------- notifications ----------

export const notificationListQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export const pushSubscribeSchema = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({ p256dh: z.string().min(1).max(500), auth: z.string().min(1).max(500) }),
});
export const pushUnsubscribeSchema = z.object({ endpoint: z.string().url().max(2000) });

// ---------- analytics ----------

export const analyticsQuery = z.object({
  weeks: z.coerce.number().int().min(1).max(52).optional(),
});

// ---------- schedules (query side) ----------

export const MAX_SCHEDULE_RANGE_DAYS = 366;
export const MAX_SCHEDULE_RANGE_MS = MAX_SCHEDULE_RANGE_DAYS * 24 * 60 * 60 * 1000;
export const MAX_SCHEDULE_PAGE_LIMIT = 200;

const scheduleRangeFields = {
  startTime: dateString.optional(),
  endTime: dateString.optional(),
  creator: objectIdSchema.optional(),
  page: z.coerce.number().int().min(1, 'Trang phải lớn hơn hoặc bằng 1').optional(),
  limit: z.coerce.number().int().min(1, 'limit phải >= 1').max(MAX_SCHEDULE_PAGE_LIMIT, `limit tối đa ${MAX_SCHEDULE_PAGE_LIMIT}`).optional(),
};

const withValidScheduleRange = <T extends z.ZodRawShape>(schema: z.ZodObject<T>) =>
  schema
    .refine(
      (data: { startTime?: string; endTime?: string }) => {
        if (!data.startTime || !data.endTime) return true;
        return new Date(data.startTime).getTime() < new Date(data.endTime).getTime();
      },
      { message: 'startTime phải trước endTime', path: ['endTime'] }
    )
    .refine(
      (data: { startTime?: string; endTime?: string }) => {
        if (!data.startTime || !data.endTime) return true;
        return new Date(data.endTime).getTime() - new Date(data.startTime).getTime() <= MAX_SCHEDULE_RANGE_MS;
      },
      { message: `Khoảng thời gian truy vấn tối đa ${MAX_SCHEDULE_RANGE_DAYS} ngày`, path: ['endTime'] }
    );

export const scheduleRangeQuery = withValidScheduleRange(z.object(scheduleRangeFields));

export const scheduleSearchQuery = withValidScheduleRange(
  z.object({
    ...scheduleRangeFields,
    keyword: z.string().max(200).optional(),
    categories: listParam.optional(),
    priority: listParam.optional(),
    status: listParam.optional(),
    tags: listParam.optional(),
  })
);

export const scheduleDeleteQuery = z.object({
  deleteMode: z.enum(['all', 'current', 'future']).optional(),
  instanceDate: dateString.optional(),
});

/** Schedule id or "<id>_<timestamp>" for one occurrence of a series. */
export const scheduleIdParams = z.object({
  id: z.string().regex(/^[a-f\d]{24}(_\d+)?$/i, 'Định dạng ID lịch trình không hợp lệ'),
});

const importEventSchema = z.object({
  title: z.string().max(300).optional(),
  description: z.string().max(5000).optional(),
  startTime: dateString,
  endTime: dateString,
  isAllDay: z.boolean().optional(),
  color: colorSchema.optional(),
  category: z.string().trim().max(50).optional(),
  priority: z.enum(['low', 'medium', 'high']).optional(),
  recurrence: z
    .object({
      type: z.enum(['none', 'daily', 'weekly', 'monthly', 'custom']),
      interval: z.number().int().min(1).max(365).optional(),
      daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).optional(),
      endDate: dateString.nullable().optional(),
      count: z.number().int().min(1).max(1000).optional(),
      exceptions: z.array(dateString).max(1000).optional(),
    })
    .refine(hasDaysForCustomRecurrence, {
      message: 'Lặp tùy chỉnh (custom) cần chọn ít nhất 1 ngày trong tuần',
      path: ['daysOfWeek'],
    })
    .optional(),
});

/** ICS import: at most 1000 events per request (INT-07). */
export const MAX_IMPORT_EVENTS = 1000;
export const importIcsSchema = z.object({
  events: z
    .array(importEventSchema)
    .min(1, 'Danh sách sự kiện nhập không hợp lệ hoặc trống')
    .max(MAX_IMPORT_EVENTS, `Tối đa ${MAX_IMPORT_EVENTS} sự kiện mỗi lần nhập`),
  skipConflicts: z.boolean().optional(),
});
