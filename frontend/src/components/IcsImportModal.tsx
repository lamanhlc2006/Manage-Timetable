import React, { useState } from 'react';
import { Modal, Upload, Table, Button, message, Space, Typography, Tag, Alert, Checkbox } from 'antd';
import { InboxOutlined, FileTextOutlined, CheckCircleOutlined, SyncOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { importIcsSchedules } from '../services/scheduleService';
import { parseIcsText, ParsedIcsEvent, MAX_IMPORT_EVENTS } from '../utils/icsImport';

const { Dragger } = Upload;
const { Text } = Typography;

interface IcsImportModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

/**
 * INT-07: preview of what the file contains (recurring rules and all-day kept), at most
 * MAX_IMPORT_EVENTS at once, optional skipping of events that overlap the calendar.
 * Events already in the calendar (same title and start) are never imported twice.
 */
export const IcsImportModal: React.FC<IcsImportModalProps> = ({ visible, onClose, onSuccess }) => {
  const { t } = useTranslation();
  const [parsedEvents, setParsedEvents] = useState<ParsedIcsEvent[]>([]);
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [loading, setLoading] = useState(false);
  const [fileName, setFileName] = useState<string>('');
  const [truncated, setTruncated] = useState(0);
  const [skipConflicts, setSkipConflicts] = useState(true);

  const reset = () => {
    setParsedEvents([]);
    setSelectedRowKeys([]);
    setFileName('');
    setTruncated(0);
  };

  const handleFileUpload = (file: File) => {
    setFileName(file.name);
    const reader = new FileReader();

    reader.onload = (e) => {
      const content = e.target?.result as string;
      if (!content) {
        message.error(t('icsImport.emptyFile'));
        return;
      }

      const all = parseIcsText(content);
      if (all.length === 0) {
        message.warning(t('icsImport.noEvents'));
        return;
      }
      const events = all.slice(0, MAX_IMPORT_EVENTS);
      setTruncated(all.length - events.length);
      setParsedEvents(events);
      setSelectedRowKeys(events.map((ev) => ev.key));
      message.success(t('icsImport.parsed', { count: events.length, file: file.name }));
    };

    reader.onerror = () => {
      message.error(t('icsImport.readError'));
    };

    reader.readAsText(file);
    return false; // Prevent auto upload action
  };

  const handleImportSubmit = async () => {
    const selectedEvents = parsedEvents.filter((item) => selectedRowKeys.includes(item.key));
    if (selectedEvents.length === 0) {
      message.warning(t('icsImport.selectOne'));
      return;
    }

    setLoading(true);
    try {
      const payload = selectedEvents.map(({ key: _key, recurrenceLabel: _label, ...item }) => item);
      const res = await importIcsSchedules(payload, { skipConflicts });

      const notes: string[] = [];
      if (res.skippedDuplicates) notes.push(t('icsImport.skippedDuplicates', { count: res.skippedDuplicates }));
      if (res.skippedConflicts) notes.push(t('icsImport.skippedConflicts', { count: res.skippedConflicts }));
      if (res.conflicts) notes.push(t('icsImport.importedConflicts', { count: res.conflicts }));
      message.success([t('icsImport.imported', { count: res.count }), ...notes].join(' · '), 6);

      reset();
      onSuccess();
      onClose();
    } catch (err: any) {
      message.error(err.response?.data?.message || t('icsImport.saveError'));
    } finally {
      setLoading(false);
    }
  };

  const formatTime = (val: string, record: ParsedIcsEvent) =>
    dayjs(val).format(record.isAllDay ? 'DD/MM/YYYY' : 'HH:mm DD/MM/YYYY');

  const columns = [
    {
      title: t('icsImport.colTitle'),
      dataIndex: 'title',
      key: 'title',
      render: (text: string, record: ParsedIcsEvent) => (
        <Space size={4} wrap>
          <Text strong>{text}</Text>
          {record.isAllDay && <Tag>{t('icsImport.allDay')}</Tag>}
          {record.recurrenceLabel && (
            <Tag icon={<SyncOutlined />} color="purple">
              {record.recurrenceLabel}
            </Tag>
          )}
        </Space>
      ),
    },
    {
      title: t('icsImport.colStart'),
      dataIndex: 'startTime',
      key: 'startTime',
      render: formatTime,
    },
    {
      title: t('icsImport.colEnd'),
      dataIndex: 'endTime',
      key: 'endTime',
      render: formatTime,
    },
    {
      title: t('icsImport.colCategory'),
      dataIndex: 'category',
      key: 'category',
      render: (cat: string) => <Tag color="blue">{cat || 'N/A'}</Tag>,
    },
  ];

  return (
    <Modal
      title={
        <Space>
          <FileTextOutlined style={{ color: '#1890ff' }} />
          <span>{t('icsImport.title')}</span>
        </Space>
      }
      open={visible}
      onCancel={() => {
        reset();
        onClose();
      }}
      width={780}
      footer={
        parsedEvents.length > 0
          ? [
              <Checkbox key="skip" checked={skipConflicts} onChange={(e) => setSkipConflicts(e.target.checked)} style={{ float: 'left', marginTop: 5 }}>
                {t('icsImport.skipConflicts')}
              </Checkbox>,
              <Button key="cancel" onClick={onClose}>
                {t('common.cancel')}
              </Button>,
              <Button key="import" type="primary" icon={<CheckCircleOutlined />} loading={loading} onClick={handleImportSubmit}>
                {t('icsImport.importSelected', { count: selectedRowKeys.length })}
              </Button>,
            ]
          : null
      }
    >
      {parsedEvents.length === 0 ? (
        <Dragger
          name="file"
          multiple={false}
          accept=".ics,.ical"
          beforeUpload={handleFileUpload}
          showUploadList={false}
          style={{ padding: '24px 0', margin: '12px 0' }}
        >
          <p className="ant-upload-drag-icon">
            <InboxOutlined style={{ color: '#1890ff', fontSize: '48px' }} />
          </p>
          <p className="ant-upload-text">{t('icsImport.dropText')}</p>
          <p className="ant-upload-hint">{t('icsImport.dropHint')}</p>
        </Dragger>
      ) : (
        <Space direction="vertical" style={{ width: '100%' }} size="middle">
          <Alert
            message={t('icsImport.readOk', { file: fileName })}
            description={t('icsImport.found', { count: parsedEvents.length })}
            type="info"
            showIcon
          />
          {truncated > 0 && (
            <Alert type="warning" showIcon message={t('icsImport.truncated', { max: MAX_IMPORT_EVENTS, count: truncated })} />
          )}

          <Table
            rowSelection={{
              type: 'checkbox',
              selectedRowKeys,
              onChange: (newKeys) => setSelectedRowKeys(newKeys),
            }}
            columns={columns}
            dataSource={parsedEvents}
            pagination={{ pageSize: 5 }}
            size="small"
            scroll={{ x: true }}
          />
        </Space>
      )}
    </Modal>
  );
};
