import React from 'react';
import { Modal, Badge, Button, Space, Tag, Popconfirm } from 'antd';
import { FireOutlined, DeleteOutlined, EditOutlined, BellOutlined, CheckCircleOutlined, UndoOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { ScheduleEvent } from '../services/scheduleService';
import { DEFAULT_CATEGORY } from '../constants';
import { canModifyEvent as canModify } from '../utils/permissions';
import { displayTag } from '../utils/tags';
import { useIsMobile } from '../utils/useIsMobile';

interface EventDetailModalProps {
  visible: boolean;
  event: ScheduleEvent | null;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggleStatus?: (eventId: string, newStatus: 'pending' | 'completed') => Promise<void>;
  onStartPomodoro: (event: { id?: string; title: string; category?: string }) => void;
  categoriesList: { name: string; color: string; icon?: string }[];
  isAdmin?: boolean;
}

export const EventDetailModal: React.FC<EventDetailModalProps> = ({
  visible,
  event,
  onClose,
  onEdit,
  onDelete,
  onToggleStatus,
  onStartPomodoro,
  categoriesList: _categoriesList,
  isAdmin,
}) => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();

  if (!event) return null;

  const canModifyEvent = canModify(event.createdBy, isAdmin);

  return (
    <Modal
      title={t('calendar.viewEventTitle', 'Chi tiết sự kiện')}
      open={visible}
      onCancel={onClose}
      footer={null}
      destroyOnHidden
      width={560}
    >
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
          <span
            style={{
              width: '12px',
              height: '12px',
              flexShrink: 0,
              borderRadius: '50%',
              backgroundColor: event.color,
              display: 'inline-block',
            }}
          />
          <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 600, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>{event.title}</h3>
        </div>

        <table style={{ width: '100%', tableLayout: 'fixed', marginBottom: '24px', borderCollapse: 'collapse' }}>
          <tbody>
            <tr>
              <td style={{ width: isMobile ? '96px' : '120px', padding: '8px 8px 8px 0', color: 'var(--app-text-tertiary)', verticalAlign: 'top' }}>{t('calendar.time')}</td>
              <td style={{ padding: '8px 0', fontWeight: 500, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                {event.isAllDay ? (
                  <>
                    <Tag color="blue" style={{ borderRadius: '4px', marginRight: 8 }}>{t('calendar.allDayLabel')}</Tag>
                    {dayjs(event.startTime).isSame(dayjs(event.endTime), 'day')
                      ? dayjs(event.startTime).format('DD/MM/YYYY')
                      : `${dayjs(event.startTime).format('DD/MM/YYYY')} → ${dayjs(event.endTime).format('DD/MM/YYYY')}`
                    }
                  </>
                ) : (
                  <>
                    {dayjs(event.startTime).format('HH:mm DD/MM/YYYY')} -{' '}
                    {dayjs(event.endTime).format('HH:mm DD/MM/YYYY')}
                  </>
                )}
              </td>
            </tr>
            {event.description && (
              <tr>
                <td style={{ padding: '8px 8px 8px 0', color: 'var(--app-text-tertiary)', verticalAlign: 'top' }}>{t('calendar.notes')}</td>
                <td style={{ padding: '8px 0', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>{event.description}</td>
              </tr>
            )}
            <tr>
              <td style={{ padding: '8px 0', color: 'var(--app-text-tertiary)' }}>{t('calendar.category')}</td>
              <td style={{ padding: '8px 0', fontWeight: 500 }}>
                {event.category || DEFAULT_CATEGORY}
              </td>
            </tr>
            {event.tags && event.tags.length > 0 && (
              <tr>
                <td style={{ padding: '8px 0', color: 'var(--app-text-tertiary)' }}>{t('calendar.tags')}</td>
                <td style={{ padding: '8px 0' }}>
                  {event.tags.map((tag) => (
                    <Tag key={tag} color="blue" style={{ borderRadius: '4px' }}>
                      {displayTag(tag)}
                    </Tag>
                  ))}
                </td>
              </tr>
            )}
            <tr>
              <td style={{ padding: '8px 0', color: 'var(--app-text-tertiary)' }}>{t('calendar.priority')}</td>
              <td style={{ padding: '8px 0' }}>
                {event.priority === 'high' ? (
                  <Badge status="error" text={t('calendar.priorityHigh')} />
                ) : event.priority === 'low' ? (
                  <Badge status="default" text={t('calendar.priorityLow')} />
                ) : (
                  <Badge status="warning" text={t('calendar.priorityMedium')} />
                )}
              </td>
            </tr>
            <tr>
              <td style={{ padding: '8px 0', color: 'var(--app-text-tertiary)' }}>{t('calendar.statusLabel')}</td>
              <td style={{ padding: '8px 0' }}>
                {event.status === 'completed' ? (
                  <Tag color="success" icon={<CheckCircleOutlined />} style={{ borderRadius: '12px', fontSize: '13px' }}>
                    {t('calendar.statusCompleted')}
                  </Tag>
                ) : (
                  <Tag color="default" style={{ borderRadius: '12px', fontSize: '13px' }}>
                    {t('calendar.statusPending')}
                  </Tag>
                )}
              </td>
            </tr>
            {event.recurrence && event.recurrence.type !== 'none' && (
              <tr>
                <td style={{ padding: '8px 0', color: 'var(--app-text-tertiary)' }}>{t('calendar.recurrence')}</td>
                <td style={{ padding: '8px 0', fontWeight: 500, color: '#1890ff' }}>
                  {event.recurrence.type === 'daily' && t('calendar.repeatDailyDetail', { count: event.recurrence.interval })}
                  {event.recurrence.type === 'weekly' && t('calendar.repeatWeeklyDetail', { count: event.recurrence.interval })}
                  {event.recurrence.type === 'monthly' && t('calendar.repeatMonthlyDetail', { count: event.recurrence.interval })}
                  {event.recurrence.type === 'custom' && t('calendar.repeatCustomDetail', { count: event.recurrence.interval })}
                  {event.recurrence.endDate && ` (${t('calendar.untilDateDetail', { date: dayjs(event.recurrence.endDate).format('DD/MM/YYYY') })})`}
                </td>
              </tr>
            )}
            <tr>
              <td style={{ padding: '8px 0', color: 'var(--app-text-tertiary)' }}>{t('calendar.reminder', 'Nhắc nhở trước')}:</td>
              <td style={{ padding: '8px 0', fontWeight: 500, color: '#fa8c16' }}>
                {event.reminderMinutes ? (
                  <Space>
                    <BellOutlined style={{ color: '#fa8c16' }} />
                    <span>
                      {event.reminderMinutes === 5 && t('calendar.reminder5m', '5 phút')}
                      {event.reminderMinutes === 15 && t('calendar.reminder15m', '15 phút')}
                      {event.reminderMinutes === 30 && t('calendar.reminder30m', '30 phút')}
                      {event.reminderMinutes === 60 && t('calendar.reminder1h', '1 giờ')}
                      {event.reminderMinutes === 1440 && t('calendar.reminder1d', '1 ngày')}
                      {![5, 15, 30, 60, 1440].includes(event.reminderMinutes) && `${event.reminderMinutes} ${t('calendar.reminderMinutesUnit')}`}
                    </span>
                  </Space>
                ) : (
                  <span style={{ color: 'var(--app-text-tertiary)', fontWeight: 400 }}>{t('calendar.noReminder', 'Không nhắc nhở')}</span>
                )}
              </td>
            </tr>
            {event.isException && (
              <tr>
                <td style={{ padding: '8px 0', color: 'var(--app-text-tertiary)' }}>{t('calendar.eventTypeLabel')}</td>
                <td style={{ padding: '8px 0', fontWeight: 500, color: '#fa8c16' }}>
                  {t('calendar.exceptionLabel')}
                </td>
              </tr>
            )}
            <tr>
              <td style={{ padding: '8px 8px 8px 0', color: 'var(--app-text-tertiary)', verticalAlign: 'top' }}>{t('calendar.createdByUser')}</td>
              <td style={{ padding: '8px 0', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                {event.createdBy?.username} ({event.createdBy?.email})
              </td>
            </tr>
          </tbody>
        </table>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '16px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <Button
              type="default"
              danger
              size={isMobile ? 'large' : 'middle'}
              icon={<FireOutlined />}
              onClick={() => {
                onStartPomodoro({
                  id: event._id,
                  title: event.title,
                  category: event.category,
                });
              }}
              style={{ borderRadius: '6px', ...(isMobile ? { flex: '1 1 140px' } : {}) }}
            >
              {t('calendar.focusPomodoro')}
            </Button>
            {canModifyEvent && onToggleStatus && (
              <Button
                type={event.status === 'completed' ? 'default' : 'primary'}
                size={isMobile ? 'large' : 'middle'}
                icon={event.status === 'completed' ? <UndoOutlined /> : <CheckCircleOutlined />}
                onClick={() => onToggleStatus(
                  event._id,
                  event.status === 'completed' ? 'pending' : 'completed'
                )}
                style={{
                  borderRadius: '6px',
                  ...(isMobile ? { flex: '1 1 140px' } : {}),
                  ...(event.status !== 'completed' ? { background: '#52c41a', borderColor: '#52c41a' } : {}),
                }}
              >
                {event.status === 'completed' ? t('calendar.markPending') : t('calendar.markCompleted')}
              </Button>
            )}
          </div>

          {canModifyEvent ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
              <Popconfirm
                title={t('calendar.deleteConfirm', 'Bạn có chắc chắn muốn xóa?')}
                onConfirm={onDelete}
                okText={t('common.yes', 'Có')}
                cancelText={t('common.no', 'Không')}
              >
                <Button
                  danger
                  size={isMobile ? 'large' : 'middle'}
                  icon={<DeleteOutlined />}
                  style={{ borderRadius: '6px', ...(isMobile ? { flex: '1 1 120px' } : {}) }}
                >
                  {t('common.delete')}
                </Button>
              </Popconfirm>
              <Button
                type="primary"
                size={isMobile ? 'large' : 'middle'}
                icon={<EditOutlined />}
                onClick={onEdit}
                style={{ borderRadius: '6px', ...(isMobile ? { flex: '1 1 120px' } : {}) }}
              >
                {t('common.edit')}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
};
