import api from './api';

export interface TemplateEvent {
  title: string;
  description?: string;
  dayOffset: number;
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
  color?: string;
  category?: string;
}

export interface TemplateItem {
  _id: string;
  name: string;
  description?: string;
  icon: string;
  category: string;
  events: TemplateEvent[];
  isSystem: boolean;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export const getTemplates = async (): Promise<TemplateItem[]> => {
  const response = await api.get<TemplateItem[]>('/templates');
  return response.data;
};

export const createTemplate = async (data: {
  name: string;
  description?: string;
  icon?: string;
  category?: string;
  events: TemplateEvent[];
}): Promise<TemplateItem> => {
  const response = await api.post<TemplateItem>('/templates', data);
  return response.data;
};

export const deleteTemplate = async (id: string): Promise<void> => {
  await api.delete(`/templates/${id}`);
};

export interface TemplateConflict {
  title: string;
  startTime: string;
  endTime: string;
  conflictsWith: string[];
}

/**
 * Applies a template starting on a calendar day (YYYY-MM-DD) — not an instant, so the
 * server places events on the user's wall clock whatever its own timezone (TPL-02).
 * A 409 carries `conflicts`; call again with `force` to create anyway (TPL-03).
 */
export const applyTemplate = async (
  id: string,
  startDate: string,
  options: { force?: boolean; repeatWeekly?: boolean; repeatUntil?: string } = {}
): Promise<{ message: string; count: number }> => {
  const response = await api.post<{ message: string; count: number }>(`/templates/${id}/apply`, {
    startDate,
    ...(options.force ? { force: true } : {}),
    ...(options.repeatWeekly ? { repeatWeekly: true } : {}),
    ...(options.repeatUntil ? { repeatUntil: options.repeatUntil } : {}),
  });
  return response.data;
};
