/**
 * Group permissions for schedules (GRP-01, GRP-02).
 *
 * | action                         | owner | editor | viewer | outside |
 * | view group calendar            |  yes  |  yes   |  yes   |   no    |
 * | create/edit/delete group event |  yes  |  yes   |   no   |   no    |
 */
import { Group, IGroup } from '../models/Group';

export type GroupRole = 'owner' | 'editor' | 'viewer';

const idOf = (value: any): string => String(value?._id ?? value ?? '');

export const getGroupRole = (group: IGroup | null | undefined, userId: unknown): GroupRole | null => {
  if (!group) return null;
  const uid = idOf(userId);
  if (idOf(group.owner) === uid) return 'owner';
  const member = (group.members || []).find((m: any) => idOf(m.user) === uid);
  return member ? member.role : null;
};

export const canEditInGroup = (role: GroupRole | null): boolean => role === 'owner' || role === 'editor';

export const findGroupRole = async (groupId: unknown, userId: unknown) => {
  const group = groupId ? await Group.findById(idOf(groupId)) : null;
  return { group, role: getGroupRole(group, userId) };
};

/** Admin, the event's creator, or an owner/editor of the event's group. */
export const canModifySchedule = async (
  schedule: { createdBy: unknown; group?: unknown },
  user: { _id: unknown; role?: string }
): Promise<boolean> => {
  if (user.role === 'admin') return true;
  if (idOf(schedule.createdBy) === idOf(user._id)) return true;
  if (!schedule.group) return false;
  const { role } = await findGroupRole(schedule.group, user._id);
  return canEditInGroup(role);
};

/** Admin, the creator, or any member (viewer included) of the event's group. */
export const canViewSchedule = async (
  schedule: { createdBy: unknown; group?: unknown },
  user: { _id: unknown; role?: string }
): Promise<boolean> => {
  if (user.role === 'admin') return true;
  if (idOf(schedule.createdBy) === idOf(user._id)) return true;
  if (!schedule.group) return false;
  const { role } = await findGroupRole(schedule.group, user._id);
  return role !== null;
};

/** Everyone who should get realtime updates for a group event (owner + members). */
export const groupAudience = (group: IGroup | null | undefined): string[] => {
  if (!group) return [];
  return [...new Set([idOf(group.owner), ...(group.members || []).map((m: any) => idOf(m.user))])];
};
