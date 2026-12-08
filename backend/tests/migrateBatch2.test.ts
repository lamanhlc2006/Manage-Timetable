import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Category } from '../src/models/Category';
import { Schedule } from '../src/models/Schedule';
import { User } from '../src/models/User';
import { migrateBatch2, realignException } from '../src/scripts/migrateBatch2';

jest.setTimeout(120000);

let memoryServer: MongoMemoryServer | null = null;

beforeAll(async () => {
  let uri = process.env.MONGO_TEST_URI;
  if (!uri) {
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri('migrate-batch2-test');
  }
  await mongoose.connect(uri);
});

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
});

beforeEach(async () => {
  await Category.collection.deleteMany({});
  await Schedule.collection.deleteMany({});
  await User.collection.deleteMany({});
  await Category.collection.dropIndexes().catch(() => undefined);
});

describe('realignException', () => {
  it('keeps the exception date and takes the series time-of-day in the given timezone', () => {
    const seriesStart = new Date('2026-01-05T02:00:00Z'); // 09:00 Asia/Ho_Chi_Minh
    const exception = new Date('2026-01-12T01:00:00Z'); // 08:00 same local day
    expect(realignException(exception, seriesStart, 'Asia/Ho_Chi_Minh').toISOString()).toBe(
      '2026-01-12T02:00:00.000Z'
    );
  });
});

describe('migrateBatch2', () => {
  it('removes duplicate categories, keeps the oldest and builds the unique index', async () => {
    const owner = new mongoose.Types.ObjectId();
    await Category.collection.insertMany([
      { name: 'Học tập', isSystem: true, createdAt: new Date('2026-01-01') },
      { name: 'Học tập', isSystem: true, createdAt: new Date('2026-01-02') },
      { name: 'Riêng', createdBy: owner, createdAt: new Date('2026-01-01') },
      { name: 'Riêng', createdBy: owner, createdAt: new Date('2026-01-03') },
      { name: 'Riêng', createdBy: new mongoose.Types.ObjectId(), createdAt: new Date('2026-01-01') },
    ]);

    const dry = await migrateBatch2(true);
    expect(dry.duplicateCategoriesRemoved).toBe(2);
    expect(await Category.collection.countDocuments()).toBe(5);

    const report = await migrateBatch2();
    expect(report.duplicateCategoriesRemoved).toBe(2);
    const remaining = await Category.collection.find({}).sort({ name: 1 }).toArray();
    expect(remaining).toHaveLength(3);
    expect(remaining.find((c) => c.name === 'Học tập')?.createdAt).toEqual(new Date('2026-01-01'));

    const indexes = await Category.collection.indexes();
    expect(indexes.some((i) => i.unique && i.key.name === 1 && i.key.createdBy === 1)).toBe(true);
    await expect(Category.collection.insertOne({ name: 'Riêng', createdBy: owner })).rejects.toThrow(/duplicate key/);

    expect((await migrateBatch2()).duplicateCategoriesRemoved).toBe(0);
  });

  it('converts custom recurrence without weekdays to daily and leaves valid custom series alone', async () => {
    const createdBy = new mongoose.Types.ObjectId();
    const base = { startTime: new Date('2026-01-05T02:00:00Z'), endTime: new Date('2026-01-05T03:00:00Z'), createdBy };
    const res = await Schedule.collection.insertMany([
      { ...base, title: 'no days', recurrence: { type: 'custom', interval: 3 } },
      { ...base, title: 'empty days', recurrence: { type: 'custom', interval: 1, daysOfWeek: [] } },
      { ...base, title: 'valid', recurrence: { type: 'custom', interval: 1, daysOfWeek: [1, 3] } },
    ]);

    const report = await migrateBatch2();
    expect(report.customSeriesConverted).toBe(2);
    const [a, b, c] = await Promise.all(
      Object.values(res.insertedIds).map((id) => Schedule.collection.findOne({ _id: id }))
    );
    expect(a?.recurrence).toMatchObject({ type: 'daily', interval: 1 });
    expect(b?.recurrence).toMatchObject({ type: 'daily', interval: 1 });
    expect(c?.recurrence).toMatchObject({ type: 'custom', daysOfWeek: [1, 3] });
  });

  it('re-anchors exceptions to the series time using the owner timezone and drops duplicates', async () => {
    const user = await User.collection.insertOne({ username: 'tz', email: 'tz@example.test', timezone: 'Asia/Tokyo' });
    const seriesStart = new Date('2026-01-05T01:00:00Z'); // 10:00 Asia/Tokyo
    const exact = new Date('2026-01-06T01:00:00Z');
    const { insertedId } = await Schedule.collection.insertOne({
      title: 'daily',
      startTime: seriesStart,
      endTime: new Date('2026-01-05T02:00:00Z'),
      createdBy: user.insertedId,
      recurrence: {
        type: 'daily',
        interval: 1,
        exceptions: [exact, new Date('2026-01-07T05:30:00Z'), new Date('2026-01-07T03:00:00Z')],
      },
    });
    const untouched = await Schedule.collection.insertOne({
      title: 'already exact',
      startTime: seriesStart,
      endTime: new Date('2026-01-05T02:00:00Z'),
      createdBy: user.insertedId,
      recurrence: { type: 'daily', interval: 1, exceptions: [exact] },
    });

    const report = await migrateBatch2();
    expect(report.schedulesWithExceptionsRealigned).toBe(1);

    const updated = await Schedule.collection.findOne({ _id: insertedId });
    expect(updated?.recurrence.exceptions.map((d: Date) => d.toISOString())).toEqual([
      '2026-01-06T01:00:00.000Z',
      '2026-01-07T01:00:00.000Z',
    ]);
    const same = await Schedule.collection.findOne({ _id: untouched.insertedId });
    expect(same?.recurrence.exceptions).toEqual([exact]);

    expect((await migrateBatch2()).schedulesWithExceptionsRealigned).toBe(0);
  });
});
