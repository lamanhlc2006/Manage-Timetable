/**
 * TAG-01 data migration: strip the leading '#' from Schedule.tags and Tag.name.
 * Idempotent — safe to run more than once.
 *
 *   npx ts-node src/scripts/migrateTagHash.ts          # apply
 *   npx ts-node src/scripts/migrateTagHash.ts --dry    # only report
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { Schedule } from '../models/Schedule';
import { Tag } from '../models/Tag';
import { normalizeTag, normalizeTags } from '../utils/stringUtils';

const dryRun = process.argv.includes('--dry');

const run = async () => {
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error('MONGO_URI is not set');
  await mongoose.connect(uri);

  // 1. Schedules
  let schedulesChanged = 0;
  const schedules = Schedule.find({ tags: { $regex: /^\s*#/ } }).select('tags').lean().cursor();
  for await (const s of schedules as any) {
    const tags = normalizeTags(s.tags);
    schedulesChanged++;
    if (!dryRun) await Schedule.collection.updateOne({ _id: s._id }, { $set: { tags } });
  }

  // 2. Tags: rename, or drop when the '#'-less name already exists for that user
  let tagsRenamed = 0;
  let tagsMerged = 0;
  const tags = await Tag.find({ name: { $regex: /^\s*#/ } });
  for (const tag of tags) {
    const name = normalizeTag(tag.name);
    const duplicate = name
      ? await Tag.findOne({ _id: { $ne: tag._id }, createdBy: tag.createdBy, name })
      : null;
    if (!name || duplicate) {
      tagsMerged++;
      if (!dryRun) await tag.deleteOne();
    } else {
      tagsRenamed++;
      if (!dryRun) {
        tag.name = name;
        await tag.save();
      }
    }
  }

  console.log(
    `${dryRun ? '[dry run] ' : ''}schedules updated: ${schedulesChanged}, tags renamed: ${tagsRenamed}, duplicate tags removed: ${tagsMerged}`
  );
  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error('Tag migration failed:', err);
  await mongoose.disconnect();
  process.exit(1);
});
