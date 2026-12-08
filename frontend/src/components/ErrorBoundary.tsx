import React from 'react';
import { Result, Button } from 'antd';
import { withTranslation, WithTranslation } from 'react-i18next';
import { clearUserSessionData } from '../utils/sessionCleanup';

interface Props extends WithTranslation {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

class ErrorBoundaryComponent extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, errorInfo);
  }

  // Keep the user session intact on UI render errors; only reload the page (UI-04)
  handleReload = () => {
    window.location.reload();
  };

  handleRelogin = () => {
    clearUserSessionData();
    window.location.href = '/login';
  };

  render() {
    const { t } = this.props;
    if (this.state.hasError) {
      return (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
          <Result
            status="error"
            title={t('errorBoundary.title')}
            subTitle={t('errorBoundary.subtitle')}
            extra={[
              <Button type="primary" key="reload" onClick={this.handleReload}>
                {t('errorBoundary.reload')}
              </Button>,
              <Button key="login" onClick={this.handleRelogin}>
                {t('errorBoundary.relogin')}
              </Button>,
            ]}
          />
        </div>
      );
    }
    return this.props.children;
  }
}

export const ErrorBoundary = withTranslation()(ErrorBoundaryComponent);
