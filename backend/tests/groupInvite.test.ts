/**
 * GRP-04: adding someone to a group sends an invitation; they become a member only
 * after accepting. GRP-06: a bad role is a 400, not a 500.
 */
jest.mock('../src/models/Group', () => ({
  Group: { findOne: jest.fn(), findById: jest.fn(), find: jest.fn() },
}));
jest.mock('../src/models/User', () => ({
  User: { findOne: jest.fn() },
}));
jest.mock('../src/models/Notification', () => ({
  Notification: { create: jest.fn() },
}));
jest.mock('../src/config/socket', () => ({
  emitNotificationNew: jest.fn(),
}));

import express from 'express';
import request from 'supertest';
import { Group } from '../src/models/Group';
import { User } from '../src/models/User';
import { Notification } from '../src/models/Notification';
import { addMember, respondToInvitation } from '../src/controllers/groupController';
import { validate } from '../src/middlewares/validateMiddleware';
import { inviteMemberSchema, idParams } from '../src/validations';

const OWNER = '507f1f77bcf86cd799439011';
const INVITEE = '507f1f77bcf86cd799439022';
const GROUP = '64b0000000000000000000aa';

const appAs = (userId: string) => {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => { req.user = { _id: userId, username: 'me', role: 'user' }; next(); });
  app.post('/api/groups/:id/members', validate({ params: idParams, body: inviteMemberSchema }), addMember);
  app.post('/api/groups/:id/invitations/accept', respondToInvitation(true));
  return app;
};

const populatedChain = (value: any) => {
  const chain: any = { populate: jest.fn(() => chain), then: (r: any, j: any) => Promise.resolve(value).then(r, j) };
  return chain;
};

const makeGroup = (extra: any = {}) => ({
  _id: GROUP,
  name: 'Lớp 10A',
  owner: OWNER,
  members: [] as any[],
  invitations: [] as any[],
  save: jest.fn().mockResolvedValue(undefined),
  ...extra,
});

beforeEach(() => {
  (Group.findById as jest.Mock).mockImplementation(() => populatedChain({ _id: GROUP }));
  (Notification.create as jest.Mock).mockResolvedValue({});
});

describe('invite flow (GRP-04)', () => {
  it('adds a pending invitation and notifies the user, not a member', async () => {
    const group = makeGroup();
    (Group.findOne as jest.Mock).mockResolvedValue(group);
    (User.findOne as jest.Mock).mockReturnValue({ select: jest.fn().mockResolvedValue({ _id: INVITEE, username: 'lan' }) });

    const res = await request(appAs(OWNER)).post(`/api/groups/${GROUP}/members`).send({ username: 'lan', role: 'editor' });
    expect(res.status).toBe(201);
    expect(group.members).toHaveLength(0);
    expect(group.invitations).toHaveLength(1);
    expect(group.invitations[0].role).toBe('editor');
    expect(Notification.create).toHaveBeenCalledWith(expect.objectContaining({ recipient: INVITEE }));
  });

  it('rejects an unknown role with 400 (GRP-06)', async () => {
    const res = await request(appAs(OWNER)).post(`/api/groups/${GROUP}/members`).send({ username: 'lan', role: 'admin' });
    expect(res.status).toBe(400);
  });

  it('accepting turns the invitation into membership with the invited role', async () => {
    const group = makeGroup({ invitations: [{ user: INVITEE, role: 'editor' }] });
    (Group.findOne as jest.Mock).mockResolvedValue(group);

    const res = await request(appAs(INVITEE)).post(`/api/groups/${GROUP}/invitations/accept`);
    expect(res.status).toBe(200);
    expect(group.invitations).toHaveLength(0);
    expect(group.members).toEqual([expect.objectContaining({ user: INVITEE, role: 'editor' })]);
  });

  it('someone without an invitation cannot join', async () => {
    (Group.findOne as jest.Mock).mockResolvedValue(null);
    const res = await request(appAs(INVITEE)).post(`/api/groups/${GROUP}/invitations/accept`);
    expect(res.status).toBe(404);
  });
});
