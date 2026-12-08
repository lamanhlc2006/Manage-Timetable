import React, { useEffect, useRef } from 'react';
import { message } from 'antd';
import { useTranslation } from 'react-i18next';
import { useInRouterContext, useSearchParams } from 'react-router-dom';

const stripEmailVerifiedParam = (search: string): { status: string | null; nextSearch: string } => {
  const params = new URLSearchParams(search);
  const status = params.get('email_verified');
  if (!status) return { status: null, nextSearch: search };
  params.delete('email_verified');
  const qs = params.toString();
  return { status, nextSearch: qs ? `?${qs}` : '' };
};

const clearWindowEmailVerifiedParam = (): void => {
  const { status, nextSearch } = stripEmailVerifiedParam(window.location.search);
  if (!status) return;
  const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
  window.history.replaceState({}, document.title, nextUrl);
};

const useEmailVerificationToast = (status: string | null, onConsume: () => void) => {
  const { t } = useTranslation();
  const handledStatusRef = useRef<string | null>(null);

  useEffect(() => {
    if (!status) {
      handledStatusRef.current = null;
      return;
    }
    if (handledStatusRef.current === status) return;
    handledStatusRef.current = status;

    if (status === 'success') {
      message.success(t('settings.emailVerifiedSuccess'));
    } else if (status === 'taken') {
      message.error(t('settings.emailVerifiedTaken'));
    } else {
      message.error(t('settings.emailVerifiedInvalid'));
    }
    onConsume();
  }, [status, onConsume, t]);
};

const RouterEmailVerificationNotice: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const routerStatus = searchParams.get('email_verified');
  const windowStatus = routerStatus ? null : new URLSearchParams(window.location.search).get('email_verified');
  const status = routerStatus ?? windowStatus;

  const handleConsume = React.useCallback(() => {
    if (routerStatus) {
      const next = new URLSearchParams(searchParams);
      next.delete('email_verified');
      setSearchParams(next, { replace: true });
    }
    clearWindowEmailVerifiedParam();
  }, [routerStatus, searchParams, setSearchParams]);

  useEmailVerificationToast(status, handleConsume);
  return null;
};

const WindowEmailVerificationNotice: React.FC = () => {
  const status = new URLSearchParams(window.location.search).get('email_verified');
  useEmailVerificationToast(status, clearWindowEmailVerifiedParam);
  return null;
};

/**
 * Reads `?email_verified=success|invalid|taken` after backend redirect, displays an
 * i18n toast, and strips the parameter from the URL without reloading.
 */
export const EmailVerificationNotice: React.FC = () => {
  const inRouter = useInRouterContext();
  return inRouter ? <RouterEmailVerificationNotice /> : <WindowEmailVerificationNotice />;
};
