import { isValidObjectId, handleControllerError } from '../src/utils/errorHandler';

describe('errorHandler - isValidObjectId', () => {
  it('should return true for valid 24-character hexadecimal ObjectId', () => {
    expect(isValidObjectId('507f1f77bcf86cd799439011')).toBe(true);
    expect(isValidObjectId('60d5ecb8b5c9c824c8b45678')).toBe(true);
  });

  it('should return false for invalid string lengths or non-hex characters', () => {
    expect(isValidObjectId('invalid-id-123')).toBe(false);
    expect(isValidObjectId('123')).toBe(false);
    expect(isValidObjectId('')).toBe(false);
    expect(isValidObjectId('507f1f77bcf86cd79943901z')).toBe(false);
  });
});

describe('errorHandler - handleControllerError', () => {
  let res: any;

  beforeEach(() => {
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
  });

  it('should return 400 Bad Request for Mongoose CastError', () => {
    const castError = { name: 'CastError', kind: 'ObjectId' };
    handleControllerError(res, castError, 'Test error');

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      message: 'Định dạng ID không hợp lệ (Invalid ObjectId format)',
    });
  });

  it('should return 500 Internal Server Error for unhandled generic errors', () => {
    const genericError = new Error('Database connection failed');
    handleControllerError(res, genericError, 'Test generic error');

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      message: 'Database connection failed',
    });
  });
});

describe('errorHandler - status mapping (OPS-11)', () => {
  let res: any;
  const originalEnv = process.env.NODE_ENV;

  beforeEach(() => {
    res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  });
  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  it('maps Mongoose ValidationError to 400 with field list', () => {
    const err = { name: 'ValidationError', errors: { role: { path: 'role', message: 'bad enum' } } };
    handleControllerError(res, err);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].errors).toEqual([{ field: 'role', message: 'bad enum' }]);
  });

  it('maps duplicate key E11000 to 409', () => {
    handleControllerError(res, { code: 11000, keyValue: { name: 'x' } });
    expect(res.status).toHaveBeenCalledWith(409);
  });

  it('hides internal message of 500 errors in production', () => {
    process.env.NODE_ENV = 'production';
    handleControllerError(res, new Error('secret db detail'));
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ message: 'Lỗi máy chủ nội bộ' });
  });
});
