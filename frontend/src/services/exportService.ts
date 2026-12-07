import api from './api';
import { ScheduleEvent } from './scheduleService';
import type jsPDFType from 'jspdf';
import dayjs from 'dayjs';
import i18n from '../i18n';

// OPS-21: jspdf / xlsx / papaparse are only downloaded when the user exports

const isOffline = (): boolean => {
  return localStorage.getItem('offlineMode') === 'true';
};

/** Triggers a download and frees the object URL afterwards (INT-06). */
export const downloadBlob = (blob: Blob, filename: string) => {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => window.URL.revokeObjectURL(url), 0);
};

/** RFC 5545 TEXT escaping: backslash, comma, semicolon, newline (INT-06). */
export const escapeIcsText = (text: string): string =>
  String(text ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');

const pad = (n: number) => String(n).padStart(2, '0');
/** 20261116T003000Z — always UTC, whatever the browser timezone (INT-05). */
const icsUtc = (iso: string) => {
  const d = new Date(iso);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
};
/** 20261116 — local calendar day, for all-day events. */
const icsDate = (d: dayjs.Dayjs) => d.format('YYYYMMDD');

/** Folds lines longer than 75 octets-ish (RFC 5545 §3.1). */
const foldLine = (line: string): string => {
  if (line.length <= 74) return line;
  const parts: string[] = [];
  for (let i = 0; i < line.length; i += 73) parts.push((i ? ' ' : '') + line.slice(i, i + 73));
  return parts.join('\r\n');
};

/** Builds an .ics document from already-loaded events (offline export). */
export const buildOfflineIcs = (schedules: ScheduleEvent[]): string => {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Timetable Management//VN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  const stamp = icsUtc(new Date().toISOString());

  schedules.forEach((s) => {
    lines.push('BEGIN:VEVENT', `UID:${s._id}@manage-timetable`, `DTSTAMP:${stamp}`);
    if (s.isAllDay) {
      lines.push(`DTSTART;VALUE=DATE:${icsDate(dayjs(s.startTime))}`);
      // DTEND is exclusive for all-day events
      lines.push(`DTEND;VALUE=DATE:${icsDate(dayjs(s.endTime).add(1, 'day'))}`);
    } else {
      lines.push(`DTSTART:${icsUtc(s.startTime)}`, `DTEND:${icsUtc(s.endTime)}`);
    }
    lines.push(`SUMMARY:${escapeIcsText(s.title)}`);
    if (s.description) lines.push(`DESCRIPTION:${escapeIcsText(s.description)}`);
    if (s.category) lines.push(`CATEGORIES:${escapeIcsText(s.category)}`);
    lines.push('END:VEVENT');
  });

  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
};

/**
 * Downloads the user's calendar as .ics. With a range, the server only includes events
 * (series kept as RRULE) that touch it (INT-08).
 */
export const downloadIcsFile = async (range?: { start: string; end: string }): Promise<void> => {
  if (isOffline()) {
    const rawData = localStorage.getItem('schedules_data');
    let schedules: ScheduleEvent[] = rawData ? JSON.parse(rawData) : [];
    if (range) {
      schedules = schedules.filter((s) => s.startTime < range.end && s.endTime > range.start);
    }
    downloadBlob(new Blob([buildOfflineIcs(schedules)], { type: 'text/calendar;charset=utf-8' }), 'timetable.ics');
    return;
  }

  const response = await api.get('/schedules/export/ics', {
    responseType: 'blob',
    params: range ? { start: range.start, end: range.end } : undefined,
  });
  downloadBlob(new Blob([response.data], { type: 'text/calendar' }), 'timetable.ics');
};

/**
 * Loads a font file from the given URL and returns its Base64 string.
 */
const loadFontAsBase64 = async (url: string): Promise<string> => {
  const response = await fetch(url);
  const arrayBuffer = await response.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
};

// Cache loaded fonts to avoid re-fetching
let fontCache: { regular?: string; bold?: string } = {};

const ensureFontsLoaded = async (): Promise<{ regular: string; bold: string }> => {
  if (fontCache.regular && fontCache.bold) {
    return fontCache as { regular: string; bold: string };
  }
  const [regular, bold] = await Promise.all([
    loadFontAsBase64('/fonts/Roboto-Regular.ttf'),
    loadFontAsBase64('/fonts/Roboto-Bold.ttf'),
  ]);
  fontCache = { regular, bold };
  return { regular, bold };
};

const registerFonts = (doc: jsPDFType, fonts: { regular: string; bold: string }) => {
  doc.addFileToVFS('Roboto-Regular.ttf', fonts.regular);
  doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
  doc.addFileToVFS('Roboto-Bold.ttf', fonts.bold);
  doc.addFont('Roboto-Bold.ttf', 'Roboto', 'bold');
};

export const downloadPdfReport = async (
  schedules: ScheduleEvent[],
  docTitle: string = i18n.t('exportData.pdfTitle')
): Promise<void> => {
  // Load Vietnamese-compatible fonts
  const [fonts, { default: jsPDF }] = await Promise.all([ensureFontsLoaded(), import('jspdf')]);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  // Register Roboto fonts for Vietnamese Unicode support
  registerFonts(doc, fonts);

  // Title Header
  doc.setFont('Roboto', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(24, 144, 255); // #1890ff
  doc.text(docTitle, 14, 20);

  doc.setFont('Roboto', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(100, 100, 100);
  doc.text(i18n.t('exportData.pdfExportedAt', { date: dayjs().format('DD/MM/YYYY HH:mm') }), 14, 27);
  doc.text(i18n.t('exportData.pdfTotalEvents', { count: schedules.length }), 14, 32);

  doc.setLineWidth(0.5);
  doc.setDrawColor(220, 220, 220);
  doc.line(14, 36, 196, 36);

  let y = 44;

  const priorityMap: Record<string, string> = {
    high: i18n.t('calendar.priorityHigh'),
    medium: i18n.t('calendar.priorityMedium'),
    low: i18n.t('calendar.priorityLow'),
  };

  schedules.forEach((item, index) => {
    if (y > 270) {
      doc.addPage();
      y = 20;
    }

    doc.setFont('Roboto', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(30, 30, 30);
    const titleText = `${index + 1}. ${item.title}`;
    doc.text(titleText, 14, y);

    doc.setFont('Roboto', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(120, 120, 120);
    const timeRange = `${dayjs(item.startTime).format('HH:mm DD/MM/YYYY')} - ${dayjs(item.endTime).format('HH:mm DD/MM/YYYY')}`;
    doc.text(`${i18n.t('calendar.time')} ${timeRange}`, 14, y + 5);

    const priorityText = priorityMap[item.priority || 'medium'] || priorityMap.medium;
    const meta = `${i18n.t('calendar.category')} ${item.category || 'N/A'} | ${i18n.t('calendar.priority')} ${priorityText}${item.tags && item.tags.length ? ' | Tags: ' + item.tags.join(', ') : ''}`;
    doc.text(meta, 14, y + 10);

    if (item.description) {
      doc.setTextColor(80, 80, 80);
      doc.text(`${i18n.t('calendar.notes')} ${item.description.substring(0, 80)}`, 14, y + 15);
      y += 22;
    } else {
      y += 17;
    }

    doc.setLineWidth(0.2);
    doc.setDrawColor(240, 240, 240);
    doc.line(14, y - 2, 196, y - 2);
  });

  doc.save('timetable-report.pdf');
};

const mapSchedulesToExportRows = (schedules: ScheduleEvent[]) => {
  return schedules.map((item, index) => ({
    [i18n.t('exportData.colNo')]: index + 1,
    [i18n.t('exportData.colTitle')]: item.title,
    [i18n.t('exportData.colNotes')]: item.description || '',
    [i18n.t('icsImport.colStart')]: dayjs(item.startTime).format('HH:mm DD/MM/YYYY'),
    [i18n.t('icsImport.colEnd')]: dayjs(item.endTime).format('HH:mm DD/MM/YYYY'),
    [i18n.t('icsImport.colCategory')]: item.category || 'N/A',
    [i18n.t('exportData.colPriority')]:
      item.priority === 'high'
        ? i18n.t('calendar.priorityHigh')
        : item.priority === 'low'
        ? i18n.t('calendar.priorityLow')
        : i18n.t('calendar.priorityMedium'),
    [i18n.t('exportData.colTags')]: (item.tags || []).join(', '),
    [i18n.t('exportData.colCreator')]: item.createdBy?.username || 'N/A',
  }));
};

export const downloadExcelReport = async (schedules: ScheduleEvent[], filename: string = 'timetable-export.xlsx'): Promise<void> => {
  const XLSX = await import('xlsx');
  const rows = mapSchedulesToExportRows(schedules);
  const worksheet = XLSX.utils.json_to_sheet(rows);

  // Set column widths for clean readability
  worksheet['!cols'] = [
    { wch: 6 },  // No.
    { wch: 30 }, // Title
    { wch: 40 }, // Notes
    { wch: 20 }, // Start
    { wch: 20 }, // End
    { wch: 15 }, // Category
    { wch: 12 }, // Priority
    { wch: 20 }, // Tags
    { wch: 15 }, // Creator
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, i18n.t('exportData.sheetName'));
  XLSX.writeFile(workbook, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
};

export const downloadCsvReport = async (schedules: ScheduleEvent[], filename: string = 'timetable-export.csv'): Promise<void> => {
  const { default: Papa } = await import('papaparse');
  const rows = mapSchedulesToExportRows(schedules);
  const csvText = Papa.unparse(rows);

  // Prepend UTF-8 BOM for proper Vietnamese character encoding in Microsoft Excel
  const blob = new Blob(['\uFEFF' + csvText], { type: 'text/csv;charset=utf-8;' });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  link.remove();
};
