import React, { useState, useEffect, useCallback } from 'react';
import { Table, Button, Space, Tag, Popconfirm, Modal, Form, Input, ColorPicker, Tooltip, message } from 'antd';
import { PlusOutlined, EditOutlined, DeleteOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { IconPicker } from '../../components/IconPicker';
import { fetchCategories, createCategory, updateCategory, deleteCategory, CategoryItem } from '../../services/categoryService';

const presetEmojis = ['📚', '💼', '👤', '🏃', '🎮', '🚀', '💡', '🔔', '🛒', '🍕', '✈️', '💵', '📌', '🎉', '❤️'];

interface CategoriesTabProps {
  isAdmin: boolean;
}

export const CategoriesTab: React.FC<CategoriesTabProps> = ({ isAdmin }) => {
  const { t } = useTranslation();
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [isCatModalVisible, setIsCatModalVisible] = useState(false);
  const [editingCat, setEditingCat] = useState<CategoryItem | null>(null);
  const [catFormLoading, setCatFormLoading] = useState(false);
  const [catForm] = Form.useForm();

  const loadCategories = useCallback(async () => {
    setCategoriesLoading(true);
    try {
      const data = await fetchCategories();
      setCategories(data);
    } catch (err) {
      console.error('Error loading categories:', err);
    } finally {
      setCategoriesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  const handleOpenCreateCat = () => {
    setEditingCat(null);
    setIsCatModalVisible(true);
    setTimeout(() => {
      catForm.resetFields();
      catForm.setFieldsValue({ color: '#1890ff', icon: '📌' });
    }, 0);
  };

  const handleOpenEditCat = (record: CategoryItem) => {
    setEditingCat(record);
    setIsCatModalVisible(true);
    setTimeout(() => {
      catForm.setFieldsValue({
        name: record.name,
        color: record.color,
        icon: record.icon || '📌',
      });
    }, 0);
  };

  const handleDeleteCat = async (id: string) => {
    try {
      await deleteCategory(id);
      message.success(t('common.success'));
      loadCategories();
    } catch (err: any) {
      console.error(err);
      message.error(err.response?.data?.message || t('common.error'));
    }
  };

  const handleSaveCat = async (values: any) => {
    setCatFormLoading(true);
    try {
      const hexColor = typeof values.color === 'string' ? values.color : values.color.toHexString();
      const payload = {
        name: values.name.trim(),
        color: hexColor,
        icon: values.icon,
      };

      if (editingCat) {
        await updateCategory(editingCat._id, payload);
        message.success(t('common.success'));
      } else {
        await createCategory(payload);
        message.success(t('common.success'));
      }
      setIsCatModalVisible(false);
      loadCategories();
    } catch (err: any) {
      console.error(err);
      message.error(err.response?.data?.message || t('common.error'));
    } finally {
      setCatFormLoading(false);
    }
  };

  const categoryColumns = [
    {
      title: t('settings.icon'),
      dataIndex: 'icon',
      key: 'icon',
      width: 90,
      align: 'center' as const,
      render: (icon: string) => <span style={{ fontSize: '20px' }}>{icon || '📌'}</span>,
    },
    {
      title: t('settings.categoryName'),
      dataIndex: 'name',
      key: 'name',
      render: (name: string, record: CategoryItem) => (
        <Space>
          <span style={{ fontWeight: 600 }}>{name}</span>
          {record.isSystem && <Tag color="default" style={{ borderRadius: '4px' }}>{t('settings.systemCategory')}</Tag>}
        </Space>
      ),
    },
    {
      title: t('settings.color'),
      dataIndex: 'color',
      key: 'color',
      width: 130,
      render: (color: string) => (
        <Space>
          <span
            style={{
              width: '14px',
              height: '14px',
              borderRadius: '50%',
              backgroundColor: color,
              display: 'inline-block',
              boxShadow: '0 0 4px rgba(0,0,0,0.15)',
            }}
          />
          <code style={{ fontSize: '12px' }}>{color.toUpperCase()}</code>
        </Space>
      ),
    },
    {
      title: t('common.actions'),
      key: 'action',
      width: 120,
      align: 'right' as const,
      render: (_: any, record: CategoryItem) => {
        if (record.isSystem) {
          return (
            <Space size="small">
              {isAdmin && (
                <Button
                  type="text"
                  aria-label={t('common.edit')}
                  icon={<EditOutlined style={{ color: '#1890ff' }} />}
                  onClick={() => handleOpenEditCat(record)}
                  style={{ minWidth: 36, minHeight: 36 }}
                />
              )}
              <Tooltip title={t('settings.systemCategory')}>
                <Tag color="warning" bordered={false} style={{ margin: 0 }}>{t('settings.fixedTag')}</Tag>
              </Tooltip>
            </Space>
          );
        }
        return (
          <Space size="small">
            <Button
              type="text"
              aria-label={t('common.edit')}
              icon={<EditOutlined style={{ color: '#1890ff' }} />}
              onClick={() => handleOpenEditCat(record)}
              style={{ minWidth: 36, minHeight: 36 }}
            />
            <Popconfirm
              title={t('common.delete') + '?'}
              onConfirm={() => handleDeleteCat(record._id)}
              okText={t('common.delete')}
              cancelText={t('common.cancel')}
              okButtonProps={{ danger: true }}
            >
              <Button
                type="text"
                danger
                aria-label={t('common.delete')}
                icon={<DeleteOutlined />}
                style={{ minWidth: 36, minHeight: 36 }}
              />
            </Popconfirm>
          </Space>
        );
      },
    },
  ];

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: '16px', marginTop: '8px' }}>
        <span style={{ fontSize: '16px', fontWeight: 600 }}>{t('settings.categoryManagement')}</span>
        <Button type="primary" icon={<PlusOutlined />} onClick={handleOpenCreateCat} style={{ borderRadius: '6px' }}>
          {t('settings.addCategory')}
        </Button>
      </div>
      <Table
        columns={categoryColumns}
        dataSource={categories}
        rowKey="_id"
        loading={categoriesLoading}
        pagination={false}
        size="middle"
        bordered
        scroll={{ x: 'max-content' }}
        style={{ borderRadius: '8px', overflow: 'hidden' }}
      />

      <Modal
        title={editingCat ? t('common.edit') : t('settings.addCategory')}
        open={isCatModalVisible}
        onCancel={() => setIsCatModalVisible(false)}
        footer={null}
        destroyOnHidden
        width={400}
      >
        <Form form={catForm} layout="vertical" onFinish={handleSaveCat} style={{ marginTop: '16px' }}>
          <Form.Item
            name="name"
            label={t('settings.categoryName')}
            rules={[{ required: true, message: t('calendar.categoryNameRequired') }]}
          >
            <Input placeholder={t('settings.categoryPlaceholder')} />
          </Form.Item>

          <Form.Item name="icon" label={t('settings.icon')}>
            <IconPicker presets={presetEmojis} placeholder={t('settings.iconPlaceholder')} />
          </Form.Item>

          <Form.Item
            name="color"
            label={t('settings.color')}
            rules={[{ required: true, message: t('settings.tagColorRequired') }]}
          >
            <ColorPicker showText />
          </Form.Item>

          <div style={{ textAlign: 'right', marginTop: '24px' }}>
            <Space>
              <Button onClick={() => setIsCatModalVisible(false)}>{t('common.cancel')}</Button>
              <Button type="primary" htmlType="submit" loading={catFormLoading}>
                {t('common.save')}
              </Button>
            </Space>
          </div>
        </Form>
      </Modal>
    </div>
  );
};
