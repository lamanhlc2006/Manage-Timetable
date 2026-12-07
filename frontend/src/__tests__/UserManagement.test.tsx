import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n, { changeLanguage } from '../i18n';
import UserManagement from '../pages/UserManagement';
import * as userService from '../services/userService';

vi.mock('../services/userService', () => ({
  fetchUsers: vi.fn(),
  updateUserRole: vi.fn(),
  toggleUserStatus: vi.fn(),
  resetPassword: vi.fn(),
}));

describe('UserManagement (USR-01)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('user', JSON.stringify({ _id: 'admin-1', role: 'admin' }));
    act(() => {
      changeLanguage('en');
    });
  });

  it('renders translated EN column headers/controls and enables horizontal table scroll', async () => {
    vi.mocked(userService.fetchUsers).mockResolvedValue({
      total: 1,
      page: 1,
      pages: 1,
      users: [
        {
          _id: 'u-2',
          username: 'bob',
          email: 'bob@example.com',
          role: 'user',
          isActive: true,
          scheduleCount: 3,
          createdAt: '2026-10-01T00:00:00.000Z',
          updatedAt: '2026-10-01T00:00:00.000Z',
        },
      ],
    });

    const { container } = render(
      <I18nextProvider i18n={i18n}>
        <UserManagement />
      </I18nextProvider>
    );

    expect(await screen.findByText('bob')).toBeInTheDocument();
    expect(screen.getByText('User Management (Admin)')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search by username or email...')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Total 1 users')).toBeInTheDocument();

    const tableContent = container.querySelector('.ant-table-content') as HTMLElement | null;
    expect(tableContent).not.toBeNull();
    expect(tableContent?.style.overflowX).toBe('auto');
  });
});
