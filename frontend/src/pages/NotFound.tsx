import React from 'react';
import { Result, Button } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

/** 404 page for unknown routes (UI-03). */
const NotFound: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const signedIn = !!localStorage.getItem('user');

  return (
    <Result
      status="404"
      title="404"
      subTitle={t('notFound.message')}
      extra={
        <Button type="primary" onClick={() => navigate(signedIn ? '/dashboard' : '/login')}>
          {signedIn ? t('notFound.backHome') : t('notFound.toLogin')}
        </Button>
      }
    />
  );
};

export default NotFound;
