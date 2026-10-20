/**
 * Whether the current user may edit/move/delete an event.
 * Mirrors the backend rule: admin or the event's creator.
 */
export const getCurrentUserId = (): string | null => {
  try {
    const u = JSON.parse(localStorage.getItem('user') || '{}');
    return u?._id ? String(u._id) : null;
  } catch {
    return null;
  }
};

export const canModifyEvent = (createdBy: unknown, isAdmin = false): boolean => {
  if (isAdmin) return true;
  const currentUserId = getCurrentUserId();
  const creatorId = (createdBy as any)?._id ?? createdBy;
  return !!currentUserId && !!creatorId && String(creatorId) === currentUserId;
};
