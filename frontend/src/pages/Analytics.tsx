import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Card, Row, Col, Statistic, Spin, Radio, Typography, Empty, Progress, Divider, Tooltip, Alert, theme } from 'antd';
import { Column, Pie, Line } from '@ant-design/charts';
import type { ColumnConfig, PieConfig, LineConfig } from '@ant-design/charts';
import {
  ClockCircleOutlined,
  CalendarOutlined,
  RiseOutlined,
  FireOutlined,
  CheckCircleOutlined,
  TrophyOutlined,
  HeatMapOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import isoWeek from 'dayjs/plugin/isoWeek';
import { fetchSchedules, ScheduleEvent } from '../services/scheduleService';
import { fetchFocusStats, FocusStats } from '../services/focusService';
import { fetchAdvancedAnalytics, AdvancedAnalytics } from '../services/analyticsService';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import { useIsMobile } from '../utils/useIsMobile';

dayjs.extend(isoWeek);

const { Title, Text } = Typography;

type TimeFilter = '7days' | '30days' | 'all';
type Section = 'schedules' | 'focus' | 'advanced';

/** Monday-first weekday order, values are Date.getDay() (0 = Sunday). */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
/** "All" means this window; the label says so (ANL-05). */
const ALL_DAYS_BACK = 365;

export const Analytics: React.FC = () => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const { token } = theme.useToken();
  const { theme: mode } = useTheme();
  const chartTheme = mode === 'dark' ? 'classicDark' : 'classic';
  const [schedules, setSchedules] = useState<ScheduleEvent[]>([]);
  const [focusStats, setFocusStats] = useState<FocusStats | null>(null);
  const [advancedData, setAdvancedData] = useState<AdvancedAnalytics | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Section, boolean>>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [timeFilter, setTimeFilter] = useState<TimeFilter>('30days');

  const weekdayLabel = useCallback((d: number) => t(`analytics.dow${d}`), [t]);

  const loadData = useCallback(async () => {
    setLoading(true);
    const daysBack = timeFilter === '7days' ? 7 : timeFilter === '30days' ? 30 : ALL_DAYS_BACK;
    const weeks = timeFilter === '7days' ? 4 : timeFilter === '30days' ? 8 : 24;
    const startTime = dayjs().subtract(daysBack, 'day').startOf('day').toISOString();
    const endTime = dayjs().endOf('day').toISOString();

    // ANL-04: one failing request no longer empties the whole page
    const [sch, focus, adv] = await Promise.allSettled([
      fetchSchedules({ startTime, endTime }),
      fetchFocusStats({ startTime, endTime }),
      fetchAdvancedAnalytics(weeks),
    ]);

    setSchedules(sch.status === 'fulfilled' ? sch.value : []);
    setFocusStats(focus.status === 'fulfilled' ? focus.value : null);
    setAdvancedData(adv.status === 'fulfilled' ? adv.value : null);
    setErrors({
      schedules: sch.status === 'rejected',
      focus: focus.status === 'rejected',
      advanced: adv.status === 'rejected',
    });
    [sch, focus, adv].forEach((r) => r.status === 'rejected' && console.error('Analytics request failed:', r.reason));
    setLoading(false);
  }, [timeFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const stats = useMemo(() => {
    let totalHours = 0;
    let completedHours = 0;
    let completedCount = 0;
    const dayOfWeekMap: Record<number, number> = {};
    const completedDayOfWeekMap: Record<number, number> = {};
    const categoryMap: Record<string, number> = {};
    // Cancelled events didn't happen — don't count them (same rule as the server, ANL-01)
    const counted = schedules.filter((s) => s.status !== 'cancelled');

    counted.forEach((sch) => {
      const start = new Date(sch.startTime);
      const end = new Date(sch.endTime);
      const durationHours = Math.max(0, (end.getTime() - start.getTime()) / (1000 * 3600));

      totalHours += durationHours;
      const cat = sch.category || t('analytics.otherCategory');
      categoryMap[cat] = (categoryMap[cat] || 0) + durationHours;

      const dayIndex = start.getDay();
      dayOfWeekMap[dayIndex] = (dayOfWeekMap[dayIndex] || 0) + durationHours;

      if (sch.status === 'completed') {
        completedHours += durationHours;
        completedCount++;
        completedDayOfWeekMap[dayIndex] = (completedDayOfWeekMap[dayIndex] || 0) + durationHours;
      }
    });

    const toColumn = (map: Record<number, number>) =>
      WEEK_ORDER.map((d) => ({ day: weekdayLabel(d), hours: Number((map[d] || 0).toFixed(1)) }));

    let topCategory = t('analytics.noneYet');
    let maxCatHours = 0;
    Object.entries(categoryMap).forEach(([cat, hrs]) => {
      if (hrs > maxCatHours) {
        maxCatHours = hrs;
        topCategory = cat;
      }
    });

    return {
      totalHours: Number(totalHours.toFixed(1)),
      totalCount: counted.length,
      topCategory,
      weeklyColumnData: toColumn(dayOfWeekMap),
      completedWeeklyColumnData: toColumn(completedDayOfWeekMap),
      completedCount,
      completedHours: Number(completedHours.toFixed(1)),
      completionRate: counted.length > 0 ? Number(((completedCount / counted.length) * 100).toFixed(1)) : 0,
    };
  }, [schedules, t, weekdayLabel]);

  // ---- Chart configs: @ant-design/charts v2 (G2 5) API (ANL-03) ----
  const hoursTooltip = { items: [{ channel: 'y', valueFormatter: (v: number) => `${v}h` }] };

  const singleColumn = (data: { day: string; hours: number }[], color: string): ColumnConfig => ({
    data,
    xField: 'day',
    yField: 'hours',
    theme: chartTheme,
    style: { fill: color, radiusTopLeft: 4, radiusTopRight: 4 },
    label: { text: 'hours', textBaseline: 'bottom', fill: color },
    tooltip: hoursTooltip,
    axis: { y: { title: t('analytics.hoursAxis') } },
  });

  const categoryByWeekConfig: ColumnConfig = {
    data: (advancedData?.categoryDistribution || []).map((d) => ({
      week: `W${d._id.week}`,
      category: d._id.category,
      hours: Number(d.hours.toFixed(1)),
    })),
    xField: 'week',
    yField: 'hours',
    colorField: 'category',
    stack: true,
    theme: chartTheme,
    style: { radiusTopLeft: 4, radiusTopRight: 4 },
    tooltip: hoursTooltip,
    axis: { y: { title: t('analytics.hoursAxis') } },
  };

  const trendConfig: LineConfig = {
    data: (advancedData?.completionTrend || []).map((d) => ({
      week: `W${d.week || d._id.week}`,
      hours: d.totalHours,
    })),
    xField: 'week',
    yField: 'hours',
    shapeField: 'smooth',
    theme: chartTheme,
    style: { stroke: token.colorPrimary, lineWidth: 2 },
    point: { shapeField: 'circle', sizeField: 4, style: { fill: token.colorPrimary } },
    tooltip: hoursTooltip,
    axis: { y: { title: t('analytics.hoursAxis') } },
  };

  const focusPieConfig: PieConfig = {
    data: focusStats?.categoryBreakdown || [],
    angleField: 'minutes',
    colorField: 'category',
    radius: 0.8,
    theme: chartTheme,
    label: { text: 'category', position: 'outside' },
    tooltip: { items: [{ channel: 'y', valueFormatter: (v: number) => `${v} ${t('analytics.minutesShort')}` }] },
    legend: { color: { position: 'bottom' } },
  };

  const sectionError = (section: Section) =>
    errors[section] ? <Alert type="error" showIcon message={t('analytics.sectionError')} style={{ marginBottom: 12 }} /> : null;

  // KPI cards use theme colours so they stay readable in dark mode (UI-01)
  const kpiCard = (bg: string): React.CSSProperties => ({ background: bg, borderRadius: 10 });
  const chartCard: React.CSSProperties = { borderRadius: 10, boxShadow: token.boxShadowTertiary };
  const cardBodyStyle = { body: { padding: isMobile ? 12 : 24 } };
  const chartHeight = isMobile ? 240 : 300;

  return (
    <div style={{ padding: isMobile ? 0 : '4px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <Title level={3} style={{ margin: 0 }}>
            {t('analytics.title')}
          </Title>
          <Text type="secondary">{t('analytics.subtitle')}</Text>
        </div>

        <Radio.Group
          value={timeFilter}
          onChange={(e) => setTimeFilter(e.target.value)}
          buttonStyle="solid"
          style={{ display: 'flex', flexWrap: 'wrap', maxWidth: '100%' }}
        >
          <Radio.Button value="7days">{t('analytics.7days')}</Radio.Button>
          <Radio.Button value="30days">{t('analytics.30days')}</Radio.Button>
          <Radio.Button value="all">{t('analytics.lastYear')}</Radio.Button>
        </Radio.Group>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '60px' }}>
          <Spin size="large" tip={t('common.loading')}>
            <div style={{ minHeight: 120 }} />
          </Spin>
        </div>
      ) : (
        <>
          {sectionError('schedules')}
          {/* Schedule Summary KPI Cards */}
          <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
            <Col xs={24} sm={12} md={6}>
              <Card variant="borderless" style={kpiCard(token.colorPrimaryBg)}>
                <Statistic
                  title={t('analytics.totalScheduleHours')}
                  value={stats.totalHours}
                  suffix="h"
                  prefix={<ClockCircleOutlined style={{ color: token.colorPrimary }} />}
                  valueStyle={{ color: token.colorPrimary, fontWeight: 'bold' }}
                />
              </Card>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Card variant="borderless" style={kpiCard(token.colorSuccessBg)}>
                <Statistic
                  title={t('analytics.totalEvents')}
                  value={stats.totalCount}
                  prefix={<CalendarOutlined style={{ color: token.colorSuccess }} />}
                  valueStyle={{ color: token.colorSuccess, fontWeight: 'bold' }}
                />
              </Card>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Card variant="borderless" style={kpiCard(token.colorWarningBg)}>
                <Statistic
                  title={t('analytics.completedEvents')}
                  value={stats.completedCount}
                  suffix={`/ ${stats.totalCount}`}
                  prefix={<CheckCircleOutlined style={{ color: token.colorWarning }} />}
                  valueStyle={{ color: token.colorWarning, fontWeight: 'bold' }}
                />
              </Card>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Card variant="borderless" style={kpiCard(token.colorInfoBg)}>
                <Statistic
                  title={t('analytics.completionRate')}
                  value={stats.completionRate}
                  suffix="%"
                  prefix={<RiseOutlined style={{ color: token.colorInfo }} />}
                  valueStyle={{ color: token.colorInfo, fontWeight: 'bold' }}
                />
              </Card>
            </Col>
          </Row>

          {/* Schedule Charts Row */}
          <Row gutter={[16, 16]} style={{ marginBottom: 32 }}>
            <Col xs={24} lg={12}>
              <Card title={t('analytics.weeklyDistribution')} variant="borderless" style={chartCard} styles={cardBodyStyle}>
                {stats.totalCount === 0 ? (
                  <Empty description={t('analytics.noData')} />
                ) : (
                  <div style={{ height: chartHeight, width: '100%', overflow: 'hidden' }}>
                    <Column {...singleColumn(stats.weeklyColumnData, token.colorPrimary)} />
                  </div>
                )}
              </Card>
            </Col>

            <Col xs={24} lg={12}>
              <Card title={t('analytics.completedHoursWeekly')} variant="borderless" style={chartCard} styles={cardBodyStyle}>
                {stats.completedCount === 0 ? (
                  <Empty description={t('analytics.noData')} />
                ) : (
                  <div style={{ height: chartHeight, width: '100%', overflow: 'hidden' }}>
                    <Column {...singleColumn(stats.completedWeeklyColumnData, token.colorSuccess)} />
                  </div>
                )}
              </Card>
            </Col>
          </Row>

          {/* === Advanced Analytics Section === */}
          <Divider orientation="left" style={{ margin: '24px 0 16px 0' }}>
            <Title level={4} style={{ margin: 0, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: isMobile ? 16 : undefined, color: token.colorPrimary }}>
              <HeatMapOutlined /> {t('analytics.advancedTitle')}
            </Title>
          </Divider>
          {sectionError('advanced')}

          <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
            <Col xs={24} lg={16}>
              <Card title={t('analytics.categoryByWeek')} variant="borderless" style={chartCard} styles={cardBodyStyle}>
                {!advancedData || advancedData.categoryDistribution.length === 0 ? (
                  <Empty description={t('analytics.noData')} />
                ) : (
                  <div style={{ height: isMobile ? 250 : 320, width: '100%', overflow: 'hidden' }}>
                    <Column {...categoryByWeekConfig} />
                  </div>
                )}
              </Card>
            </Col>

            <Col xs={24} lg={8}>
              <Card title={t('analytics.completionKPI')} variant="borderless" style={{ ...chartCard, height: '100%' }} styles={cardBodyStyle}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, paddingTop: 20 }}>
                  <Progress
                    type="dashboard"
                    percent={stats.completionRate}
                    size={160}
                    strokeColor={{ '0%': token.colorError, '50%': token.colorWarning, '100%': token.colorSuccess }}
                    format={(pct) => (
                      <div style={{ textAlign: 'center' }}>
                        <div style={{ fontSize: 28, fontWeight: 'bold' }}>{pct}%</div>
                        <div style={{ fontSize: 12, color: token.colorTextSecondary }}>
                          {stats.completedCount}/{stats.totalCount}
                        </div>
                      </div>
                    )}
                  />
                  <Text type="secondary" style={{ textAlign: 'center', fontSize: 13 }}>
                    {t('analytics.completionKPIDesc')}
                  </Text>
                </div>
              </Card>
            </Col>
          </Row>

          <Row gutter={[16, 16]} style={{ marginBottom: 32 }}>
            <Col xs={24} lg={12}>
              <Card title={t('analytics.weeklyTrend')} variant="borderless" style={chartCard} styles={cardBodyStyle}>
                {!advancedData || advancedData.completionTrend.length === 0 ? (
                  <Empty description={t('analytics.noData')} />
                ) : (
                  <div style={{ height: chartHeight, width: '100%', overflow: 'hidden' }}>
                    <Line {...trendConfig} />
                  </div>
                )}
              </Card>
            </Col>

            <Col xs={24} lg={12}>
              <Card title={t('analytics.busyHeatmap')} variant="borderless" style={chartCard} styles={cardBodyStyle}>
                {!advancedData || advancedData.heatmapData.length === 0 ? (
                  <Empty description={t('analytics.noData')} />
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    {(() => {
                      // Server dayOfWeek: 1 = Sunday … 7 = Saturday (Mongo convention)
                      const label = (d: number) => weekdayLabel(d - 1);
                      const grid: Record<string, number> = {};
                      let maxCount = 1;
                      advancedData.heatmapData.forEach((d) => {
                        grid[`${d._id.dayOfWeek}-${d._id.hour}`] = d.count;
                        if (d.count > maxCount) maxCount = d.count;
                      });
                      const hours = Array.from({ length: 24 }, (_, i) => i);
                      const days = [2, 3, 4, 5, 6, 7, 1]; // Mon→Sun
                      return (
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                          <thead>
                            <tr>
                              <th style={{ width: 30, padding: 2 }} />
                              {hours.map((h) => (
                                <th key={h} style={{ padding: '2px 1px', textAlign: 'center', color: token.colorTextTertiary, fontWeight: 400 }}>
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {days.map((d) => (
                              <tr key={d}>
                                <td style={{ padding: '2px 4px', fontWeight: 500, color: token.colorTextSecondary }}>{label(d)}</td>
                                {hours.map((h) => {
                                  const count = grid[`${d}-${h}`] || 0;
                                  const intensity = count / maxCount;
                                  const bg = count === 0 ? token.colorFillQuaternary : `rgba(24, 144, 255, ${0.15 + intensity * 0.85})`;
                                  return (
                                    <td key={h} style={{ padding: 1 }}>
                                      <Tooltip title={t('analytics.heatCell', { day: label(d), hour: h, count })}>
                                        <div style={{ width: '100%', aspectRatio: '1', minWidth: 14, minHeight: 14, borderRadius: 3, background: bg, cursor: 'pointer' }} />
                                      </Tooltip>
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      );
                    })()}
                  </div>
                )}
              </Card>
            </Col>
          </Row>

          {/* Pomodoro Focus Analytics Section */}
          <Divider orientation="left" style={{ margin: '24px 0 16px 0' }}>
            <Title level={4} style={{ margin: 0, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: isMobile ? 16 : undefined, color: token.colorError }}>
              <FireOutlined /> {t('analytics.pomodoroTitle')}
            </Title>
          </Divider>
          {sectionError('focus')}

          <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
            <Col xs={24} sm={8}>
              <Card variant="borderless" style={kpiCard(token.colorErrorBg)}>
                <Statistic
                  title={t('analytics.totalFocusTime')}
                  value={focusStats?.totalFocusHours || 0}
                  suffix="h"
                  prefix={<FireOutlined style={{ color: token.colorError }} />}
                  valueStyle={{ color: token.colorError, fontWeight: 'bold' }}
                />
              </Card>
            </Col>
            <Col xs={24} sm={8}>
              <Card variant="borderless" style={kpiCard(token.colorSuccessBg)}>
                <Statistic
                  title={t('analytics.completedSessions')}
                  value={focusStats?.totalSessions || 0}
                  prefix={<CheckCircleOutlined style={{ color: token.colorSuccess }} />}
                  valueStyle={{ color: token.colorSuccess, fontWeight: 'bold' }}
                />
              </Card>
            </Col>
            <Col xs={24} sm={8}>
              <Card variant="borderless" style={kpiCard(token.colorWarningBg)}>
                <Statistic
                  title={t('analytics.avgSessionLength')}
                  value={focusStats && focusStats.totalSessions > 0 ? Math.round(focusStats.totalFocusMinutes / focusStats.totalSessions) : 0}
                  suffix="m"
                  prefix={<TrophyOutlined style={{ color: token.colorWarning }} />}
                  valueStyle={{ color: token.colorWarning, fontWeight: 'bold' }}
                />
              </Card>
            </Col>
          </Row>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <Card title={t('analytics.focusCategoryDistribution')} variant="borderless" style={chartCard} styles={cardBodyStyle}>
                {!focusStats || focusStats.categoryBreakdown.length === 0 ? (
                  <Empty description={t('analytics.noFocusData')} />
                ) : (
                  <div style={{ height: isMobile ? 240 : 280, width: '100%', overflow: 'hidden' }}>
                    <Pie {...focusPieConfig} />
                  </div>
                )}
              </Card>
            </Col>

            <Col xs={24} lg={12}>
              <Card title={t('analytics.focusDetailTable')} variant="borderless" style={chartCard} styles={cardBodyStyle}>
                {!focusStats || focusStats.categoryBreakdown.length === 0 ? (
                  <Empty description={t('analytics.noFocusData')} />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '10px 0' }}>
                    {focusStats.categoryBreakdown.map((item) => {
                      const totalMin = focusStats.totalFocusMinutes || 1;
                      const pct = Math.round((item.minutes / totalMin) * 100);
                      return (
                        <div key={item.category}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                            <Text strong>{item.category}</Text>
                            <Text type="secondary">
                              {item.minutes}m ({item.hours}h)
                            </Text>
                          </div>
                          <Progress percent={pct} strokeColor={token.colorError} status="active" />
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </Col>
          </Row>
        </>
      )}
    </div>
  );
};
