import nodemailer from 'nodemailer';
import { escapeHtml } from '../utils/stringUtils';

/**
 * Email Service — sends reminder emails via SMTP.
 * Configure via environment variables:
 *   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM
 */

let transporter: nodemailer.Transporter | null = null;

const getTransporter = (): nodemailer.Transporter | null => {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT) || 587;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    return null;
  }

  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  return transporter;
};

/**
 * Check if email service is configured and ready.
 */
export const isEmailConfigured = (): boolean => {
  return !!process.env.SMTP_HOST && !!process.env.SMTP_USER && !!process.env.SMTP_PASS;
};

const EMAIL_TEXT = {
  vi: {
    heading: '⏰ Nhắc nhở sự kiện', sub: 'Manage Timetable — Thông báo tự động', hello: 'Xin chào,',
    upcoming: 'Bạn có sự kiện sắp diễn ra:', time: 'Thời gian', left: 'Còn',
    login: 'Đăng nhập vào ứng dụng để xem chi tiết hoặc chỉnh sửa sự kiện.',
    footer1: 'Email này được gửi tự động từ Manage Timetable.', footer2: '${T.footer2}',
    subject: (t: string, r: string) => `⏰ Nhắc nhở: ${t} — còn ${r}`,
  },
  en: {
    heading: '⏰ Event reminder', sub: 'Manage Timetable — Automatic notification', hello: 'Hello,',
    upcoming: 'You have an upcoming event:', time: 'Time', left: 'In',
    login: 'Sign in to the app to see details or edit the event.',
    footer1: 'This email was sent automatically by Manage Timetable.', footer2: 'You can turn off email notifications in Settings.',
    subject: (t: string, r: string) => `⏰ Reminder: ${t} — in ${r}`,
  },
};

/**
 * Send a reminder email for a schedule event.
 */
export const sendReminderEmail = async (
  to: string,
  eventTitle: string,
  eventTime: string,
  remainingText: string,
  lang: 'vi' | 'en' = 'vi'
): Promise<boolean> => {
  const T = EMAIL_TEXT[lang] || EMAIL_TEXT.vi;
  const transport = getTransporter();
  if (!transport) {
    console.warn('📧 Email not configured — skipping email notification');
    return false;
  }

  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  // Titles can come from users or Google pull — never trust them as HTML (NOT-05)
  const safeTitle = escapeHtml(eventTitle);
  const safeTime = escapeHtml(eventTime);
  const safeRemaining = escapeHtml(remainingText);
  // Subject is plain text; strip line breaks to avoid header injection
  const subjectTitle = String(eventTitle).replace(/[\r\n]+/g, ' ');

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; margin: 0; padding: 0; background: #f5f5f5; }
    .container { max-width: 520px; margin: 24px auto; background: #fff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,0.08); }
    .header { background: linear-gradient(135deg, #1890ff, #722ed1); padding: 24px; color: #fff; }
    .header h1 { margin: 0; font-size: 20px; }
    .header p { margin: 8px 0 0; opacity: 0.9; font-size: 14px; }
    .body { padding: 24px; }
    .event-card { background: #f0f5ff; border-left: 4px solid #1890ff; border-radius: 8px; padding: 16px; margin: 16px 0; }
    .event-title { font-size: 18px; font-weight: 700; color: #1f2937; margin: 0 0 8px; }
    .event-time { font-size: 14px; color: #595959; margin: 4px 0; }
    .countdown { display: inline-block; background: #fff2e8; color: #d4380d; padding: 4px 12px; border-radius: 16px; font-size: 13px; font-weight: 600; margin-top: 8px; }
    .footer { padding: 16px 24px; background: #fafafa; text-align: center; font-size: 12px; color: #8c8c8c; border-top: 1px solid #f0f0f0; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>${T.heading}</h1>
      <p>${T.sub}</p>
    </div>
    <div class="body">
      <p style="color:#595959; margin:0 0 8px;">${T.hello}</p>
      <p style="color:#595959; margin:0 0 16px;">${T.upcoming}</p>
      <div class="event-card">
        <div class="event-title">${safeTitle}</div>
        <div class="event-time">🕐 ${T.time}: <strong>${safeTime}</strong></div>
        <div class="countdown">⏳ ${T.left} ${safeRemaining}</div>
      </div>
      <p style="color:#8c8c8c; font-size:13px; margin-top:16px;">${T.login}</p>
    </div>
    <div class="footer">
      ${T.footer1}<br>
      ${T.footer2}
    </div>
  </div>
</body>
</html>`;

  try {
    await transport.sendMail({
      from: `"Manage Timetable" <${from}>`,
      to,
      subject: T.subject(subjectTitle, remainingText),
      html,
    });
    console.log(`📧 Reminder email sent to ${to} for "${eventTitle}"`);
    return true;
  } catch (error) {
    console.error('📧 Failed to send reminder email:', error);
    return false;
  }
};

const VERIFY_EMAIL_TEXT = {
  vi: {
    subject: 'Xác minh thay đổi địa chỉ email — Manage Timetable',
    heading: 'Xác minh địa chỉ email mới',
    body: 'Bạn vừa yêu cầu đổi địa chỉ email tài khoản sang địa chỉ này. Nhấn vào nút bên dưới để hoàn tất (liên kết có hiệu lực trong 24 giờ):',
    cta: 'Xác minh email',
    ignore: 'Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này.',
  },
  en: {
    subject: 'Verify your new email address — Manage Timetable',
    heading: 'Verify your new email address',
    body: 'You requested to change your account email to this address. Click the button below to confirm (valid for 24 hours):',
    cta: 'Verify email',
    ignore: 'If you did not request this change, you can safely ignore this email.',
  },
};

/** Sends an email-change verification link (AUTH-09). */
export const sendEmailVerification = async (
  to: string,
  verifyUrl: string,
  lang: 'vi' | 'en' = 'vi'
): Promise<boolean> => {
  const transport = getTransporter();
  if (!transport) return false;

  const T = VERIFY_EMAIL_TEXT[lang] || VERIFY_EMAIL_TEXT.vi;
  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  const safeUrl = escapeHtml(verifyUrl);

  const html = `<!DOCTYPE html>
<html><body style="font-family:sans-serif;background:#f5f5f5;padding:24px;">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:24px;">
    <h2 style="margin-top:0;color:#1f2937;">${T.heading}</h2>
    <p style="color:#4b5563;">${T.body}</p>
    <p style="margin:24px 0;"><a href="${safeUrl}" style="background:#1890ff;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;display:inline-block;">${T.cta}</a></p>
    <p style="color:#8c8c8c;font-size:12px;">${T.ignore}</p>
  </div>
</body></html>`;

  try {
    await transport.sendMail({
      from: `"Manage Timetable" <${from}>`,
      to,
      subject: T.subject,
      html,
    });
    return true;
  } catch (error) {
    console.error('📧 Failed to send verification email:', error);
    return false;
  }
};
