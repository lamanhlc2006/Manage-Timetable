import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { message } from 'antd';
import i18n, { changeLanguage } from '../i18n';
import TemplateModal, { getTemplateDayCount } from '../components/TemplateModal';
import * as templateService from '../services/templateService';

vi.mock('../services/templateService', () => ({
  getTemplates: vi.fn(),
  applyTemplate: vi.fn(),
  deleteTemplate: vi.fn(),
}));

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
);

describe('T12 TemplateModal fixes (TPL-04, TPL-07)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    act(() => {
      changeLanguage('vi');
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('TPL-04: guards empty templates so dayCount is 0 instead of -Infinity and disables apply', async () => {
    expect(getTemplateDayCount([])).toBe(0);
    expect(getTemplateDayCount(undefined)).toBe(0);
    expect(getTemplateDayCount([{ title: 'A', dayOffset: 4, startHour: 8, startMinute: 0, endHour: 9, endMinute: 0 }])).toBe(5);

    (templateService.getTemplates as any).mockResolvedValue([
      {
        _id: 'tpl-empty',
        name: 'Empty Plan',
        description: 'No slots yet',
        icon: '📋',
        category: 'general',
        isSystem: true,
        events: [],
        createdAt: '',
        updatedAt: '',
      },
    ]);

    render(<TemplateModal open={true} onClose={vi.fn()} />, { wrapper });

    const cardTitle = await screen.findByText('Empty Plan');
    expect(screen.getByText('0 ngày')).toBeInTheDocument();
    expect(screen.queryByText(/-Infinity/)).not.toBeInTheDocument();

    fireEvent.click(cardTitle);
    expect(await screen.findByText('Mẫu chưa có sự kiện nào')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Áp dụng mẫu/i })).toBeDisabled();
  });

  it('TPL-07: allows toggling repeat weekly until a date and sends recurrence options on apply', async () => {
    const warnSpy = vi.spyOn(message, 'warning').mockImplementation((() => {}) as any);
    const successSpy = vi.spyOn(message, 'success').mockImplementation((() => {}) as any);
    const onClose = vi.fn();
    const onApplied = vi.fn();

    (templateService.getTemplates as any).mockResolvedValue([
      {
        _id: 'tpl-week',
        name: 'Weekly Study',
        description: 'Study schedule',
        icon: '📚',
        category: 'Học tập',
        isSystem: true,
        events: [
          { title: 'Toán', dayOffset: 0, startHour: 8, startMinute: 0, endHour: 9, endMinute: 30 },
        ],
        createdAt: '',
        updatedAt: '',
      },
    ]);
    (templateService.applyTemplate as any).mockResolvedValue({ message: 'OK', count: 1 });

    render(<TemplateModal open={true} onClose={onClose} onApplied={onApplied} />, { wrapper });

    fireEvent.click(await screen.findByText('Weekly Study'));

    const repeatCheckbox = screen.getByRole('checkbox', { name: /Lặp hằng tuần/i });
    fireEvent.click(repeatCheckbox);

    const untilInput = screen.getByPlaceholderText('Đến ngày') as HTMLInputElement;
    expect(untilInput).toBeInTheDocument();

    // Missing repeatUntil triggers warning without calling API
    fireEvent.click(screen.getByRole('button', { name: /Áp dụng mẫu/i }));
    expect(warnSpy).toHaveBeenCalledWith('Vui lòng chọn ngày kết thúc lặp');
    expect(templateService.applyTemplate).not.toHaveBeenCalled();

    // Set start date and repeatUntil via antd DatePicker inputs
    const startInput = screen.getByDisplayValue(/\d{2}\/\d{2}\/\d{4}/) as HTMLInputElement;
    fireEvent.mouseDown(startInput);
    fireEvent.change(startInput, { target: { value: '16/11/2026' } });
    fireEvent.keyDown(startInput, { key: 'Enter', code: 'Enter' });

    fireEvent.mouseDown(untilInput);
    fireEvent.change(untilInput, { target: { value: '20/12/2026' } });
    fireEvent.keyDown(untilInput, { key: 'Enter', code: 'Enter' });

    fireEvent.click(screen.getByRole('button', { name: /Áp dụng mẫu/i }));

    await waitFor(() => {
      expect(templateService.applyTemplate).toHaveBeenCalledWith('tpl-week', '2026-11-16', {
        force: false,
        repeatWeekly: true,
        repeatUntil: '2026-12-20',
      });
    });
    expect(successSpy).toHaveBeenCalledWith('Đã tạo 1 chuỗi sự kiện lặp hằng tuần từ template');
    expect(onApplied).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });
});
