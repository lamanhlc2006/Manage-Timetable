/**
 * CAT-01: only admins may edit shared system categories.
 * SET-01: PATCH /auth/profile only changes the fields it receives.
 */
jest.mock('../src/models/Category', () => ({
  Category: { findById: jest.fn() },
}));
jest.mock('../src/models/User', () => ({
  User: { findById: jest.fn(), findOne: jest.fn() },
}));

import express from 'express';
import request from 'supertest';
import { Category } from '../src/models/Category';
import { User } from '../src/models/User';
import { updateCategory } from '../src/controllers/categoryController';
import { updateProfile } from '../src/controllers/authController';

const USER = '507f1f77bcf86cd799439011';
const OTHER = '507f1f77bcf86cd799439022';
const CAT_ID = '64b000000000000000000001';

const buildApp = (role: 'user' | 'admin' = 'user') => {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.user = { _id: USER, role };
    next();
  });
  app.put('/api/categories/:id', updateCategory);
  app.patch('/api/auth/profile', updateProfile);
  return app;
};

const mockCategory = (overrides: Record<string, unknown>) => {
  const cat: any = { _id: CAT_ID, name: 'Học tập', color: '#1890ff', save: jest.fn().mockResolvedValue(undefined), ...overrides };
  (Category.findById as jest.Mock).mockResolvedValue(cat);
  return cat;
};

describe('updateCategory permissions (CAT-01)', () => {
  it('blocks a regular user from editing a system category', async () => {
    const cat = mockCategory({ isSystem: true });
    const res = await request(buildApp()).put(`/api/categories/${CAT_ID}`).send({ name: 'Hacked' });
    expect(res.status).toBe(403);
    expect(cat.save).not.toHaveBeenCalled();
    expect(cat.name).toBe('Học tập');
  });

  it('lets an admin edit a system category', async () => {
    const cat = mockCategory({ isSystem: true });
    const res = await request(buildApp('admin')).put(`/api/categories/${CAT_ID}`).send({ color: '#52c41a' });
    expect(res.status).toBe(200);
    expect(cat.color).toBe('#52c41a');
  });

  it('lets the creator edit their own category, but not someone else\'s', async () => {
    mockCategory({ isSystem: false, createdBy: USER });
    expect((await request(buildApp()).put(`/api/categories/${CAT_ID}`).send({ name: 'A' })).status).toBe(200);

    mockCategory({ isSystem: false, createdBy: OTHER });
    expect((await request(buildApp()).put(`/api/categories/${CAT_ID}`).send({ name: 'A' })).status).toBe(403);
  });
});

describe('updateProfile partial update (SET-01)', () => {
  const mockUser = () => {
    const user: any = {
      _id: USER,
      username: 'lan',
      email: 'lan@example.com',
      role: 'user',
      bufferMinutes: 15,
      emailNotifications: true,
      notificationEmail: 'lan@example.com',
      save: jest.fn().mockResolvedValue(undefined),
    };
    (User.findById as jest.Mock).mockResolvedValue(user);
    (User.findOne as jest.Mock).mockResolvedValue(null);
    return user;
  };

  it('saving only notification settings keeps username, email and buffer', async () => {
    const user = mockUser();
    const res = await request(buildApp()).patch('/api/auth/profile').send({ emailNotifications: false });
    expect(res.status).toBe(200);
    expect(user.emailNotifications).toBe(false);
    expect(user.username).toBe('lan');
    expect(user.email).toBe('lan@example.com');
    expect(user.bufferMinutes).toBe(15);
  });

  it('still rejects an explicitly empty username', async () => {
    mockUser();
    const res = await request(buildApp()).patch('/api/auth/profile').send({ username: '  ' });
    expect(res.status).toBe(400);
  });
});
