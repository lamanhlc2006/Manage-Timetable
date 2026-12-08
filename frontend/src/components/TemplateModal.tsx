import React, { useState, useEffect } from 'react';
import {
  Modal, Card, Row, Col, Button, DatePicker, Checkbox, message, Space, Typography,
  Tag, Empty, Popconfirm, Spin, Badge, List,
} from 'antd';
import {
  AppstoreOutlined, CalendarOutlined, DeleteOutlined,
  PlayCircleOutlined, ClockCircleOutlined, EyeOutlined,
} from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { getTemplates, applyTemplate, deleteTemplate, TemplateItem, TemplateEvent, TemplateConflict } from '../services/templateService';
import dayjs from 'dayjs';

const { Text } = Typography;

interface TemplateModalProps {
  open: boolean;
  onClose: () => void;
  onApplied?: () => void;
}

const formatTime = (h: number, m: number) =>
  `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;

/** Number of days covered by a template, guarding empty/missing event lists (TPL-04). */
export const getTemplateDayCount = (events?: TemplateEvent[]): number => {
  if (!events || events.length === 0) return 0;
  return Math.max(...events.map((e) => e.dayOffset ?? 0)) + 1;
};

const TemplateModal: React.FC<TemplateModalProps> = ({ open, onClose, onApplied }) => {
  const { t } = useTranslation();
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateItem | null>(null);
  const [startDate, setStartDate] = useState<dayjs.Dayjs | null>(dayjs().startOf('isoWeek'));
  const [repeatWeekly, setRepeatWeekly] = useState(false);
  const [repeatUntil, setRepeatUntil] = useState<dayjs.Dayjs | null>(null);
  const [applying, setApplying] = useState(false);

  const loadTemplates = async () => {
    setLoading(true);
    try {
      const data = await getTemplates();
      setTemplates(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      loadTemplates();
      setSelectedTemplate(null);
      setRepeatWeekly(false);
      setRepeatUntil(null);
    }
  }, [open]);

  const handleApply = async () => {
    if (!selectedTemplate || !startDate) {
      message.warning(t('template.selectDate', 'Vui lòng chọn ngày bắt đầu'));
      return;
    }
    if ((selectedTemplate.events || []).length === 0) {
      message.warning(t('template.noEvents'));
      return;
    }
    if (repeatWeekly && !repeatUntil) {
      message.warning(t('template.selectRepeatUntil'));
      return;
    }
    if (repeatWeekly && repeatUntil && repeatUntil.isBefore(startDate, 'day')) {
      message.warning(t('template.repeatUntilAfterStart'));
      return;
    }
    const day = startDate.format('YYYY-MM-DD');
    const untilDay = repeatWeekly && repeatUntil ? repeatUntil.format('YYYY-MM-DD') : undefined;
    const run = async (force: boolean) => {
      setApplying(true);
      try {
        const result = await applyTemplate(selectedTemplate._id, day, {
          force,
          repeatWeekly,
          repeatUntil: untilDay,
        });
        message.success(
          t(repeatWeekly ? 'template.appliedRecurring' : 'template.applied', { count: result.count })
        );
        onApplied?.();
        onClose();
      } catch (err: any) {
        const conflicts: TemplateConflict[] | undefined = err.response?.data?.conflicts;
        if (err.response?.status === 409 && conflicts?.length) {
          // TPL-03: say what overlaps and let the user decide
          Modal.confirm({
            title: t('template.conflictTitle', { count: conflicts.length }),
            width: 480,
            content: (
              <ul style={{ paddingLeft: 18, maxHeight: 220, overflowY: 'auto' }}>
                {conflicts.map((c, i) => (
                  <li key={i} style={{ marginBottom: 6 }}>
                    <strong>{c.title}</strong> · {dayjs(c.startTime).format('ddd DD/MM HH:mm')}–{dayjs(c.endTime).format('HH:mm')}
                    <div style={{ fontSize: 12, opacity: 0.75 }}>
                      {t('template.conflictsWith', { titles: c.conflictsWith.join(', ') })}
                    </div>
                  </li>
                ))}
              </ul>
            ),
            okText: t('template.applyAnyway'),
            cancelText: t('common.cancel'),
            onOk: () => run(true),
          });
        } else {
          message.error(err.response?.data?.message || t('common.error'));
        }
      } finally {
        setApplying(false);
      }
    };
    await run(false);
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await deleteTemplate(id);
      message.success(t('template.deleted', 'Đã xoá template'));
      setTemplates((prev) => prev.filter((t) => t._id !== id));
      if (selectedTemplate?._id === id) setSelectedTemplate(null);
    } catch (err: any) {
      message.error(err.response?.data?.message || t('common.error'));
    }
  };

  // Preview: group events by dayOffset
  const renderPreview = (tmpl: TemplateItem) => {
    const eventsList = tmpl.events || [];
    if (eventsList.length === 0) {
      return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('template.noEvents')} />;
    }

    const grouped: Record<number, TemplateEvent[]> = {};
    eventsList.forEach((ev) => {
      if (!grouped[ev.dayOffset]) grouped[ev.dayOffset] = [];
      grouped[ev.dayOffset].push(ev);
    });

    const formatDayHeader = (offset: number) => {
      if (offset >= 0 && offset <= 6) {
        const dow = (offset + 1) % 7; // offset 0 = Monday (dow1) ... offset 6 = Sunday (dow0)
        return t('template.dayWithWeekday', { day: offset + 1, weekday: t(`analytics.dow${dow}`) });
      }
      return t('template.dayNumber', { day: offset + 1 });
    };

    return (
      <div style={{ maxHeight: 300, overflowY: 'auto', paddingRight: 4 }}>
        {Object.entries(grouped)
          .sort(([a], [b]) => Number(a) - Number(b))
          .map(([day, events]) => (
            <div key={day} style={{ marginBottom: 12 }}>
              <Text strong style={{ fontSize: 12, color: 'var(--app-text-tertiary)' }}>
                {formatDayHeader(Number(day))}
              </Text>
              <List
                size="small"
                dataSource={events.sort((a, b) => a.startHour * 60 + a.startMinute - (b.startHour * 60 + b.startMinute))}
                renderItem={(ev) => (
                  <List.Item style={{ padding: '4px 0', border: 'none' }}>
                    <Space size={6}>
                      <Badge color={ev.color || '#1890ff'} />
                      <Text style={{ fontSize: 12 }}>
                        {formatTime(ev.startHour, ev.startMinute)}–{formatTime(ev.endHour, ev.endMinute)}
                      </Text>
                      <Text style={{ fontSize: 12 }} strong>{ev.title}</Text>
                    </Space>
                  </List.Item>
                )}
              />
            </div>
          ))}
      </div>
    );
  };

  return (
    <Modal
      title={<><AppstoreOutlined /> {t('template.title', 'Mẫu lịch trình')}</>}
      open={open}
      onCancel={onClose}
      footer={null}
      width={720}
    >
      {loading ? (
        <div style={{ textAlign: 'center', padding: 40 }}>
          <Spin size="large" />
        </div>
      ) : templates.length === 0 ? (
        <Empty description={t('template.empty', 'Chưa có mẫu nào')} />
      ) : (
        <>
          {/* Template Grid */}
          <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
            {templates.map((tmpl) => (
              <Col xs={24} sm={12} key={tmpl._id}>
                <Card
                  size="small"
                  hoverable
                  onClick={() => setSelectedTemplate(tmpl)}
                  style={{
                    borderRadius: 10,
                    border: selectedTemplate?._id === tmpl._id ? '2px solid var(--app-primary)' : '1px solid var(--app-border-secondary)',
                    background: selectedTemplate?._id === tmpl._id ? 'var(--app-primary-bg)' : 'var(--app-bg-container)',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ fontSize: 22, marginBottom: 4 }}>{tmpl.icon}</div>
                      <Text strong>{tmpl.name}</Text>
                      {tmpl.isSystem && <Tag color="blue" style={{ marginLeft: 6, fontSize: 10 }}>{t('settings.systemTag')}</Tag>}
                      <div>
                        <Text type="secondary" style={{ fontSize: 12 }}>{tmpl.description}</Text>
                      </div>
                      <Space size={4} style={{ marginTop: 6 }}>
                        <Tag icon={<CalendarOutlined />} style={{ fontSize: 11 }}>
                          {t('template.eventCount', { count: (tmpl.events || []).length })}
                        </Tag>
                        <Tag icon={<ClockCircleOutlined />} style={{ fontSize: 11 }}>
                          {t('template.dayCount', { count: getTemplateDayCount(tmpl.events) })}
                        </Tag>
                      </Space>
                    </div>
                    {!tmpl.isSystem && (
                      <Popconfirm
                        title={t('template.deleteConfirm', 'Xoá mẫu này?')}
                        onConfirm={(e) => handleDelete(tmpl._id, e as any)}
                        onCancel={(e) => e?.stopPropagation()}
                      >
                        <Button
                          size="small"
                          danger
                          icon={<DeleteOutlined />}
                          onClick={(e) => e.stopPropagation()}
                        />
                      </Popconfirm>
                    )}
                  </div>
                </Card>
              </Col>
            ))}
          </Row>

          {/* Preview + Apply */}
          {selectedTemplate && (
            <Card
              size="small"
              style={{ borderRadius: 10, background: 'var(--app-fill-alter)' }}
              title={
                <Space>
                  <EyeOutlined />
                  <Text strong>{selectedTemplate.icon} {selectedTemplate.name}</Text>
                  <Text type="secondary">— {t('template.preview')}</Text>
                </Space>
              }
            >
              {renderPreview(selectedTemplate)}

              <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <Text strong style={{ fontSize: 13 }}>
                    <CalendarOutlined /> {t('template.startDate', 'Ngày bắt đầu')}:
                  </Text>
                  <DatePicker
                    value={startDate}
                    onChange={setStartDate}
                    format="DD/MM/YYYY"
                    style={{ borderRadius: 6 }}
                  />
                  <Checkbox
                    checked={repeatWeekly}
                    disabled={getTemplateDayCount(selectedTemplate.events) > 7}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setRepeatWeekly(checked);
                      if (!checked) setRepeatUntil(null);
                    }}
                  >
                    {t('template.repeatWeekly')}
                  </Checkbox>
                  {repeatWeekly && (
                    <DatePicker
                      value={repeatUntil}
                      onChange={setRepeatUntil}
                      format="DD/MM/YYYY"
                      placeholder={t('template.repeatUntilPlaceholder')}
                      disabledDate={(current) => !!startDate && current.isBefore(startDate, 'day')}
                      style={{ borderRadius: 6 }}
                    />
                  )}
                  <Button
                    type="primary"
                    icon={<PlayCircleOutlined />}
                    loading={applying}
                    disabled={(selectedTemplate.events || []).length === 0}
                    onClick={handleApply}
                    style={{ borderRadius: 6 }}
                  >
                    {t('template.apply', 'Áp dụng mẫu')}
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </>
      )}
    </Modal>
  );
};

export default TemplateModal;
