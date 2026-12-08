import React, { useState } from 'react';
import { Button, Modal, Space, Tag, Typography } from 'antd';
import {
  CheckCircleOutlined,
  CloseOutlined,
  DownloadOutlined,
  MobileOutlined,
  ShareAltOutlined,
} from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { usePwaInstall } from '../utils/pwaInstall';

const { Text, Paragraph } = Typography;

const DISMISS_STORAGE_KEY = 'pwaInstallBannerDismissed';

interface IosInstallGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export const IosInstallGuideModal: React.FC<IosInstallGuideModalProps> = ({ open, onClose }) => {
  const { t } = useTranslation();

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={
        <Space>
          <MobileOutlined style={{ color: '#1890ff' }} />
          <span>{t('pwa.iosGuideTitle')}</span>
        </Space>
      }
      footer={
        <Button type="primary" onClick={onClose}>
          {t('pwa.iosGuideGotIt')}
        </Button>
      }
    >
      <Space direction="vertical" size="middle" style={{ width: '100%', paddingTop: 8 }}>
        <Paragraph style={{ marginBottom: 0 }}>
          <ShareAltOutlined style={{ color: '#1890ff', marginRight: 8 }} />
          {t('pwa.iosStep1')}
        </Paragraph>
        <Paragraph style={{ marginBottom: 0 }}>{t('pwa.iosStep2')}</Paragraph>
        <Paragraph style={{ marginBottom: 0 }}>{t('pwa.iosStep3')}</Paragraph>
      </Space>
    </Modal>
  );
};

export const MobilePwaInstallBanner: React.FC<{ isMobile: boolean }> = ({ isMobile }) => {
  const { t } = useTranslation();
  const { canPromptInstall, installable, promptInstall } = usePwaInstall();
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DISMISS_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  if (!isMobile || !installable || dismissed) return null;

  const handleInstallClick = async () => {
    if (canPromptInstall) {
      await promptInstall();
    } else {
      setIosGuideOpen(true);
    }
  };

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, 'true');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <>
      <div
        data-testid="pwa-install-banner"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          padding: '10px 12px',
          marginBottom: '12px',
          borderRadius: '10px',
          background: 'var(--app-surface-subtle, rgba(24, 144, 255, 0.08))',
          border: '1px solid var(--app-border-secondary, #d9d9d9)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
          <MobileOutlined style={{ color: '#1890ff', fontSize: 18, flexShrink: 0 }} />
          <Text style={{ fontSize: 13 }}>{t('pwa.installBannerTitle')}</Text>
        </div>
        <Space size={4} style={{ flexShrink: 0 }}>
          <Button type="primary" size="small" icon={<DownloadOutlined />} onClick={handleInstallClick}>
            {t('pwa.installApp')}
          </Button>
          <Button
            type="text"
            size="small"
            icon={<CloseOutlined />}
            aria-label={t('common.close')}
            onClick={handleDismiss}
          />
        </Space>
      </div>
      <IosInstallGuideModal open={iosGuideOpen} onClose={() => setIosGuideOpen(false)} />
    </>
  );
};

export const MobilePwaMenuAction: React.FC = () => {
  const { t } = useTranslation();
  const { canPromptInstall, installable, promptInstall } = usePwaInstall();
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  if (!installable) return null;

  const handleClick = async () => {
    if (canPromptInstall) {
      await promptInstall();
    } else {
      setIosGuideOpen(true);
    }
  };

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: '12px', color: 'var(--app-text-secondary)' }}>PWA:</Text>
        <Button
          type="text"
          size="small"
          icon={<DownloadOutlined style={{ color: '#1890ff' }} />}
          onClick={handleClick}
          style={{ fontSize: '12px' }}
        >
          {t('pwa.installApp')}
        </Button>
      </div>
      <IosInstallGuideModal open={iosGuideOpen} onClose={() => setIosGuideOpen(false)} />
    </>
  );
};

export const SettingsPwaInstallSection: React.FC = () => {
  const { t } = useTranslation();
  const { canPromptInstall, isIosInstallable, isInstalled, promptInstall } = usePwaInstall();
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  return (
    <div style={{ paddingTop: '16px', borderTop: '1px solid var(--app-border-secondary, #f0f0f0)' }}>
      <Text strong style={{ display: 'block', marginBottom: '6px', fontSize: '15px' }}>
        <MobileOutlined style={{ marginRight: 6, color: '#1890ff' }} />
        {t('pwa.installSettingsTitle')}
      </Text>
      <Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 12 }}>
        {t('pwa.installSettingsDesc')}
      </Paragraph>

      {isInstalled ? (
        <Tag color="success" icon={<CheckCircleOutlined />}>
          {t('pwa.installedBadge')}
        </Tag>
      ) : canPromptInstall ? (
        <Button type="primary" icon={<DownloadOutlined />} onClick={() => void promptInstall()}>
          {t('pwa.installApp')}
        </Button>
      ) : isIosInstallable ? (
        <Space direction="vertical" size="small" style={{ width: '100%' }}>
          <Button type="primary" icon={<ShareAltOutlined />} onClick={() => setIosGuideOpen(true)}>
            {t('pwa.iosGuideButton')}
          </Button>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {t('pwa.iosStep2')}
          </Text>
        </Space>
      ) : (
        <Text type="secondary" style={{ fontSize: 12 }}>
          {t('pwa.manualInstallHint')}
        </Text>
      )}

      <IosInstallGuideModal open={iosGuideOpen} onClose={() => setIosGuideOpen(false)} />
    </div>
  );
};
