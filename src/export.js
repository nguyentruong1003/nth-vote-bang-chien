import { CLASSES, POSITIONS, UNKNOWN } from '../config.js';

/**
 * Chuyển link Google Sheets bất kỳ (edit, sharing, pub, export) sang link tải CSV.
 */
export function toCsvUrl(sheetUrl) {
  const raw = String(sheetUrl ?? '').trim();
  if (!raw) return null;
  if (raw.includes('output=csv') || raw.includes('format=csv')) return raw;

  const match = /https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(raw);
  if (!match) return raw;

  const id = match[1];
  const gidMatch = /[?&#]gid=(\d+)/.exec(raw);
  const gid = gidMatch ? `&gid=${gidMatch[1]}` : '';
  return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv${gid}`;
}

/**
 * Parse chuỗi CSV chuẩn RFC 4180 thành mảng các dòng (mỗi dòng là mảng các ô).
 */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const s = String(text ?? '').replace(/^\uFEFF/, '');

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/**
 * Đọc dữ liệu member từ Google Sheet CSV:
 * Row 4 là header, dữ liệu từ row 5 trở đi.
 * Cột A: STT | B: Tên Discord | C: Tên Ingame | D: Lưu phái | E: Discord ID
 */
export function parseMemberSheet(csvText) {
  const rows = parseCsv(csvText);
  const map = new Map();
  for (let i = 4; i < rows.length; i++) {
    const r = rows[i];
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

export async function fetchMemberSheet(sheetUrl) {
  const url = toCsvUrl(sheetUrl);
  if (!url) return { map: new Map(), error: 'Chưa cấu hình MEMBER_SHEET_URL trong .env' };
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (text.trimStart().startsWith('<!DOCTYPE') || text.trimStart().startsWith('<html')) {
      throw new Error('Sheet chưa bật quyền chia sẻ công khai (Anyone with the link can view)');
    }
    return { map: parseMemberSheet(text), error: null };
  } catch (err) {
    return { map: new Map(), error: err.message };
  }
}

const norm = (s) => String(s ?? '').trim().toLowerCase().normalize('NFC');

const csvCell = (val) => {
  const s = String(val ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * Tạo nội dung file CSV (UTF-8 BOM) cho danh sách người Tham gia của sự kiện.
 * 6 cột: STT | Tên Discord | IGN | Lưu phái đăng ký | Vị trí mong muốn | Lưu phái khớp
 */
export function buildEventCsv(votes, memberMap, classes = CLASSES) {
  const classByKey = new Map(classes.map((c, idx) => [c.key, { name: c.name, order: idx }]));
  const posByKey = new Map(POSITIONS.map((p) => [p.key, p.label]));
  const joined = votes.filter((v) => v.status === 'join');

  const rows = joined.map((v) => {
    const cls = classByKey.get(v.class_key);
    const className = cls ? cls.name : UNKNOWN.name;
    const order = cls ? cls.order : classes.length;
    const positionLabel = posByKey.get(v.position) ?? '-';
    const member = memberMap.get(v.user_id);
    let ign = '-';
    let matchFlag = '-';
    if (member) {
      ign = member.ign;
      const isMatch = cls && member.className && norm(className) === norm(member.className);
      matchFlag = isMatch ? '' : 'Không';
    }
    return {
      order,
      discordName: v.name,
      ign,
      className,
      positionLabel,
      matchFlag,
    };
  });

  rows.sort((a, b) => a.order - b.order || a.discordName.localeCompare(b.discordName, 'vi'));

  const header = ['STT', 'Tên Discord', 'IGN', 'Lưu phái đăng ký', 'Vị trí mong muốn', 'Lưu phái khớp'];
  const lines = [
    header.map(csvCell).join(','),
    ...rows.map((r, idx) =>
      [idx + 1, r.discordName, r.ign, r.className, r.positionLabel, r.matchFlag]
        .map(csvCell)
        .join(','),
    ),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}
