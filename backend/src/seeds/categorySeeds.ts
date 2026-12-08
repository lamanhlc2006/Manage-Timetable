import { Category } from '../models/Category';

export const DEFAULT_CATEGORIES = [
  { name: 'Học tập', color: '#1890ff', icon: '📚', isSystem: true },
  { name: 'Công việc', color: '#52c41a', icon: '💼', isSystem: true },
  { name: 'Cá nhân', color: '#722ed1', icon: '👤', isSystem: true },
  { name: 'Khác', color: '#fa8c16', icon: '🔍', isSystem: true },
];

let inFlightSeed: Promise<void> | null = null;

/**
 * Seeds the default system categories once at startup (CAT-03).
 * Deduplicates concurrent calls in-process and uses per-category upserts backed by the
 * unique (name, createdBy) index so parallel workers cannot insert duplicates.
 */
export const seedCategories = async (): Promise<void> => {
  if (inFlightSeed) return inFlightSeed;

  inFlightSeed = (async () => {
    const existing = await Category.countDocuments({ isSystem: true });
    if (existing > 0) return;

    for (const cat of DEFAULT_CATEGORIES) {
      try {
        await Category.updateOne(
          { name: cat.name, createdBy: { $exists: false } },
          { $setOnInsert: cat },
          { upsert: true }
        );
      } catch (err: any) {
        if (err?.code !== 11000) throw err;
      }
    }
  })().finally(() => {
    inFlightSeed = null;
  });

  return inFlightSeed;
};
