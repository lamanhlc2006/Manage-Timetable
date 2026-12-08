import React, { useState } from 'react';
import { Modal, Radio, DatePicker, Button, Space, Typography, Form, message } from 'antd';
import { DownloadOutlined, FileExcelOutlined, FileTextOutlined, CalendarOutlined, FilePdfOutlined } from '@ant-design/icons';
import dayjs, { Dayjs } from 'dayjs';
import { useTranslation } from 'react-i18next';
import { fetchSchedules, ScheduleEvent } from '../services/scheduleService';
import { fetchRangeInChunks } from '../utils/calendarRange';
import {
  downloadExcelReport,
  downloadCsvReport,
  downloadIcsFile,
  downloadPdfReport,
} from '../services/exportService';

const { RangePicker } = DatePicker;
const { Text } = Typography;

type RangeType = 'all' | 'this_week' | 'this_month' | 'custom';

/** How far "all" reaches around today — recurring series need an end to be expanded. */
const ALL_RANGE_YEARS = 2;

interface ExportModalProps {
  visible: boolean;
  onClose: () => void;
}

/** [start, end) of the chosen export range. */
export const resolveExportRange = (
  rangeType: RangeType,
  customRange: [Dayjs, Dayjs] | null,
  now: Dayjs = dayjs()
): { start: Dayjs; end: Dayjs } | null => {
  switch (rangeType) {
    case 'this_week':
      return { start: now.startOf('week'), end: now.endOf('week').add(1, 'ms') };
    case 'this_month':
      return { start: now.startOf('month'), end: now.endOf('month').add(1, 'ms') };
    case 'custom':
      return customRange ? { start: customRange[0].startOf('day'), end: customRange[1].endOf('day').add(1, 'ms') } : null;
    default:
      return { start: now.subtract(ALL_RANGE_YEARS, 'year').startOf('day'), end: now.add(ALL_RANGE_YEARS, 'year').endOf('day') };
  }
};

/**
 * INT-08: events are fetched from the server for the chosen range instead of being
 * filtered out of whatever the calendar happened to have loaded; an event counts when
 * it overlaps the range (an event at exactly 00:00 is no longer dropped).
 */
export const ExportModal: React.FC<ExportModalProps> = ({ visible, onClose }) => {
  const { t } = useTranslation();
  const [format, setFormat] = useState<'excel' | 'csv' | 'ics' | 'pdf'>('excel');
  const [rangeType, setRangeType] = useState<RangeType>('this_month');
  const [customRange, setCustomRange] = useState<[Dayjs, Dayjs] | null>(null);
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    const range = resolveExportRange(rangeType, customRange);
    if (!range) {
      message.warning(t('exportData.pickRange'));
      return;
    }
    const startIso = range.start.toISOString();
    const endIso = range.end.toISOString();
    const timestamp = dayjs().format('YYYYMMDD-HHmm');

    setExporting(true);
    try {
      if (format === 'ics') {
        await downloadIcsFile({ start: startIso, end: endIso });
        message.success(t('exportData.successIcs'));
        onClose();
        return;
      }

      const events: ScheduleEvent[] = (await fetchRangeInChunks(range.start, range.end, fetchSchedules))
        .filter((s) => s.startTime < endIso && s.endTime > startIso)
        .sort((a, b) => a.startTime.localeCompare(b.startTime));

      if (events.length === 0) {
        message.warning(t('exportData.empty'));
        return;
      }

      if (format === 'excel') {
        await downloadExcelReport(events, `timetable-export-${timestamp}.xlsx`);
      } else if (format === 'csv') {
        await downloadCsvReport(events, `timetable-export-${timestamp}.csv`);
      } else {
        await downloadPdfReport(events, t('exportData.pdfTitle'));
      }
      message.success(t('exportData.success', { count: events.length }));
      onClose();
    } catch (err: any) {
      message.error(t('exportData.failed', { error: err?.message || '' }));
    } finally {
      setExporting(false);
    }
  };

  return (
    <Modal
      title={
        <Space>
          <DownloadOutlined style={{ color: '#1890ff' }} />
          <span>{t('exportData.title')}</span>
        </Space>
      }
      open={visible}
      onCancel={onClose}
      footer={[
        <Button key="cancel" onClick={onClose}>
          {t('common.cancel')}
        </Button>,
        <Button key="submit" type="primary" icon={<DownloadOutlined />} loading={exporting} onClick={handleExport}>
          {t('exportData.download')}
        </Button>,
      ]}
    >
      <Form layout="vertical" style={{ marginTop: '12px' }}>
        <Form.Item label={<Text strong>{t('exportData.format')}</Text>}>
          <Radio.Group value={format} onChange={(e) => setFormat(e.target.value)} buttonStyle="solid">
            <Radio.Button value="excel">
              <Space>
                <FileExcelOutlined style={{ color: '#52c41a' }} />
                <span>Excel (.xlsx)</span>
              </Space>
            </Radio.Button>
            <Radio.Button value="csv">
              <Space>
                <FileTextOutlined style={{ color: '#fa8c16' }} />
                <span>CSV (.csv)</span>
              </Space>
            </Radio.Button>
            <Radio.Button value="ics">
              <Space>
                <CalendarOutlined style={{ color: '#1890ff' }} />
                <span>iCalendar (.ics)</span>
              </Space>
            </Radio.Button>
            <Radio.Button value="pdf">
              <Space>
                <FilePdfOutlined style={{ color: '#ff4d4f' }} />
                <span>PDF (.pdf)</span>
              </Space>
            </Radio.Button>
          </Radio.Group>
        </Form.Item>

        <Form.Item label={<Text strong>{t('exportData.range')}</Text>}>
          <Radio.Group value={rangeType} onChange={(e) => setRangeType(e.target.value)}>
            <Space direction="vertical">
              <Radio value="this_month">{t('exportData.thisMonth', { month: dayjs().format('MM/YYYY') })}</Radio>
              <Radio value="this_week">{t('exportData.thisWeek')}</Radio>
              <Radio value="all">{t('exportData.all', { years: ALL_RANGE_YEARS })}</Radio>
              <Radio value="custom">{t('exportData.custom')}</Radio>
            </Space>
          </Radio.Group>
        </Form.Item>

        {rangeType === 'custom' && (
          <Form.Item label={<Text type="secondary">{t('exportData.customHint')}</Text>}>
            <RangePicker
              style={{ width: '100%' }}
              format="DD/MM/YYYY"
              onChange={(dates) => setCustomRange(dates as [Dayjs, Dayjs])}
            />
          </Form.Item>
        )}
      </Form>
    </Modal>
  );
};
