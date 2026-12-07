import { useLayoutEffect } from 'react';
import { theme } from 'antd';

/**
 * Publishes the current antd theme tokens as CSS variables on <html> (UI-01), so inline
 * styles and plain CSS (FullCalendar overrides) follow light/dark mode:
 *   var(--app-bg-container), var(--app-fill-alter), var(--app-border), …
 * Must be rendered inside <ConfigProvider>.
 */
export const ThemeCssVars: React.FC = () => {
  const { token } = theme.useToken();

  useLayoutEffect(() => {
    const vars: Record<string, string> = {
      '--app-bg-container': token.colorBgContainer,
      '--app-bg-elevated': token.colorBgElevated,
      '--app-bg-layout': token.colorBgLayout,
      '--app-fill-alter': token.colorFillAlter,
      '--app-fill': token.colorFillTertiary,
      '--app-border': token.colorBorder,
      '--app-border-secondary': token.colorBorderSecondary,
      '--app-text': token.colorText,
      '--app-text-secondary': token.colorTextSecondary,
      '--app-text-tertiary': token.colorTextTertiary,
      '--app-text-quaternary': token.colorTextQuaternary,
      '--app-primary': token.colorPrimary,
      '--app-primary-bg': token.colorPrimaryBg,
      '--app-primary-border': token.colorPrimaryBorder,
    };
    const root = document.documentElement;
    Object.entries(vars).forEach(([k, v]) => root.style.setProperty(k, v));
  }, [token]);

  return null;
};

export default ThemeCssVars;
