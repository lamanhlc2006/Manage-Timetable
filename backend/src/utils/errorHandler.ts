import { Response } from 'express';
import mongoose from 'mongoose';

/**
 * Validates whether a given string is a valid 24-character hexadecimal MongoDB ObjectId string.
 */
export const isValidObjectId = (id: string): boolean => {
  if (!id || typeof id !== 'string') return false;
  return mongoose.Types.ObjectId.isValid(id) && /^[0-9a-fA-F]{24}$/.test(id);
};

export interface MappedError {
  status: number;
  body: { message: string; errors?: { field: string; message: string }[] };
}

/**
 * Maps known error types to an HTTP status (OPS-11):
 * JWT → 401, CastError → 400, ValidationError → 400, duplicate key (E11000) → 409.
 * Unknown errors become 500 and never leak their internal message in production.
 */
export const mapError = (error: any): MappedError => {
  if (error?.name === 'TokenExpiredError' || error?.name === 'JsonWebTokenError') {
    return { status: 401, body: { message: 'Token đã hết hạn hoặc không hợp lệ (Token expired or invalid)' } };
  }

  if (error?.name === 'CastError' || error instanceof mongoose.Error.CastError || error?.kind === 'ObjectId') {
    return { status: 400, body: { message: 'Định dạng ID không hợp lệ (Invalid ObjectId format)' } };
  }

  if (error?.name === 'ValidationError' || error instanceof mongoose.Error.ValidationError) {
    const errors = Object.values(error.errors || {}).map((e: any) => ({
      field: String(e?.path ?? ''),
      message: String(e?.message ?? 'Giá trị không hợp lệ'),
    }));
    return { status: 400, body: { message: 'Dữ liệu đầu vào không hợp lệ', errors } };
  }

  if (error?.code === 11000) {
    const fields = Object.keys(error.keyValue || error.keyPattern || {});
    return {
      status: 409,
      body: { message: fields.length ? `Giá trị đã tồn tại: ${fields.join(', ')}` : 'Dữ liệu đã tồn tại' },
    };
  }

  const explicit = Number(error?.statusCode || error?.status);
  if (explicit >= 400 && explicit < 500) {
    return { status: explicit, body: { message: error.message || 'Yêu cầu không hợp lệ' } };
  }

  const status = explicit >= 500 && explicit < 600 ? explicit : 500;
  const hideDetails = process.env.NODE_ENV === 'production';
  return {
    status,
    body: { message: hideDetails || !error?.message ? 'Lỗi máy chủ nội bộ' : error.message },
  };
};

/**
 * Centralized catch block handler for Express controller methods.
 */
export const handleControllerError = (
  res: Response,
  error: any,
  logContextMessage = 'Controller error'
): void => {
  const { status, body } = mapError(error);
  if (status >= 500) console.error(`${logContextMessage}:`, error);
  res.status(status).json(body);
};
