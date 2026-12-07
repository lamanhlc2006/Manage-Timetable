import api from './api';
import i18n from '../i18n';

export interface UserDetail {
  _id: string;
  username: string;
  email: string;
  role: 'admin' | 'user';
  isActive: boolean;
  lastLoginAt?: string;
  scheduleCount?: number;
  bufferMinutes?: number;
  emailNotifications?: boolean;
  notificationEmail?: string;
  pendingEmail?: string;
  emailVerificationSent?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GetUsersResponse {
  users: UserDetail[];
  total: number;
  page: number;
  pages: number;
}

const isOffline = (): boolean => {
  return localStorage.getItem('offlineMode') === 'true';
};

const getOfflineUsers = (): UserDetail[] => {
  const data = localStorage.getItem('users_data');
  if (!data) {
    const defaultUsers: UserDetail[] = [
      {
        _id: 'mock-admin-id-123',
        username: 'Demo Admin',
        email: 'admin@example.com',
        role: 'admin',
        isActive: true,
        createdAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        _id: 'mock-user-id-456',
        username: 'Demo User',
        email: 'user@example.com',
        role: 'user',
        isActive: true,
        createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        _id: 'mock-user-id-789',
        username: 'Locked User',
        email: 'locked@example.com',
        role: 'user',
        isActive: false,
        createdAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString(),
      },
    ];
    localStorage.setItem('users_data', JSON.stringify(defaultUsers));
    return defaultUsers;
  }
  return JSON.parse(data);
};

const saveOfflineUsers = (users: UserDetail[]) => {
  localStorage.setItem('users_data', JSON.stringify(users));
};

export const fetchUsers = async (params: {
  page: number;
  limit: number;
  search?: string;
}): Promise<GetUsersResponse> => {
  if (isOffline()) {
    let list = getOfflineUsers();
    if (params.search) {
      const s = params.search.toLowerCase();
      list = list.filter(
        (u) => u.username.toLowerCase().includes(s) || u.email.toLowerCase().includes(s)
      );
    }
    const total = list.length;
    const skip = (params.page - 1) * params.limit;
    const paginated = list.slice(skip, skip + params.limit);
    const pages = Math.ceil(total / params.limit);
    return {
      users: paginated,
      total,
      page: params.page,
      pages,
    };
  }

  const response = await api.get<GetUsersResponse>('/users', { params });
  return response.data;
};

export const updateUserRole = async (id: string, role: 'admin' | 'user'): Promise<UserDetail> => {
  if (isOffline()) {
    const list = getOfflineUsers();
    const idx = list.findIndex((u) => u._id === id);
    if (idx === -1) throw new Error(i18n.t('userMgmt.userNotFound'));
    
    // Safety check: Prevent current admin from changing their own role in offline mode
    const currentUser = JSON.parse(localStorage.getItem('user') || '{}');
    if (currentUser._id === id) {
      throw new Error(i18n.t('userMgmt.cannotChangeSelfRole'));
    }

    list[idx].role = role;
    list[idx].updatedAt = new Date().toISOString();
    saveOfflineUsers(list);
    return list[idx];
  }

  const response = await api.put<UserDetail>(`/users/${id}/role`, { role });
  return response.data;
};

export const toggleUserStatus = async (id: string, isActive: boolean): Promise<UserDetail> => {
  if (isOffline()) {
    const list = getOfflineUsers();
    const idx = list.findIndex((u) => u._id === id);
    if (idx === -1) throw new Error(i18n.t('userMgmt.userNotFound'));

    // Safety check: Prevent current admin from locking themselves out in offline mode
    const currentUser = JSON.parse(localStorage.getItem('user') || '{}');
    if (currentUser._id === id) {
      throw new Error(i18n.t('userMgmt.cannotLockSelf'));
    }

    list[idx].isActive = isActive;
    list[idx].updatedAt = new Date().toISOString();
    saveOfflineUsers(list);
    return list[idx];
  }

  const response = await api.put<UserDetail>(`/users/${id}/status`, { isActive });
  return response.data;
};

export interface MyProfile {
  _id: string;
  username: string;
  email: string;
  role: 'admin' | 'user';
  bufferMinutes: number;
  emailNotifications: boolean;
  notificationEmail: string;
  calendarFeedToken: string;
  timezone: string;
  hasCustomTimezone?: boolean;
  language?: 'vi' | 'en';
  pendingEmail?: string;
}

/** Current user's full profile (login response doesn't carry the settings fields). */
export const fetchMyProfile = async (): Promise<MyProfile> => {
  const response = await api.get<MyProfile>('/auth/me');
  return response.data;
};

export interface UpdateProfileInput {
  username?: string;
  email?: string;
  bufferMinutes?: number;
  emailNotifications?: boolean;
  notificationEmail?: string;
  /** IANA zone; '' resets to the app default */
  timezone?: string;
  language?: 'vi' | 'en';
}

export interface ChangePasswordInput {
  currentPassword?: string;
  newPassword?: string;
}

export const updateProfile = async (data: UpdateProfileInput): Promise<UserDetail> => {
  if (isOffline()) {
    const userString = localStorage.getItem('user');
    if (!userString) throw new Error(i18n.t('auth.notLoggedIn'));
    const user = JSON.parse(userString);
    if (data.username !== undefined) user.username = data.username;
    if (data.email !== undefined) user.email = data.email;
    localStorage.setItem('user', JSON.stringify(user));

    // Also update in offline users list if matching
    const list = getOfflineUsers();
    const idx = list.findIndex((u) => u._id === user._id);
    if (idx !== -1) {
      list[idx].username = user.username;
      list[idx].email = user.email;
      list[idx].updatedAt = new Date().toISOString();
      saveOfflineUsers(list);
    }
    return user;
  }

  const response = await api.patch<UserDetail>('/auth/profile', data);
  // Update local storage user data
  const userString = localStorage.getItem('user');
  if (userString) {
    // Keep the cached profile in step with the server (AUTH-08)
    const user = { ...JSON.parse(userString), ...response.data };
    delete user.token;
    delete user.emailVerificationSent;
    if (!response.data.pendingEmail) {
      delete user.pendingEmail;
    }
    localStorage.setItem('user', JSON.stringify(user));
    window.dispatchEvent(new CustomEvent('auth:profile-updated', { detail: user }));
  }
  return response.data;
};

export const changePassword = async (data: ChangePasswordInput): Promise<{ message: string }> => {
  if (isOffline()) {
    return { message: i18n.t('settings.offlineChangePasswordSuccess') };
  }

  const response = await api.patch<{ message: string }>('/auth/change-password', data);
  // The server ended every other session and set a new cookie pair for this device
  // (AUTH-04); let the socket reconnect with it.
  window.dispatchEvent(new Event('auth:token-refreshed'));
  return response.data;
};

export const resetPassword = async (id: string): Promise<{ message: string }> => {
  if (isOffline()) {
    return { message: i18n.t('userMgmt.offlineResetPasswordSuccess') };
  }

  const response = await api.post<{ message: string }>(`/users/${id}/reset-password`);
  return response.data;
};

export const generateFeedToken = async (): Promise<{ calendarFeedToken: string }> => {
  const response = await api.post<{ calendarFeedToken: string }>('/auth/generate-feed-token');
  return response.data;
};

export const revokeFeedToken = async (): Promise<void> => {
  await api.delete('/auth/revoke-feed-token');
};
