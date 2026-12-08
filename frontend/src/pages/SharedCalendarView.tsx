import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { Spin, Result, Input, Button, Typography, Tag, Modal, Badge } from 'antd';
import { LockOutlined, CalendarOutlined, EyeOutlined } from '@ant-design/icons';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import listPlugin from '@fullcalendar/list';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { getSharedCalendar, accessSharedCalendar, SharedEvent, ShareErrorCode, ShareRange } from '../services/shareService';
import { useAppLocale } from '../utils/useAppLocale';
import { LanguageSelector } from '../components/LanguageSelector';
import { displayTag } from '../utils/tags';

const { Title, Text, Paragraph } = Typography;

const SharedCalendarView: React.FC = () => {
  const { t } = useTranslation();
  const { fullCalendarLocale, fullCalendarLocales } = useAppLocale();
  const { token } = useParams<{ token: string }>();
  const [events, setEvents] = useState<SharedEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [label, setLabel] = useState('');
  // Kept in memory after unlocking so changing month can refetch; never stored or put in a URL
  const [unlockedPassword, setUnlockedPassword] = useState<string | undefined>(undefined);
  const [range, setRange] = useState<ShareRange | undefined>(undefined);
  const rangeRef = useRef<ShareRange | undefined>(undefined);
  const [selectedEvent, setSelectedEvent] = useState<SharedEvent | null>(null);

  const fetchShared = useCallback(async (pwd?: string, visibleRange: ShareRange | undefined = rangeRef.current, silent = false) => {
    if (!token) return;
    if (!silent) setLoading(true);
    setError('');
    setPasswordError('');
    try {
      const data = pwd !== undefined
        ? await accessSharedCalendar(token, pwd, visibleRange)
        : await getSharedCalendar(token, visibleRange);
      setEvents(data.events);
      setLabel(data.label || '');
      setNeedsPassword(false);
      if (pwd !== undefined) setUnlockedPassword(pwd);
    } catch (err: any) {
      const res = err.response;
      const code: ShareErrorCode | undefined = res?.data?.code;
      if (code === 'PASSWORD_REQUIRED' || code === 'PASSWORD_INVALID') {
        setNeedsPassword(true);
        if (pwd !== undefined) setPasswordError(res.data.message || t('share.wrongPassword'));
      } else if (res?.status === 429 && pwd !== undefined) {
        setPasswordError(res.data?.message || t('share.tooManyAttempts'));
      } else if (res?.status === 410) {
        setError(t('share.expired'));
      } else if (res?.status === 404) {
        setError(t('share.notFound'));
      } else {
        setError(t('share.loadError'));
      }
    } finally {
      setLoading(false);
    }
  }, [token, t]);

  useEffect(() => {
    fetchShared();
  }, [fetchShared]);

  const calendarEvents = useMemo(() =>
    events.map((e) => ({
      id: e._id,
      title: e.title,
      start: e.startTime,
      end: e.endTime,
      backgroundColor: e.color || '#1890ff',
      borderColor: e.color || '#1890ff',
      allDay: e.isAllDay || false,
      extendedProps: {
        description: e.description,
        category: e.category,
        tags: e.tags,
        priority: e.priority,
        status: e.status,
      },
    })),
    [events]
  );

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: 'var(--app-bg-layout, #f5f5f5)' }}>
        <Spin size="large" tip={t('share.loadingCalendar')} />
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: 'var(--app-bg-layout, #f5f5f5)' }}>
        <Result
          status="warning"
          title={error}
          subTitle={t('share.errorHint')}
        />
      </div>
    );
  }

  if (needsPassword) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: 'var(--app-bg-layout, #f5f5f5)' }}>
        <div style={{ background: 'var(--app-bg-container, #fff)', border: '1px solid var(--app-border-secondary, transparent)', padding: 40, borderRadius: 12, boxShadow: '0 4px 24px rgba(0,0,0,0.08)', maxWidth: 400, width: '100%', textAlign: 'center', position: 'relative' }}>
          <div style={{ position: 'absolute', top: 12, right: 12 }}>
            <LanguageSelector size="small" />
          </div>
          <LockOutlined style={{ fontSize: 48, color: '#1890ff', marginBottom: 16 }} />
          <Title level={4} style={{ marginBottom: 8 }}>{t('share.passwordProtectedTitle')}</Title>
          <Paragraph type="secondary">{t('share.passwordProtectedDesc')}</Paragraph>
          {passwordError && <Text type="danger" style={{ display: 'block', marginBottom: 8 }}>{passwordError}</Text>}
          <Input.Password
            prefix={<LockOutlined />}
            placeholder={t('share.passwordPlaceholder')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onPressEnter={() => fetchShared(password)}
            style={{ marginBottom: 16, borderRadius: 6 }}
            size="large"
          />
          <Button
            type="primary"
            size="large"
            block
            style={{ borderRadius: 6 }}
            onClick={() => fetchShared(password)}
          >
            {t('share.viewCalendar')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--app-bg-layout, #f5f5f5)' }}>
      <div style={{ maxWidth: 1200, margin: '0 auto', padding: '24px 16px' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <CalendarOutlined style={{ fontSize: 28, color: '#1890ff' }} />
            <div>
              <Title level={3} style={{ margin: 0 }}>
                {label || t('share.defaultTitle')}
              </Title>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                <Tag icon={<EyeOutlined />} color="blue">{t('share.viewOnly')}</Tag>
                <Text type="secondary" style={{ fontSize: 13 }}>
                  {t('share.eventCount', { count: events.length })}
                </Text>
              </div>
            </div>
          </div>
          <LanguageSelector size="small" />
        </div>

        {/* Calendar */}
        <div style={{ background: 'var(--app-bg-container, #fff)', border: '1px solid var(--app-border-secondary, transparent)', borderRadius: 12, padding: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.06)' }}>
          <FullCalendar
            plugins={[dayGridPlugin, timeGridPlugin, listPlugin]}
            locales={fullCalendarLocales}
            locale={fullCalendarLocale}
            firstDay={1}
            initialView="dayGridMonth"
            headerToolbar={{
              left: 'prev,next today',
              center: 'title',
              right: 'dayGridMonth,timeGridWeek,listWeek',
            }}
            buttonText={{ today: t('calendar.today'), month: t('calendar.monthView'), week: t('calendar.weekView'), day: t('calendar.dayView'), list: t('common.all') }}
            events={calendarEvents}
            // Load the events of the month/week being viewed, not a fixed 3-month window (SHR-03)
            datesSet={(info) => {
              const next = { start: info.start.toISOString(), end: info.end.toISOString() };
              if (range && range.start === next.start && range.end === next.end) return;
              rangeRef.current = next;
              setRange(next);
              fetchShared(unlockedPassword, next, true);
            }}
            height="auto"
            editable={false}
            selectable={false}
            allDaySlot={true}
            allDayText={t('calendar.allDayLabel')}
            eventClick={(info) => {
              const matched = events.find((e) => e._id === info.event.id);
              if (matched) {
                setSelectedEvent(matched);
                return;
              }
              const props = info.event.extendedProps;
              setSelectedEvent({
                _id: info.event.id,
                title: info.event.title,
                description: props.description || '',
                startTime: info.event.start?.toISOString() || info.event.startStr,
                endTime: info.event.end?.toISOString() || info.event.start?.toISOString() || info.event.startStr,
                color: info.event.backgroundColor || '#1890ff',
                category: props.category || '',
                tags: props.tags || [],
                priority: props.priority || 'medium',
                status: props.status || 'pending',
                isAllDay: info.event.allDay,
              });
            }}
          />
        </div>

        {/* Read-only event detail modal (SHR-05) */}
        <Modal
          title={t('calendar.viewEventTitle')}
          open={!!selectedEvent}
          onCancel={() => setSelectedEvent(null)}
          footer={[
            <Button key="close" onClick={() => setSelectedEvent(null)}>
              {t('common.close')}
            </Button>,
          ]}
          destroyOnHidden
          width={520}
        >
          {selectedEvent && (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                <span
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: '50%',
                    backgroundColor: selectedEvent.color || '#1890ff',
                    display: 'inline-block',
                    flexShrink: 0,
                  }}
                />
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>{selectedEvent.title}</h3>
                <Tag icon={<EyeOutlined />} color="blue" style={{ marginLeft: 'auto' }}>
                  {t('share.viewOnly')}
                </Tag>
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody>
                  <tr>
                    <td style={{ width: 120, padding: '8px 0', color: 'var(--app-text-tertiary)' }}>{t('calendar.time')}</td>
                    <td style={{ padding: '8px 0', fontWeight: 500 }}>
                      {selectedEvent.isAllDay ? (
                        <>
                          <Tag color="blue" style={{ borderRadius: 4, marginRight: 8 }}>{t('calendar.allDayLabel')}</Tag>
                          {dayjs(selectedEvent.startTime).isSame(dayjs(selectedEvent.endTime), 'day')
                            ? dayjs(selectedEvent.startTime).format('DD/MM/YYYY')
                            : `${dayjs(selectedEvent.startTime).format('DD/MM/YYYY')} → ${dayjs(selectedEvent.endTime).format('DD/MM/YYYY')}`}
                        </>
                      ) : (
                        <>
                          {dayjs(selectedEvent.startTime).format('HH:mm DD/MM/YYYY')} - {dayjs(selectedEvent.endTime).format('HH:mm DD/MM/YYYY')}
                        </>
                      )}
                    </td>
                  </tr>
                  {selectedEvent.description && (
                    <tr>
                      <td style={{ padding: '8px 0', color: 'var(--app-text-tertiary)' }}>{t('calendar.notes')}</td>
                      <td style={{ padding: '8px 0' }}>{selectedEvent.description}</td>
                    </tr>
                  )}
                  {selectedEvent.category && (
                    <tr>
                      <td style={{ padding: '8px 0', color: 'var(--app-text-tertiary)' }}>{t('calendar.category')}</td>
                      <td style={{ padding: '8px 0', fontWeight: 500 }}>{selectedEvent.category}</td>
                    </tr>
                  )}
                  {selectedEvent.tags && selectedEvent.tags.length > 0 && (
                    <tr>
                      <td style={{ padding: '8px 0', color: 'var(--app-text-tertiary)' }}>{t('calendar.tags')}</td>
                      <td style={{ padding: '8px 0' }}>
                        {selectedEvent.tags.map((tag) => (
                          <Tag key={tag} color="blue" style={{ borderRadius: 4 }}>{displayTag(tag)}</Tag>
                        ))}
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td style={{ padding: '8px 0', color: 'var(--app-text-tertiary)' }}>{t('calendar.priority')}</td>
                    <td style={{ padding: '8px 0' }}>
                      <Badge
                        status={selectedEvent.priority === 'high' ? 'error' : selectedEvent.priority === 'low' ? 'default' : 'warning'}
                        text={
                          selectedEvent.priority === 'high'
                            ? t('calendar.priorityHigh')
                            : selectedEvent.priority === 'low'
                            ? t('calendar.priorityLow')
                            : t('calendar.priorityMedium')
                        }
                      />
                    </td>
                  </tr>
                  {selectedEvent.status && (
                    <tr>
                      <td style={{ padding: '8px 0', color: 'var(--app-text-tertiary)' }}>{t('calendar.statusLabel')}</td>
                      <td style={{ padding: '8px 0' }}>
                        {selectedEvent.status === 'completed'
                          ? t('calendar.statusCompleted')
                          : selectedEvent.status === 'cancelled'
                          ? t('calendar.statusCancelled')
                          : t('calendar.statusPending')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </Modal>

        {/* Footer */}
        <div style={{ textAlign: 'center', marginTop: 16, color: 'var(--app-text-tertiary, #8c8c8c)', fontSize: 12 }}>
          Powered by Manage Timetable
        </div>
      </div>
    </div>
  );
};

export default SharedCalendarView;
