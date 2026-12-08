import React from 'react';
import { Typography, Radio } from 'antd';
import { SunOutlined, MoonOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { LanguageSelector } from '../../components/LanguageSelector';
import { SettingsPwaInstallSection } from '../../components/PwaInstallControl';
import { useTheme } from '../../context/ThemeContext';

const { Text } = Typography;

export const AppearanceTab: React.FC = () => {
  const { t } = useTranslation();
  const { theme, toggleTheme } = useTheme();

  return (
    <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div>
        <Text strong style={{ display: 'block', marginBottom: '8px', fontSize: '15px' }}>
          {t('settings.language')}:
        </Text>
        <LanguageSelector type="segmented" size="large" />
      </div>

      <div>
        <Text strong style={{ display: 'block', marginBottom: '8px', fontSize: '15px' }}>
          {t('settings.themeMode')}:
        </Text>
        <Radio.Group value={theme} onChange={toggleTheme} buttonStyle="solid" size="large">
          <Radio.Button value="light">
            <SunOutlined style={{ marginRight: 6, color: '#faad14' }} />
            {t('settings.light')}
          </Radio.Button>
          <Radio.Button value="dark">
            <MoonOutlined style={{ marginRight: 6 }} />
            {t('settings.dark')}
          </Radio.Button>
        </Radio.Group>
      </div>

      <SettingsPwaInstallSection />
    </div>
  );
};
