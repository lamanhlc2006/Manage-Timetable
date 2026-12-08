/**
 * Data migration for batch 2 (T08, T09). Idempotent — safe to run more than once.
 *
 *   npm run migrate:batch2            # apply
 *   npm run migrate:batch2 -- --dry   # only report
 *
 * 1. Categories: remove duplicate (name, createdBy) rows, keeping the oldest, then build the
 *    unique index. Without this the unique index cannot be created on an existing database.
 * 2. Recurrence `custom` without daysOfWeek used to behave as "every day"; it is now rejected
 *    and expands to nothing. Convert those series to daily / interval 1 so they keep showing.
 * 3. Exceptions are now matched by exact instant instead of local date. Older data may hold an
 *    exception whose time-of-day differs from the series (e.g. the series was moved later).
 *    Re-anchor each exception to the series start time on the same local date.
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { Category } from '../models/Category';
import { Schedule } from '../models/Schedule';
import { User } from '../models/User';
import { getDefaultTimezone, getZonedParts, zonedTimeToUtc } from '../utils/timezone';

export interface Batch2Report {
  duplicateCategoriesRemoved: number;
  customSeriesConverted: number;
  schedulesWithExceptionsRealigned: number;
}

/** Moves `exception` to the wall-clock time of `seriesStart` on the exception's own local date. */
export const realignException = (exception: Date, seriesStart: Date, timeZone: string): Date => {
  const day = getZonedParts(exception, timeZone);
  const time = getZonedParts(seriesStart, timeZone);
  return zonedTimeToUtc(
    {
      year: day.year,
      month: day.month,
      day: day.day,
      hour: time.hour,
      minute: time.minute,
      second: time.second,
      millisecond: time.millisecond,
    },
    timeZone
  );
};

export const migrateBatch2 = async (dryRun = false): Promise<Batch2Report> => {
  const report: Batch2Report = {
    duplicateCategoriesRemoved: 0,
    customSeriesConverted: 0,
    schedulesWithExceptionsRealigned: 0,
  };

  // 1. Duplicate categories
  const groups = await Category.collection
    .aggregate<{ ids: mongoose.Types.ObjectId[] }>([
      { $sort: { createdAt: 1, _id: 1 } },
      { $group: { _id: { name: '$name', createdBy: '$createdBy' }, ids: { $push: '$_id' }, n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
    ])
    .toArray();
  const extraIds = groups.flatMap((g) => g.ids.slice(1));
  report.duplicateCategoriesRemoved = extraIds.length;
  if (!dryRun) {
    if (extraIds.length > 0) await Category.collection.deleteMany({ _id: { $in: extraIds } });
    await Category.syncIndexes();
  }

  // 2. custom recurrence without weekdays
  const customFilter = {
    'recurrence.type': 'custom',
    $or: [{ 'recurrence.daysOfWeek': { $exists: false } }, { 'recurrence.daysOfWeek': { $size: 0 } }],
  };
  report.customSeriesConverted = await Schedule.collection.countDocuments(customFilter);
  if (!dryRun && report.customSeriesConverted > 0) {
    await Schedule.collection.updateMany(customFilter, {
      $set: { 'recurrence.type': 'daily', 'recurrence.interval': 1 },
    });
  }

  // 3. Exceptions anchored to the series time-of-day
  const timezoneByUser = new Map<string, string>();
  const users = await User.collection.find({}, { projection: { timezone: 1 } }).toArray();
  for (const u of users) {
    if (typeof u.timezone === 'string' && u.timezone) timezoneByUser.set(String(u._id), u.timezone);
  }

  const cursor = Schedule.collection.find(
    { 'recurrence.type': { $nin: [null, 'none'] }, 'recurrence.exceptions.0': { $exists: true } },
    { projection: { startTime: 1, createdBy: 1, 'recurrence.exceptions': 1 } }
  );
  for await (const s of cursor) {
    const seriesStart = new Date(s.startTime);
    if (isNaN(seriesStart.getTime())) continue;
    const timeZone = timezoneByUser.get(String(s.createdBy)) || getDefaultTimezone();

    let changed = false;
    const seen = new Set<number>();
    const realigned: Date[] = [];
    for (const raw of s.recurrence.exceptions as unknown[]) {
      const original = new Date(raw as string);
      if (isNaN(original.getTime())) continue;
      const fixed = realignException(original, seriesStart, timeZone);
      if (fixed.getTime() !== original.getTime()) changed = true;
      if (seen.has(fixed.getTime())) {
        changed = true;
        continue;
      }
      seen.add(fixed.getTime());
      realigned.push(fixed);
    }

    if (changed) {
      report.schedulesWithExceptionsRealigned++;
      if (!dryRun) {
        await Schedule.collection.updateOne({ _id: s._id }, { $set: { 'recurrence.exceptions': realigned } });
      }
    }
  }

  return report;
};

if (require.main === module) {
  const dryRun = process.argv.includes('--dry');
  (async () => {
    const uri = process.env.MONGO_URI;
    if (!uri) throw new Error('MONGO_URI is not set');
    await mongoose.connect(uri);
    const report = await migrateBatch2(dryRun);
    console.log(`${dryRun ? '[dry run] ' : ''}migrate:batch2`, report);
    await mongoose.disconnect();
  })().catch(async (err) => {
    console.error(err);
    await mongoose.disconnect();
    process.exit(1);
  });
}
