import crypto from 'node:crypto';
import { CLASSES, POSITIONS, UNKNOWN } from '../config.js';
import { formatEventTime } from './time.js';

const SYNC_DEBOUNCE_MS = 2500;
const MEMBER_CACHE_TTL_MS = 60_000;

const syncTimers = new Map();
let cachedToken = { value: null, expiresAt: 0 };
let cachedMembers = { key: null, map: new Map(), fetchedAt: 0 };

/**
 * Lấy Spreadsheet ID từ link Google Sheets bất kỳ.
 */
export function extractSpreadsheetId(sheetUrl) {
  const m = /https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(
    String(sheetUrl ?? '').trim(),
  );
  return m ? m[1] : null;
}

/**
 * Làm sạch tên tab Google Sheet (loại bỏ ký tự cấm \ / ? * [ ] :, tối đa 100 ký tự).
 */
export function sanitizeSheetTitle(name, fallback = 'Su kien') {
  const cleaned = String(name ?? '')
    .replace(/[\\/?*[\]:]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return cleaned || fallback;
}

/**
 * Parse mảng các dòng từ sheet Data (bắt đầu từ row 5, tức range A5:E):
 * Cột A: STT | B: Tên Discord | C: Tên Ingame | D: Lưu phái | E: Discord ID
 */
export function parseMemberRows(rows) {
  const map = new Map();
  for (const r of rows ?? []) {
    const discordId = String(r[4] ?? '').trim();
    if (!discordId) continue;
    map.set(discordId, {
      discordName: String(r[1] ?? '').trim(),
      ign: String(r[2] ?? '').trim(),
      className: String(r[3] ?? '').trim(),
    });
  }
  return map;
}

/**
 * Dựng toàn bộ dữ liệu bảng 7 cột để ghi lên tab Google Sheet của một sự kiện:
 * A: STT | B: Discord ID | C: Tên Discord | D: IGN | E: Lưu phái đăng ký | F: Vị trí mong muốn | G: Lưu phái (Data)
 */
export function buildEventSheetValues(event, votes, memberMap, classes = CLASSES) {
  const classByKey = new Map(classes.map((c, idx) => [c.key, { name: c.name, order: idx }]));
  const posByKey = new Map(POSITIONS.map((p) => [p.key, p.label]));
  const joined = votes.filter((v) => v.status === 'join');

  const rows = joined.map((v) => {
    const cls = classByKey.get(v.class_key);
    const className = cls ? cls.name : UNKNOWN.name;
    const order = cls ? cls.order : classes.length;
    const positionLabel = posByKey.get(v.position) ?? '-';
    const member = memberMap.get(v.user_id);
    return {
      order,
      userId: String(v.user_id),
      discordName: v.name,
      ign: member?.ign || '-',
      className,
      positionLabel,
      dataClass: member?.className || '-',
    };
  });

  rows.sort((a, b) => a.order - b.order || a.discordName.localeCompare(b.discordName, 'vi'));

  return [
    [
      event.title,
      event.closed ? 'Đã đóng' : 'Đang mở',
      formatEventTime(event.start_ts),
      event.note ?? '',
    ],
    [],
    [
      'STT',
      'Discord ID',
      'Tên Discord',
      'IGN',
      'Lưu phái đăng ký',
      'Vị trí mong muốn',
      'Lưu phái (Data)',
    ],
    ...rows.map((r, idx) => [
      idx + 1,
      r.userId,
      r.discordName,
      r.ign,
      r.className,
      r.positionLabel,
      r.dataClass,
    ]),
  ];
}

const base64url = (input) =>
  Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

async function getAccessToken(clientEmail, privateKey) {
  if (cachedToken.value && Date.now() < cachedToken.expiresAt) {
    return cachedToken.value;
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64url(
    JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/spreadsheets',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  );
  const unsigned = `${header}.${claim}`;
  const signature = crypto
    .createSign('RSA-SHA256')
    .update(unsigned)
    .sign(privateKey.replace(/\\n/g, '\n'), 'base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
  });
  if (!res.ok) {
    throw new Error(`OAuth token failed (${res.status}): ${await res.text()}`);
  }
  const data = await res.json();
  cachedToken = {
    value: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in ?? 3600) - 60) * 1000,
  };
  return cachedToken.value;
}

async function sheetsApi(token, path, options = {}) {
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  if (!res.ok) {
    throw new Error(`Sheets API ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

async function getMemberMap(token, spreadsheetId, dataTab) {
  const cacheKey = `${spreadsheetId}:${dataTab}`;
  if (cachedMembers.key === cacheKey && Date.now() - cachedMembers.fetchedAt < MEMBER_CACHE_TTL_MS) {
    return cachedMembers.map;
  }

  try {
    const range = encodeURIComponent(`'${dataTab}'!A5:E`);
    const data = await sheetsApi(token, `/${spreadsheetId}/values/${range}`);
    const map = parseMemberRows(data.values);
    cachedMembers = { key: cacheKey, map, fetchedAt: Date.now() };
    return map;
  } catch (err) {
    console.warn(`[sheets] Không đọc được tab "${dataTab}": ${err.message}`);
    return cachedMembers.map;
  }
}

async function ensureSheetExists(token, spreadsheetId, tabTitle) {
  const meta = await sheetsApi(
    token,
    `/${spreadsheetId}?fields=sheets.properties(sheetId,title)`,
  );
  const exists = (meta.sheets ?? []).some((s) => s.properties?.title === tabTitle);
  if (exists) return;

  await sheetsApi(token, `/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({
      requests: [{ addSheet: { properties: { title: tabTitle } } }],
    }),
  });
}

export function resolveSheetTitle(event) {
  let title;
  if (event.sheet_name) title = sanitizeSheetTitle(event.sheet_name);
  else if (event.event_type === 'bang-chien') {
    title = sanitizeSheetTitle(process.env.SHEET_BANG_CHIEN, 'Bang Chiến');
  } else if (event.event_type === 'scrim') {
    title = sanitizeSheetTitle(process.env.SHEET_SCRIM, 'Scrim 60v60');
  } else {
    title = sanitizeSheetTitle(`#${event.id} ${event.title}`);
  }

  const dataTab = sanitizeSheetTitle(process.env.SHEET_DATA, 'Data');
  if (title.toLowerCase() === dataTab.toLowerCase()) {
    return sanitizeSheetTitle(`#${event.id} ${title}`);
  }
  return title;
}

export function hasGoogleSheetConfig() {
  return Boolean(
    process.env.GOOGLE_CLIENT_EMAIL?.trim() &&
      process.env.GOOGLE_PRIVATE_KEY?.trim() &&
      process.env.GOOGLE_SHEET_URL?.trim(),
  );
}

export function hasFreshMemberCache() {
  const sheetUrl = process.env.GOOGLE_SHEET_URL?.trim();
  const spreadsheetId = extractSpreadsheetId(sheetUrl);
  if (!spreadsheetId) return false;
  const dataTab = sanitizeSheetTitle(process.env.SHEET_DATA, 'Data');
  const cacheKey = `${spreadsheetId}:${dataTab}`;
  return cachedMembers.key === cacheKey && Date.now() - cachedMembers.fetchedAt < MEMBER_CACHE_TTL_MS;
}

/**
 * Lấy danh sách member từ tab Data trên Google Sheet (có cache 60 giây).
 */
export async function fetchMemberMap() {
  if (!hasGoogleSheetConfig()) return new Map();
  const spreadsheetId = extractSpreadsheetId(process.env.GOOGLE_SHEET_URL);
  if (!spreadsheetId) return new Map();

  const dataTab = sanitizeSheetTitle(process.env.SHEET_DATA, 'Data');
  try {
    const token = await getAccessToken(
      process.env.GOOGLE_CLIENT_EMAIL.trim(),
      process.env.GOOGLE_PRIVATE_KEY.trim(),
    );
    return await getMemberMap(token, spreadsheetId, dataTab);
  } catch (err) {
    console.warn(`[sheets] Không lấy được danh sách member: ${err.message}`);
    return cachedMembers.map;
  }
}

export async function syncEventToSheet(db, eventId) {
  const clientEmail = process.env.GOOGLE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.GOOGLE_PRIVATE_KEY?.trim();
  const sheetUrl = process.env.GOOGLE_SHEET_URL?.trim();
  if (!clientEmail || !privateKey || !sheetUrl) return;

  const spreadsheetId = extractSpreadsheetId(sheetUrl);
  if (!spreadsheetId) {
    console.warn('[sheets] GOOGLE_SHEET_URL không hợp lệ.');
    return;
  }

  const event = db.getEvent(eventId);
  if (!event) return;

  const dataTab = sanitizeSheetTitle(process.env.SHEET_DATA, 'Data');
  const tabTitle = resolveSheetTitle(event);
  if (tabTitle.toLowerCase() === dataTab.toLowerCase()) {
    console.warn(`[sheets] Từ chối ghi đè lên tab "${dataTab}".`);
    return;
  }

  const token = await getAccessToken(clientEmail, privateKey);
  const votes = db.getVotes(eventId);
  const memberMap = await getMemberMap(token, spreadsheetId, dataTab);
  const values = buildEventSheetValues(event, votes, memberMap);

  await ensureSheetExists(token, spreadsheetId, tabTitle);

  const rangeClear = encodeURIComponent(`'${tabTitle}'!A1:G1000`);
  await sheetsApi(token, `/${spreadsheetId}/values/${rangeClear}:clear`, {
    method: 'POST',
    body: '{}',
  });

  const rangeWrite = encodeURIComponent(`'${tabTitle}'!A1`);
  await sheetsApi(token, `/${spreadsheetId}/values/${rangeWrite}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({ values }),
  });
}

/**
 * Hẹn đồng bộ lên Google Sheet sau 2.5 giây (debounce).
 * Nhiều người bấm vote liên tiếp trong vài giây sẽ được gom thành 1 lần ghi duy nhất.
 */
export function scheduleSheetSync(db, eventId) {
  if (
    !process.env.GOOGLE_CLIENT_EMAIL?.trim() ||
    !process.env.GOOGLE_PRIVATE_KEY?.trim() ||
    !process.env.GOOGLE_SHEET_URL?.trim()
  ) {
    return;
  }
  const prev = syncTimers.get(eventId);
  if (prev) clearTimeout(prev);

  const timer = setTimeout(async () => {
    syncTimers.delete(eventId);
    try {
      await syncEventToSheet(db, eventId);
    } catch (err) {
      console.error(`[sheets] Lỗi đồng bộ sự kiện #${eventId}:`, err.message);
    }
  }, SYNC_DEBOUNCE_MS);
  timer.unref();
  syncTimers.set(eventId, timer);
}
