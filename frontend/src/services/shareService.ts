import axios from 'axios';
import api from './api';

/**
 * Public shared-calendar endpoints use their own instance with no auth
 * interceptors: a 401/403 here is about the link, never the viewer's session,
 * so it must not trigger token refresh or a redirect to /login (SHR-01).
 */
const publicApi = axios.create({
  baseURL: '/api',
  withCredentials: false,
});

/** Error codes returned by GET /share/:token and POST /share/:token/access */
export type ShareErrorCode =
  | 'PASSWORD_REQUIRED'
  | 'PASSWORD_INVALID'
  | 'SHARE_NOT_FOUND'
  | 'SHARE_EXPIRED'
  | 'TOO_MANY_ATTEMPTS';

export interface ShareLinkItem {
  _id: string;
  token: string;
  permission: string;
  expiresAt?: string;
  hasPassword?: boolean;
  label?: string;
  isActive: boolean;
  accessCount: number;
  createdAt: string;
}

export interface CreateShareLinkInput {
  expiresIn?: number; // hours
  password?: string;
  label?: string;
}

export interface SharedEvent {
  _id: string;
  title: string;
  description: string;
  startTime: string;
  endTime: string;
  color: string;
  category: string;
  tags: string[];
  priority: string;
  status: string;
  isAllDay: boolean;
}

export interface SharedCalendarData {
  events: SharedEvent[];
  permission: string;
  label?: string;
}

export const createShareLink = async (data: CreateShareLinkInput): Promise<ShareLinkItem> => {
  const response = await api.post<ShareLinkItem>('/share/create', data);
  return response.data;
};

export const getMyShareLinks = async (): Promise<ShareLinkItem[]> => {
  const response = await api.get<ShareLinkItem[]>('/share/my-links/list');
  return response.data;
};

export const deleteShareLink = async (id: string): Promise<void> => {
  await api.delete(`/share/${id}`);
};

/** Visible range of the viewer's calendar; the server defaults to last..next month */
export interface ShareRange {
  start: string;
  end: string;
}

export const getSharedCalendar = async (token: string, range?: ShareRange): Promise<SharedCalendarData> => {
  const response = await publicApi.get<SharedCalendarData>(`/share/${encodeURIComponent(token)}`, { params: range });
  return response.data;
};

/** Unlocks a password-protected link. Password goes in the body, never the URL. */
export const accessSharedCalendar = async (token: string, password: string, range?: ShareRange): Promise<SharedCalendarData> => {
  const response = await publicApi.post<SharedCalendarData>(
    `/share/${encodeURIComponent(token)}/access`,
    { password },
    { params: range }
  );
  return response.data;
};

/** Turn a link on/off or rename it without deleting it (SHR-03) */
export const updateShareLink = async (id: string, data: { isActive?: boolean; label?: string }): Promise<ShareLinkItem> => {
  const response = await api.patch<ShareLinkItem>(`/share/${id}`, data);
  return response.data;
};
