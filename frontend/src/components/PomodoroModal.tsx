import React, { useState, useEffect } from 'react';
import {
  Modal,
  Button,
  Select,
  Typography,
  Space,
  Progress,
  Tag,
  Card,
  Input,
  Switch,
  Tooltip,
  Result,
  Divider,
} from 'antd';
import {
  PlayCircleFilled,
  PauseCircleFilled,
  RedoOutlined,
  StepForwardOutlined,
  FireOutlined,
  CoffeeOutlined,
  SmileOutlined,
  SoundOutlined,
  BellOutlined,
  CalendarOutlined,
  CheckCircleFilled,
} from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import dayjs from 'dayjs';
import { fetchSchedules, ScheduleEvent } from '../services/scheduleService';
import { formatPomodoroTime, usePomodoro } from '../context/PomodoroContext';

const { Text } = Typography;

export const PomodoroModal: React.FC = () => {
  const { t } = useTranslation();
  const {
    open,
    closePomodoro,
    focusDuration,
    shortBreakDuration,
    longBreakDuration,
    mode,
    sessionCount,
    timeLeft,
    currentTotalSeconds,
    isRunning,
    selectedEventId,
    customTitle,
    category,
    soundEnabled,
    notifyEnabled,
    showCelebration,
    completedMinutes,
    startPause,
    reset,
    skip,
    selectMode,
    setFocusDuration,
    selectScheduleEvent,
    setCustomTitle,
    setSoundEnabled,
    setNotifyEnabled,
    dismissCelebration,
  } = usePomodoro();

  // Schedules for dropdown selector
  const [schedules, setSchedules] = useState<ScheduleEvent[]>([]);

  // Today's events to link the session to (POM-05: an explicit range, not the server default)
  useEffect(() => {
    if (open) {
      fetchSchedules({ startTime: dayjs().startOf('day').toISOString(), endTime: dayjs().endOf('day').toISOString() })
        .then((data) => setSchedules(data))
        .catch((err) => console.error('Failed to load schedules for Pomodoro:', err));
    }
  }, [open]);

  const percent = Math.round(((currentTotalSeconds - timeLeft) / currentTotalSeconds) * 100);

  const handleSelectSchedule = (val: string | undefined) => {
    const found = val ? schedules.find((s) => s._id === val) : undefined;
    selectScheduleEvent(val, found ? { title: found.title, category: found.category } : undefined);
  };

  return (
    <Modal
      open={open}
      onCancel={closePomodoro}
      footer={null}
      width={480}
      centered
      destroyOnHidden
      style={{ borderRadius: '16px', overflow: 'hidden' }}
    >
      {showCelebration ? (
        <div style={{ textAlign: 'center', padding: '20px 10px' }}>
          <Result
            status="success"
            title={t('pomodoro.celebrationTitle')}
            subTitle={t('pomodoro.celebrationSub', { minutes: completedMinutes, title: customTitle })}
            extra={[
              <Button
                type="primary"
                key="break"
                size="large"
                icon={<CoffeeOutlined />}
                onClick={() => dismissCelebration(false)}
                style={{ borderRadius: '8px', background: '#52c41a', borderColor: '#52c41a' }}
              >
                {t('pomodoro.startBreak', { minutes: mode === 'longBreak' ? longBreakDuration : shortBreakDuration })}
              </Button>,
              <Button
                key="continue"
                size="large"
                onClick={() => dismissCelebration(true)}
                style={{ borderRadius: '8px' }}
              >
                {t('pomodoro.continueFocus')}
              </Button>,
            ]}
          />
        </div>
      ) : (
        <div style={{ padding: '8px 4px' }}>
          {/* Header Mode Badges */}
          <div style={{ textAlign: 'center', marginBottom: '16px' }}>
            <Space size="middle" wrap>
              <Button
                type={mode === 'focus' ? 'primary' : 'default'}
                danger={mode === 'focus'}
                shape="round"
                icon={<FireOutlined />}
                onClick={() => selectMode('focus')}
              >
                {t('pomodoro.focus')} ({focusDuration}m)
              </Button>
              <Button
                type={mode === 'shortBreak' ? 'primary' : 'default'}
                shape="round"
                icon={<CoffeeOutlined />}
                style={mode === 'shortBreak' ? { background: '#52c41a', borderColor: '#52c41a' } : {}}
                onClick={() => selectMode('shortBreak')}
              >
                {t('pomodoro.shortBreak')} ({shortBreakDuration}m)
              </Button>
              <Button
                type={mode === 'longBreak' ? 'primary' : 'default'}
                shape="round"
                icon={<SmileOutlined />}
                style={mode === 'longBreak' ? { background: '#722ed1', borderColor: '#722ed1' } : {}}
                onClick={() => selectMode('longBreak')}
              >
                {t('pomodoro.longBreak')} ({longBreakDuration}m)
              </Button>
            </Space>
          </div>

          {/* Linked Event / Title Selector */}
          <Card
            size="small"
            style={{
              marginBottom: '20px',
              borderRadius: '12px',
              background: mode === 'focus' ? '#fff2e8' : '#f6ffed',
              borderColor: mode === 'focus' ? '#ffbb96' : '#b7eb8f',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text type="secondary" style={{ fontSize: '12px' }}>
                  <CalendarOutlined style={{ marginRight: '4px' }} />
                  {t('pomodoro.linkEvent')}
                </Text>
                <Tag color={mode === 'focus' ? 'orange' : 'green'}>{category}</Tag>
              </div>

              <Select
                placeholder={t('pomodoro.linkEventPlaceholder')}
                allowClear
                value={selectedEventId}
                onChange={handleSelectSchedule}
                style={{ width: '100%' }}
                options={schedules.map((s) => ({
                  value: s._id,
                  label: `${s.title} (${s.category || t('common.all')})`,
                }))}
              />

              <Input
                placeholder={t('pomodoro.customTitlePlaceholder')}
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                variant="filled"
              />
            </div>
          </Card>

          {/* Countdown Dial Display */}
          <div style={{ textAlign: 'center', margin: '24px 0' }}>
            <Progress
              type="circle"
              percent={percent}
              format={() => (
                <div>
                  <div
                    style={{
                      fontSize: '46px',
                      fontWeight: 'bold',
                      fontFamily: 'monospace',
                      color: mode === 'focus' ? '#ff4d4f' : '#52c41a',
                    }}
                  >
                    {formatPomodoroTime(timeLeft)}
                  </div>
                  <Text type="secondary" style={{ fontSize: '13px' }}>
                    {mode === 'focus'
                      ? t('pomodoro.focusing')
                      : mode === 'shortBreak'
                      ? t('pomodoro.restingShort')
                      : t('pomodoro.restingLong')}
                  </Text>
                </div>
              )}
              size={220}
              strokeWidth={8}
              strokeColor={mode === 'focus' ? '#ff4d4f' : '#52c41a'}
            />
          </div>

          {/* Controls: Play/Pause, Reset, Skip */}
          <div style={{ textAlign: 'center', marginBottom: '20px' }}>
            <Space size="large">
              <Tooltip title={t('pomodoro.resetTooltip')}>
                <Button
                  shape="circle"
                  size="large"
                  icon={<RedoOutlined />}
                  onClick={reset}
                />
              </Tooltip>

              <Button
                type="primary"
                shape="circle"
                danger={mode === 'focus'}
                data-testid="pomodoro-start-pause"
                style={{
                  width: '64px',
                  height: '64px',
                  fontSize: '28px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 4px 14px rgba(0,0,0,0.15)',
                  background: mode !== 'focus' ? '#52c41a' : undefined,
                  borderColor: mode !== 'focus' ? '#52c41a' : undefined,
                }}
                icon={
                  isRunning ? (
                    <PauseCircleFilled style={{ fontSize: '32px' }} />
                  ) : (
                    <PlayCircleFilled style={{ fontSize: '32px' }} />
                  )
                }
                onClick={startPause}
              />

              <Tooltip title={t('pomodoro.skipTooltip')}>
                <Button
                  shape="circle"
                  size="large"
                  icon={<StepForwardOutlined />}
                  onClick={skip}
                />
              </Tooltip>
            </Space>
          </div>

          {/* Session Progress Indicator (4 per cycle) */}
          <div
            style={{
              textAlign: 'center',
              padding: '10px',
              background: 'var(--app-fill-alter)',
              borderRadius: '10px',
              marginBottom: '16px',
            }}
          >
            <Text type="secondary" style={{ fontSize: '12px', display: 'block', marginBottom: '6px' }}>
              {t('pomodoro.cycle')} ({sessionCount % 4}/4 sessions):
            </Text>
            <Space size="small">
              {[1, 2, 3, 4].map((i) => {
                const completedInCycle = sessionCount % 4;
                const isDone = i <= completedInCycle;
                return (
                  <Tag
                    key={i}
                    color={isDone ? 'red' : 'default'}
                    style={{
                      borderRadius: '12px',
                      padding: '2px 10px',
                      fontWeight: isDone ? 'bold' : 'normal',
                    }}
                  >
                    {isDone ? <CheckCircleFilled style={{ marginRight: 4 }} /> : null} {t('pomodoro.session')} {i}
                  </Tag>
                );
              })}
            </Space>
          </div>

          <Divider style={{ margin: '12px 0' }} />

          {/* Settings & Toggles */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Space size="small">
              <Tooltip title={t('pomodoro.soundToggle')}>
                <Space size={4}>
                  <SoundOutlined style={{ color: soundEnabled ? '#1890ff' : '#ccc' }} />
                  <Switch
                    size="small"
                    checked={soundEnabled}
                    onChange={(checked) => setSoundEnabled(checked)}
                  />
                </Space>
              </Tooltip>

              <Tooltip title={t('pomodoro.webPushToggle')}>
                <Space size={4} style={{ marginLeft: '12px' }}>
                  <BellOutlined style={{ color: notifyEnabled ? '#1890ff' : '#ccc' }} />
                  <Switch
                    size="small"
                    checked={notifyEnabled}
                    onChange={(checked) => setNotifyEnabled(checked)}
                  />
                </Space>
              </Tooltip>
            </Space>

            {/* Quick Duration Preset Selector */}
            <Select
              size="small"
              value={focusDuration}
              onChange={(val) => setFocusDuration(val)}
              style={{ width: 110 }}
              options={[
                { value: 25, label: `25m ${t('pomodoro.focus')}` },
                { value: 30, label: `30m ${t('pomodoro.focus')}` },
                { value: 45, label: `45m ${t('pomodoro.focus')}` },
                { value: 60, label: `60m ${t('pomodoro.focus')}` },
              ]}
            />
          </div>
        </div>
      )}
    </Modal>
  );
};
