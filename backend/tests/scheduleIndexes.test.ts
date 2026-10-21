import { Schedule } from '../src/models/Schedule';

// CAL-26: indexes the hot queries rely on must stay declared
describe('Schedule indexes (CAL-26)', () => {
  const keys = Schedule.schema.indexes().map(([fields]) => JSON.stringify(fields));

  it.each([
    { createdBy: 1, startTime: 1 },
    { parentEvent: 1 },
    { createdBy: 1, googleEventId: 1 },
    { status: 1, startTime: 1 },
  ])('declares %o', (fields) => {
    expect(keys).toContain(JSON.stringify(fields));
  });
});
