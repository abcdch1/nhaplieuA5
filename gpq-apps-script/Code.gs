const DATA_TAB = 'GPQ_DATA';
const HISTORY_TAB = 'GPQ_HISTORY';
const DATA_HEADERS = [
  'ID', 'STT_JSON', 'FIELDS_JSON', 'NOTE_JSON',
  'CREATED_AT', 'CREATED_BY', 'UPDATED_AT', 'UPDATED_BY',
  'VERSION', 'DELETED_AT', 'DELETED_BY',
];
const HISTORY_HEADERS = ['TIMESTAMP', 'ACTION', 'RECORD_ID', 'CASE_CODE_JSON', 'USER_EMAIL', 'CHANGES_JSON'];
// Số cột của phiên bản đầu tiên. Sheet tạo bằng bản cũ được tự thêm các cột phía sau.
const DATA_LEGACY_COLUMNS = 8;
const HISTORY_LEGACY_COLUMNS = 5;
const C = {
  ID: 0, STT: 1, FIELDS: 2, NOTE: 3, CREATED_AT: 4, CREATED_BY: 5,
  UPDATED_AT: 6, UPDATED_BY: 7, VERSION: 8, DELETED_AT: 9, DELETED_BY: 10,
};
const MAX_IMPORT_BATCH = 50;
const MAX_CELL_CHARS = 49000;

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Phiếu thu thập số liệu GPQ')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function getCurrentUser() {
  return getUserEmail_();
}

function initializeSheet() {
  const user = getUserEmail_();
  getDataSheet_();
  getHistorySheet_();
  return 'Đã khởi tạo / nâng cấp Google Sheet cho ' + user;
}

function listCases() {
  getUserEmail_();
  const cases = [];
  const warnings = [];
  readRows_(getDataSheet_(), DATA_HEADERS.length).forEach((row, i) => {
    if (!row[C.ID] || row[C.DELETED_AT]) return;
    try {
      cases.push(toRecord_(row));
    } catch (error) {
      warnings.push('Dòng ' + (i + 2) + ' (ID ' + row[C.ID] + '): ' + error.message +
        ' Dòng này đang bị ẩn; hãy báo quản trị viên sửa trong Google Sheet.');
    }
  });
  return { cases, warnings };
}

function saveCase(payload) {
  const user = getUserEmail_();
  const input = normalizePayload_(payload);
  const id = typeof payload.id === 'string' ? payload.id : '';
  const autoCode = payload.autoCode === true;

  return withLock_(() => {
    const sheet = getDataSheet_();
    const rows = readRows_(sheet, DATA_HEADERS.length);
    const index = id ? rows.findIndex(row => String(row[C.ID]) === id) : -1;
    if (id && (index < 0 || rows[index][C.DELETED_AT])) {
      throw new Error('Ca này đã bị xóa hoặc không còn tồn tại. Hãy tải lại trang.');
    }
    const old = index >= 0 ? rows[index] : null;
    if (old && versionOf_(old) !== Number(payload.version || 0)) {
      throw new Error('Ca này vừa được người khác cập nhật. Tải lại trang để xem thay đổi mới nhất.');
    }

    let code = input.f['0_0'];
    if (isCodeTaken_(rows, code, index, false) || (!old && autoCode && isCodeTaken_(rows, code, -1, true))) {
      // Mã tự gợi ý bị người khác dùng trước: máy chủ cấp mã kế tiếp, không dùng lại mã của ca đã xóa.
      if (!old && autoCode) code = nextCode_(rows);
      else throw new Error('Mã hồ sơ này đã được sử dụng.');
      input.f['0_0'] = code;
    }

    const before = old ? toRecord_(old) : null;
    const now = Date.now();
    const createdAt = old ? (toMillis_(old[C.CREATED_AT]) || now) : now;
    const saved = {
      id: id || Utilities.getUuid(),
      stt: input.stt,
      f: input.f,
      note: input.note,
      createdAt: new Date(createdAt).toISOString(),
      createdBy: old ? String(old[C.CREATED_BY] || '') : user,
      updatedAt: new Date(now).toISOString(),
      updatedBy: user,
      version: old ? versionOf_(old) + 1 : 1,
    };
    const values = recordToRow_(saved, createdAt, now);
    if (old) sheet.getRange(index + 2, 1, 1, DATA_HEADERS.length).setValues([values]);
    else sheet.appendRow(values);
    appendHistory_([[
      new Date(now), old ? 'CẬP NHẬT' : 'TẠO MỚI', saved.id, JSON.stringify(code), user,
      changesCell_(diff_(before, saved)),
    ]]);
    return saved;
  });
}

function deleteCase(id, expectedVersion) {
  const user = getUserEmail_();
  if (typeof id !== 'string' || !id) throw new Error('Mã ca không hợp lệ.');

  return withLock_(() => {
    const sheet = getDataSheet_();
    const rows = readRows_(sheet, DATA_HEADERS.length);
    const index = rows.findIndex(row => String(row[C.ID]) === id);
    if (index < 0 || rows[index][C.DELETED_AT]) {
      throw new Error('Ca này đã bị xóa hoặc không còn tồn tại. Hãy tải lại trang.');
    }
    const row = rows[index];
    if (versionOf_(row) !== Number(expectedVersion || 0)) {
      throw new Error('Ca này vừa được cập nhật. Tải lại trang trước khi xóa.');
    }
    let before = null;
    try { before = toRecord_(row); } catch (error) { before = null; }

    // Xóa mềm: giữ nguyên dòng dữ liệu, chỉ đánh dấu đã xóa để có thể khôi phục trong Sheet.
    const now = new Date();
    sheet.getRange(index + 2, C.UPDATED_AT + 1, 1, 5)
      .setValues([[now, user, versionOf_(row) + 1, now, user]]);
    appendHistory_([[
      now, 'XÓA', id, JSON.stringify(caseCode_(row)), user, changesCell_(diff_(before, null)),
    ]]);
  });
}

// Nhập các ca từ file "Sao lưu JSON" của bản chạy trong trình duyệt (lưu localStorage).
function importCases(items) {
  const user = getUserEmail_();
  if (!Array.isArray(items) || !items.length || items.length > MAX_IMPORT_BATCH) {
    throw new Error('Mỗi lần nhập từ 1 đến ' + MAX_IMPORT_BATCH + ' ca.');
  }

  return withLock_(() => {
    const sheet = getDataSheet_();
    const rows = readRows_(sheet, DATA_HEADERS.length);
    const taken = new Set(rows.filter(row => row[C.ID] && !row[C.DELETED_AT])
      .map(row => caseCode_(row).toLowerCase()).filter(Boolean));
    const now = Date.now();
    const dataRows = [];
    const historyRows = [];
    const imported = [];
    const skipped = [];

    items.forEach((item, i) => {
      const label = item && item.f && typeof item.f['0_0'] === 'string' && item.f['0_0'].trim()
        ? item.f['0_0'].trim() : '#' + (i + 1);
      try {
        const input = normalizePayload_(item);
        const code = input.f['0_0'];
        if (taken.has(code.toLowerCase())) {
          skipped.push({ code, reason: 'Mã đã có trong Google Sheet.' });
          return;
        }
        taken.add(code.toLowerCase());
        const record = {
          id: Utilities.getUuid(), stt: input.stt, f: input.f, note: input.note,
          createdBy: user, updatedBy: user, version: 1,
        };
        dataRows.push(recordToRow_(record, now, now));
        historyRows.push([
          new Date(now), 'NHẬP TỪ BẢN CŨ', record.id, JSON.stringify(code), user,
          changesCell_(diff_(null, record)),
        ]);
        imported.push(code);
      } catch (error) {
        skipped.push({ code: label, reason: error.message });
      }
    });

    if (dataRows.length) {
      sheet.getRange(sheet.getLastRow() + 1, 1, dataRows.length, DATA_HEADERS.length).setValues(dataRows);
      appendHistory_(historyRows);
    }
    return { imported, skipped };
  });
}

function listHistory() {
  getUserEmail_();
  return readRows_(getHistorySheet_(), HISTORY_HEADERS.length)
    .slice(-500)
    .reverse()
    .map(row => {
      let caseCode = '';
      let changes = null;
      try { caseCode = parseJson_(row[3], ''); } catch (error) { caseCode = String(row[3] || ''); }
      try { changes = parseJson_(row[5], null); } catch (error) { changes = null; }
      return {
        timestamp: timestampIso_(row[0]),
        action: String(row[1] || ''),
        caseCode: String(caseCode || ''),
        user: String(row[4] || ''),
        changes,
      };
    });
}

function normalizePayload_(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      !payload.f || typeof payload.f !== 'object' || Array.isArray(payload.f)) {
    throw new Error('Dữ liệu ca không hợp lệ.');
  }
  const f = {};
  Object.keys(payload.f).forEach(key => {
    if (!/^\d{1,2}_\d{1,2}b?$/.test(key)) throw new Error('Mã trường không hợp lệ: ' + key + '.');
    const value = payload.f[key];
    if (value === null || value === undefined) return;
    if (typeof value === 'string') {
      if (value.length > 5000) throw new Error('Trường ' + key + ' dài quá 5.000 ký tự.');
      if (value.trim()) f[key] = value;
      return;
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      f[key] = String(value);
      return;
    }
    if (Array.isArray(value) && value.every(x => Number.isInteger(x) && x >= 0 && x < 100)) {
      if (value.length) f[key] = Array.from(new Set(value)).sort((a, b) => a - b);
      return;
    }
    throw new Error('Giá trị không hợp lệ ở trường ' + key + '.');
  });

  const code = f['0_0'];
  if (typeof code !== 'string' || !code.trim() || code.trim().length > 100) {
    throw new Error('Nhập mã hồ sơ (tối đa 100 ký tự) trước khi lưu.');
  }
  f['0_0'] = code.trim();
  if (JSON.stringify(f).length > 40000) throw new Error('Dữ liệu ca vượt quá giới hạn lưu.');

  const note = payload.note === null || payload.note === undefined ? '' : payload.note;
  if (typeof note !== 'string' || note.length > 20000) {
    throw new Error('Ghi chú vượt quá giới hạn 20.000 ký tự.');
  }

  const stt = payload.stt === null || payload.stt === undefined ? '' : payload.stt;
  const sttOk = typeof stt === 'number' ? Number.isFinite(stt) : typeof stt === 'string' && stt.length <= 50;
  if (!sttOk) throw new Error('STT không hợp lệ.');

  return { f, note, stt };
}

function toRecord_(row) {
  const f = parseJson_(row[C.FIELDS], {});
  if (!f || typeof f !== 'object' || Array.isArray(f)) {
    throw new Error('Ô FIELDS_JSON không đúng định dạng.');
  }
  const note = parseJson_(row[C.NOTE], '');
  return {
    id: String(row[C.ID]),
    stt: parseJson_(row[C.STT], ''),
    f,
    note: typeof note === 'string' ? note : String(note || ''),
    createdAt: timestampIso_(row[C.CREATED_AT]),
    createdBy: String(row[C.CREATED_BY] || ''),
    updatedAt: timestampIso_(row[C.UPDATED_AT]),
    updatedBy: String(row[C.UPDATED_BY] || ''),
    version: versionOf_(row),
  };
}

function recordToRow_(record, createdAtMs, updatedAtMs) {
  return [
    record.id,
    JSON.stringify(record.stt),
    JSON.stringify(record.f),
    JSON.stringify(record.note),
    new Date(createdAtMs),
    record.createdBy,
    new Date(updatedAtMs),
    record.updatedBy,
    record.version,
    '',
    '',
  ];
}

function versionOf_(row) {
  const version = Number(row[C.VERSION]);
  return Number.isFinite(version) && version > 0 ? version : 0;
}

function caseCode_(row) {
  try {
    const f = parseJson_(row[C.FIELDS], {});
    return f && typeof f['0_0'] === 'string' ? f['0_0'].trim() : '';
  } catch (error) {
    return '';
  }
}

function isCodeTaken_(rows, code, skipIndex, includeDeleted) {
  const target = code.toLowerCase();
  return rows.some((row, index) => index !== skipIndex && row[C.ID] &&
    (includeDeleted || !row[C.DELETED_AT]) && caseCode_(row).toLowerCase() === target);
}

function nextCode_(rows) {
  const max = rows.reduce((m, row) => {
    const match = /^GPQ0*(\d+)$/i.exec(caseCode_(row));
    return match ? Math.max(m, Number(match[1])) : m;
  }, 0);
  return 'GPQ' + String(max + 1).padStart(4, '0');
}

function diff_(before, after) {
  const empty = { f: {}, note: '', stt: '' };
  const a = before || empty;
  const b = after || empty;
  const changes = {};
  Object.keys(Object.assign({}, a.f, b.f)).forEach(key => {
    const x = a.f[key] === undefined ? null : a.f[key];
    const y = b.f[key] === undefined ? null : b.f[key];
    if (JSON.stringify(x) !== JSON.stringify(y)) changes[key] = [x, y];
  });
  if ((a.note || '') !== (b.note || '')) changes.__note = [a.note || '', b.note || ''];
  if (JSON.stringify(a.stt === undefined ? '' : a.stt) !== JSON.stringify(b.stt === undefined ? '' : b.stt)) {
    changes.__stt = [a.stt, b.stt];
  }
  return changes;
}

function changesCell_(changes) {
  let text = JSON.stringify(changes);
  if (text.length <= MAX_CELL_CHARS) return text;
  if (changes.__note) {
    const shorter = Object.assign({}, changes, {
      __note: changes.__note.map(n => '(ghi chú ' + n.length + ' ký tự, quá dài để lưu trong nhật ký)'),
    });
    text = JSON.stringify(shorter);
    if (text.length <= MAX_CELL_CHARS) return text;
  }
  return JSON.stringify({ __truncated: Object.keys(changes) });
}

function getUserEmail_() {
  const email = Session.getActiveUser().getEmail().trim().toLowerCase();
  if (!email) {
    throw new Error('Không xác định được tài khoản Google. Hãy đăng nhập lại bằng Gmail được cấp quyền.');
  }
  return email;
}

function getDataSheet_() {
  return getSheet_(DATA_TAB, DATA_HEADERS, DATA_LEGACY_COLUMNS);
}

function getHistorySheet_() {
  return getSheet_(HISTORY_TAB, HISTORY_HEADERS, HISTORY_LEGACY_COLUMNS);
}

function getSheet_(name, headers, legacyColumns) {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!spreadsheetId) {
    throw new Error('Chưa cấu hình SPREADSHEET_ID trong Script Properties.');
  }
  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet) sheet = spreadsheet.insertSheet(name);

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    return sheet;
  }
  const width = Math.max(headers.length, sheet.getLastColumn());
  const actual = sheet.getRange(1, 1, 1, width).getDisplayValues()[0];
  let needsUpgrade = false;
  headers.forEach((header, i) => {
    if (actual[i] === header) return;
    if (i >= legacyColumns && actual[i] === '') {
      needsUpgrade = true;
      return;
    }
    throw new Error('Tiêu đề tab ' + name + ' không đúng định dạng (cột ' + (i + 1) + ' phải là ' +
      header + '). Không tự ý đổi tên, xóa hoặc chèn cột.');
  });
  // Sheet tạo bằng phiên bản cũ: thêm tiêu đề cho các cột mới, dữ liệu cũ giữ nguyên.
  if (needsUpgrade) sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  return sheet;
}

function readRows_(sheet, width) {
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues();
}

function appendHistory_(rows) {
  const sheet = getHistorySheet_();
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, HISTORY_HEADERS.length).setValues(rows);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Dữ liệu đang được cập nhật. Hãy thử lại.');
  try {
    const result = fn();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

function toMillis_(value) {
  const ms = value instanceof Date ? value.getTime() : Number(value);
  return Number.isFinite(ms) ? ms : 0;
}

function timestampIso_(value) {
  if (value === '' || value === null || value === undefined) return '';
  const ms = toMillis_(value);
  return ms ? new Date(ms).toISOString() : '';
}

function parseJson_(value, fallback) {
  // Google Sheets tự đổi chuỗi JSON dạng số (vd STT "218") thành số.
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value !== 'string' || !value) return fallback;
  try {
    return JSON.parse(value);
  } catch (error) {
    throw new Error('Ô dữ liệu JSON không đúng định dạng.');
  }
}
