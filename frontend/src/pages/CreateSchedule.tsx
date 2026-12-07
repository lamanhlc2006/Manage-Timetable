import React, { useState, useEffect } from 'react';
import { Card, Form, Input, DatePicker, Select, Button, Space, message, Alert } from 'antd';
import { PlusCircleOutlined, ArrowLeftOutlined, WarningOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { createSchedule, CreateScheduleInput } from '../services/scheduleService';

const { Option } = Select;
const { RangePicker } = DatePicker;

export const CreateSchedule: React.FC = () => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const [form] = Form.useForm();

  // Color options for calendar events
  const colorOptions = [
    { label: t('calendar.colorBlue'), value: '#1890ff' },
    { label: t('createSchedule.colorStudy'), value: '#52c41a' },
    { label: t('createSchedule.colorMeeting'), value: '#fa8c16' },
    { label: t('createSchedule.colorImportant'), value: '#f5222d' },
    { label: t('createSchedule.colorPersonal'), value: '#722ed1' },
    { label: t('createSchedule.colorProject'), value: '#13c2c2' },
  ];

  // Route Guard: Redirect non-admin users
  useEffect(() => {
    const userString = localStorage.getItem('user');
    if (userString) {
      try {
        const user = JSON.parse(userString);
        if (user.role !== 'admin') {
          message.warning(t('createSchedule.noPermission'));
          navigate('/dashboard');
        }
      } catch (err) {
        console.error('Error checking user role', err);
        navigate('/login');
      }
    } else {
      navigate('/login');
    }
  }, [navigate, t]);

  const onFinish = async (values: any) => {
    setLoading(true);
    const [startDayjs, endDayjs] = values.range;

    if (startDayjs.isAfter(endDayjs) || startDayjs.isSame(endDayjs)) {
      message.error(t('calendar.startTimeBeforeEndTime'));
      setLoading(false);
      return;
    }

    const inputData: CreateScheduleInput = {
      title: values.title,
      description: values.description,
      startTime: startDayjs.toISOString(),
      endTime: endDayjs.toISOString(),
      color: values.color,
    };

    try {
      await createSchedule(inputData);
      message.success(t('calendar.createSuccess'));
      navigate('/dashboard');
    } catch (err: any) {
      console.error(err);
      const msg = err.response?.data?.message || t('createSchedule.createError');
      message.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: '650px', margin: '0 auto', padding: '12px 0' }}>
      <Alert
        message={t('createSchedule.deprecatedTitle')}
        description={
          <span>
            {t('createSchedule.deprecatedDescPrefix')}{' '}
            <Button type="link" size="small" onClick={() => navigate('/dashboard')} style={{ padding: 0 }}>
              {t('createSchedule.goToDashboard')}
            </Button>
          </span>
        }
        type="warning"
        showIcon
        icon={<WarningOutlined />}
        style={{ marginBottom: 16, borderRadius: 8 }}
      />
      <div style={{ marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '12px' }}>
        <Button 
          icon={<ArrowLeftOutlined />} 
          onClick={() => navigate('/dashboard')}
          style={{ borderRadius: '6px' }}
        />
        <h2 style={{ margin: 0, fontWeight: 600 }}>{t('calendar.createEventTitle')}</h2>
      </div>

      <Card 
        variant="borderless" 
        style={{ 
          borderRadius: '12px',
          boxShadow: '0 4px 20px rgba(0,0,0,0.05)'
        }}
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={onFinish}
          initialValues={{
            color: '#1890ff',
            range: [dayjs().hour(9).minute(0).second(0), dayjs().hour(10).minute(0).second(0)],
          }}
          size="large"
        >
          <Form.Item
            name="title"
            label={t('calendar.eventTitle')}
            rules={[{ required: true, message: t('calendar.titleRequired') }]}
          >
            <Input placeholder={t('calendar.eventTitlePlaceholder')} style={{ borderRadius: '6px' }} />
          </Form.Item>

          <Form.Item name="description" label={t('calendar.notes')}>
            <Input.TextArea rows={4} placeholder={t('calendar.notesPlaceholder')} style={{ borderRadius: '6px' }} />
          </Form.Item>

          <Form.Item
            name="range"
            label={t('calendar.timeRangeLabel')}
            rules={[{ required: true, message: t('calendar.timeRequired') }]}
          >
            <RangePicker
              showTime={{ format: 'HH:mm' }}
              format="YYYY-MM-DD HH:mm"
              style={{ width: '100%', borderRadius: '6px' }}
              placeholder={[t('calendar.start'), t('calendar.end')]}
            />
          </Form.Item>

          <Form.Item 
            name="color" 
            label={t('calendar.colorLabel')}
            rules={[{ required: true, message: t('createSchedule.colorRequired') }]}
          >
            <Select placeholder={t('calendar.selectColorPlaceholder')} style={{ borderRadius: '6px' }}>
              {colorOptions.map((opt) => (
                <Option key={opt.value} value={opt.value}>
                  <Space>
                    <span
                      style={{
                        width: '12px',
                        height: '12px',
                        borderRadius: '50%',
                        backgroundColor: opt.value,
                        display: 'inline-block',
                        verticalAlign: 'middle',
                      }}
                    />
                    {opt.label}
                  </Space>
                </Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item style={{ marginBottom: 0, marginTop: '32px', textAlign: 'right' }}>
            <Space size="middle">
              <Button onClick={() => navigate('/dashboard')} style={{ borderRadius: '6px' }}>
                {t('common.cancel')}
              </Button>
              <Button 
                type="primary" 
                htmlType="submit" 
                loading={loading}
                icon={<PlusCircleOutlined />}
                style={{ borderRadius: '6px' }}
              >
                {t('calendar.createNew')}
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Card>
    </div>
  );
};
