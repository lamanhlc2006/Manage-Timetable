import React, { useState } from 'react';
import { Modal, Input, Space, Button, List, Tag, Popconfirm, ColorPicker, message } from 'antd';
import {
  CategoryItem,
  createCategory,
  updateCategory,
  deleteCategory,
} from '../services/categoryService';
import { useTranslation } from 'react-i18next';

interface CategoryManagementModalProps {
  visible: boolean;
  onClose: () => void;
  categories: CategoryItem[];
  onCategoryChange: () => void;
  isAdmin?: boolean;
}

export const CategoryManagementModal: React.FC<CategoryManagementModalProps> = ({
  visible,
  onClose,
  categories,
  onCategoryChange,
  isAdmin = false,
}) => {
  const { t } = useTranslation();
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState('#1890ff');
  const [newCatIcon, setNewCatIcon] = useState('📌');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);

  const handleCancelEdit = () => {
    setEditingCatId(null);
    setNewCatName('');
    setNewCatColor('#1890ff');
    setNewCatIcon('📌');
  };

  const handleEditInitiate = (cat: CategoryItem) => {
    setEditingCatId(cat._id);
    setNewCatName(cat.name);
    setNewCatColor(cat.color);
    setNewCatIcon(cat.icon || '📌');
  };

  const handleSubmit = async () => {
    if (!newCatName.trim()) {
      message.warning(t('calendar.categoryNameRequired'));
      return;
    }
    try {
      if (editingCatId) {
        await updateCategory(editingCatId, { name: newCatName.trim(), color: newCatColor, icon: newCatIcon });
        message.success(t('settings.categoryUpdated'));
      } else {
        await createCategory({ name: newCatName.trim(), color: newCatColor, icon: newCatIcon });
        message.success(t('settings.categoryCreated'));
      }
      handleCancelEdit();
      onCategoryChange();
    } catch (err: any) {
      message.error(err?.response?.data?.message || t('calendar.categoryActionError'));
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteCategory(id);
      message.success(t('settings.categoryDeleted'));
      onCategoryChange();
    } catch (err: any) {
      message.error(err?.response?.data?.message || t('calendar.deleteCategoryError'));
    }
  };

  return (
    <Modal
      title={t('calendar.manageCategories')}
      open={visible}
      onCancel={() => {
        onClose();
        handleCancelEdit();
      }}
      footer={null}
      destroyOnHidden
    >
      <div style={{ marginBottom: '20px', padding: '12px', background: 'var(--app-fill-alter)', borderRadius: '8px', border: '1px solid var(--app-border-secondary)' }}>
        <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '8px', color: 'var(--app-text-secondary)' }}>
          {editingCatId ? t('settings.editCategory') : t('settings.addCategory')}
        </div>
        <Space wrap size="small">
          <Input
            placeholder={t('settings.iconExamplePlaceholder')}
            value={newCatIcon}
            onChange={(e) => setNewCatIcon(e.target.value)}
            style={{ width: '70px', textAlign: 'center' }}
          />
          <Input
            placeholder={t('settings.categoryNamePlaceholder')}
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            style={{ width: '150px' }}
          />
          <ColorPicker
            value={newCatColor}
            onChange={(color) => setNewCatColor(color.toHexString())}
          />
          <Button type="primary" onClick={handleSubmit}>
            {editingCatId ? t('common.save') : t('common.add')}
          </Button>
          {editingCatId && (
            <Button onClick={handleCancelEdit}>
              {t('common.cancel')}
            </Button>
          )}
        </Space>
      </div>

      <List
        size="small"
        bordered
        dataSource={categories}
        renderItem={(cat) => {
          const editButton = (
            <Button
              key="edit"
              type="link"
              size="small"
              onClick={() => handleEditInitiate(cat)}
              style={{ padding: 0 }}
            >
              {t('common.edit')}
            </Button>
          );
          const actions = cat.isSystem
            ? [
                ...(isAdmin ? [editButton] : []),
                <Tag key="system" color="default">{t('settings.systemTag')}</Tag>,
              ]
            : [
                editButton,
                <Popconfirm
                  key="delete"
                  title={t('settings.deleteCategoryConfirm')}
                  description={t('settings.deleteCategoryDesc')}
                  onConfirm={() => handleDelete(cat._id)}
                  okText={t('common.delete')}
                  cancelText={t('common.cancel')}
                  okButtonProps={{ danger: true }}
                >
                  <Button
                    type="link"
                    danger
                    size="small"
                    style={{ padding: 0 }}
                  >
                    {t('common.delete')}
                  </Button>
                </Popconfirm>,
              ];

          return (
            <List.Item actions={actions}>
              <Space>
                <span style={{ fontSize: '18px' }}>{cat.icon || '📌'}</span>
                <span
                  style={{
                    width: '12px',
                    height: '12px',
                    borderRadius: '50%',
                    backgroundColor: cat.color,
                    display: 'inline-block',
                  }}
                />
                <span style={{ fontWeight: cat.isSystem ? 500 : 'normal' }}>{cat.name}</span>
              </Space>
            </List.Item>
          );
        }}
      />
    </Modal>
  );
};
