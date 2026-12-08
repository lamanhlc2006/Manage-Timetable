import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import { useTranslation } from 'react-i18next';
import { logFocusSession } from '../services/focusService';
import { playChimeSound } from '../utils/soundHelper';
import { triggerConfetti } from '../utils/confetti';
import { DEFAULT_CATEGORY } from '../constants';

export type PomodoroMode = 'focus' | 'shortBreak' | 'longBreak';

export interface PomodoroEventTarget {
  id?: string;
  title: string;
  category?: string;
}

export const formatPomodoroTime = (secs: number): string => {
  const safeSecs = Math.max(0, Math.floor(secs));
  const m = Math.floor(safeSecs / 60);
  const s = safeSecs % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
};

export interface PomodoroContextValue {
  open: boolean;
  focusDuration: number;
  shortBreakDuration: number;
  longBreakDuration: number;
  mode: PomodoroMode;
  sessionCount: number;
  timeLeft: number;
  currentTotalSeconds: number;
  isRunning: boolean;
  isActive: boolean;
  selectedEventId: string | undefined;
  customTitle: string;
  category: string;
  soundEnabled: boolean;
  notifyEnabled: boolean;
  showCelebration: boolean;
  completedMinutes: number;
  openPomodoro: (event?: PomodoroEventTarget) => void;
  closePomodoro: () => void;
  startPause: () => void;
  reset: () => void;
  skip: () => void;
  selectMode: (nextMode: PomodoroMode) => void;
  setFocusDuration: (minutes: number) => void;
  selectScheduleEvent: (id: string | undefined, event?: { title: string; category?: string }) => void;
  setCustomTitle: (title: string) => void;
  setSoundEnabled: (enabled: boolean) => void;
  setNotifyEnabled: (enabled: boolean) => void;
  dismissCelebration: (switchToFocus?: boolean) => void;
}

const noop = () => {};

const defaultContextValue: PomodoroContextValue = {
  open: false,
  focusDuration: 25,
  shortBreakDuration: 5,
  longBreakDuration: 15,
  mode: 'focus',
  sessionCount: 0,
  timeLeft: 25 * 60,
  currentTotalSeconds: 25 * 60,
  isRunning: false,
  isActive: false,
  selectedEventId: undefined,
  customTitle: '',
  category: DEFAULT_CATEGORY,
  soundEnabled: true,
  notifyEnabled: true,
  showCelebration: false,
  completedMinutes: 25,
  openPomodoro: noop,
  closePomodoro: noop,
  startPause: noop,
  reset: noop,
  skip: noop,
  selectMode: noop,
  setFocusDuration: noop,
  selectScheduleEvent: noop,
  setCustomTitle: noop,
  setSoundEnabled: noop,
  setNotifyEnabled: noop,
  dismissCelebration: noop,
};

const PomodoroContext = createContext<PomodoroContextValue>(defaultContextValue);

export const PomodoroProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useTranslation();

  const [open, setOpen] = useState<boolean>(false);
  const [focusDuration, setFocusDurationState] = useState<number>(25);
  const [shortBreakDuration] = useState<number>(5);
  const [longBreakDuration] = useState<number>(15);

  const [mode, setMode] = useState<PomodoroMode>('focus');
  const [sessionCount, setSessionCount] = useState<number>(0);

  const [timeLeft, setTimeLeft] = useState<number>(25 * 60);
  const [isRunning, setIsRunning] = useState<boolean>(false);

  const [selectedEventId, setSelectedEventId] = useState<string | undefined>(undefined);
  const [customTitle, setCustomTitle] = useState<string>(() => t('pomodoro.defaultTask'));
  const [category, setCategory] = useState<string>(DEFAULT_CATEGORY);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [notifyEnabled, setNotifyEnabled] = useState<boolean>(true);
  const [showCelebration, setShowCelebration] = useState<boolean>(false);
  const [completedMinutes, setCompletedMinutes] = useState<number>(25);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** Timestamp (ms) when the running countdown reaches 0; null while paused */
  const endsAtRef = useRef<number | null>(null);
  const completingRef = useRef<boolean>(false);
  const timeLeftRef = useRef<number>(timeLeft);
  timeLeftRef.current = timeLeft;

  const getTotalSecondsForMode = useCallback(
    (targetMode: PomodoroMode, focusMins = focusDuration) => {
      if (targetMode === 'focus') return focusMins * 60;
      if (targetMode === 'shortBreak') return shortBreakDuration * 60;
      return longBreakDuration * 60;
    },
    [focusDuration, shortBreakDuration, longBreakDuration]
  );

  const currentTotalSeconds = getTotalSecondsForMode(mode);
  const isActive = isRunning || (timeLeft > 0 && timeLeft < currentTotalSeconds && !showCelebration);

  // Compute remaining time from a fixed wall-clock end timestamp so background tab throttling cannot drift (POM-02)
  useEffect(() => {
    if (!isRunning) {
      endsAtRef.current = null;
      return;
    }
    if (endsAtRef.current === null) {
      endsAtRef.current = Date.now() + timeLeftRef.current * 1000;
    }
    const tick = () => {
      if (endsAtRef.current === null) return;
      const remaining = Math.max(0, Math.ceil((endsAtRef.current - Date.now()) / 1000));
      setTimeLeft(remaining);
    };
    tick();
    timerRef.current = setInterval(tick, 250);
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isRunning]);

  const handleTimerComplete = async () => {
    setIsRunning(false);

    if (mode === 'focus') {
      const minutesDone = focusDuration;
      setCompletedMinutes(minutesDone);
      const newCount = sessionCount + 1;
      setSessionCount(newCount);

      if (soundEnabled) {
        playChimeSound('focusComplete');
      }

      triggerConfetti(3500);

      if (notifyEnabled && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        new Notification(t('pomodoro.focusCompleteTitle'), {
          body: t('pomodoro.focusCompleteBody', { minutes: minutesDone, title: customTitle }),
          icon: '/favicon.svg',
        });
      }

      try {
        await logFocusSession({
          scheduleId: selectedEventId,
          title: customTitle,
          category,
          durationMinutes: minutesDone,
          sessionType: 'focus',
        });
        message.success(t('pomodoro.savedToStats'));
      } catch (err) {
        console.error('Failed to log focus session:', err);
      }

      setShowCelebration(true);

      const nextMode: PomodoroMode = newCount % 4 === 0 ? 'longBreak' : 'shortBreak';
      setMode(nextMode);
      setTimeLeft(getTotalSecondsForMode(nextMode));
    } else {
      if (soundEnabled) {
        playChimeSound('breakComplete');
      }

      if (notifyEnabled && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        new Notification(t('pomodoro.breakCompleteTitle'), {
          body: t('pomodoro.breakCompleteBody'),
          icon: '/favicon.svg',
        });
      }

      message.info(t('pomodoro.breakCompleteMsg'));
      setMode('focus');
      setTimeLeft(getTotalSecondsForMode('focus'));
    }
  };

  const latestCompleteRef = useRef(handleTimerComplete);
  latestCompleteRef.current = handleTimerComplete;

  // Completion runs as a side effect of reaching 0 rather than inside a state updater (POM-01)
  useEffect(() => {
    if (isRunning && timeLeft === 0 && !completingRef.current) {
      completingRef.current = true;
      latestCompleteRef.current().finally(() => {
        completingRef.current = false;
      });
    }
  }, [isRunning, timeLeft]);

  const openPomodoro = useCallback(
    (event?: PomodoroEventTarget) => {
      if (event) {
        if (isRunning) {
          // Keep the running global timer intact instead of silently starting/overwriting a second session
          message.info(t('pomodoro.timerAlreadyRunning'));
        } else {
          setSelectedEventId(event.id);
          setCustomTitle(event.title);
          if (event.category) setCategory(event.category);
          else setCategory(DEFAULT_CATEGORY);
          setShowCelebration(false);
          setMode('focus');
          setTimeLeft(focusDuration * 60);
        }
      }
      setOpen(true);
    },
    [isRunning, focusDuration, t]
  );

  const closePomodoro = useCallback(() => {
    setOpen(false);
  }, []);

  const startPause = useCallback(() => {
    setIsRunning((prev) => !prev);
  }, []);

  const reset = useCallback(() => {
    setIsRunning(false);
    setTimeLeft(getTotalSecondsForMode(mode));
  }, [getTotalSecondsForMode, mode]);

  const skip = useCallback(() => {
    setIsRunning(false);
    const nextMode: PomodoroMode = mode === 'focus' ? 'shortBreak' : 'focus';
    setMode(nextMode);
    setTimeLeft(getTotalSecondsForMode(nextMode));
  }, [getTotalSecondsForMode, mode]);

  const selectMode = useCallback(
    (nextMode: PomodoroMode) => {
      setIsRunning(false);
      setMode(nextMode);
      setTimeLeft(getTotalSecondsForMode(nextMode));
    },
    [getTotalSecondsForMode]
  );

  const setFocusDuration = useCallback(
    (minutes: number) => {
      setFocusDurationState(minutes);
      if (!isRunning && mode === 'focus') {
        setTimeLeft(minutes * 60);
      }
    },
    [isRunning, mode]
  );

  const selectScheduleEvent = useCallback(
    (id: string | undefined, event?: { title: string; category?: string }) => {
      setSelectedEventId(id);
      if (event) {
        setCustomTitle(event.title);
        if (event.category) setCategory(event.category);
      }
    },
    []
  );

  const dismissCelebration = useCallback(
    (switchToFocus = false) => {
      if (switchToFocus) {
        setMode('focus');
        setTimeLeft(getTotalSecondsForMode('focus'));
      }
      setShowCelebration(false);
    },
    [getTotalSecondsForMode]
  );

  return (
    <PomodoroContext.Provider
      value={{
        open,
        focusDuration,
        shortBreakDuration,
        longBreakDuration,
        mode,
        sessionCount,
        timeLeft,
        currentTotalSeconds,
        isRunning,
        isActive,
        selectedEventId,
        customTitle,
        category,
        soundEnabled,
        notifyEnabled,
        showCelebration,
        completedMinutes,
        openPomodoro,
        closePomodoro,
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
      }}
    >
      {children}
    </PomodoroContext.Provider>
  );
};

export const usePomodoro = (): PomodoroContextValue => useContext(PomodoroContext);
