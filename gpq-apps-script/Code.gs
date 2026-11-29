const DATA_HEADERS = [
  'ID', 'STT_JSON', 'FIELDS_JSON', 'NOTE_JSON',
  'CREATED_AT', 'CREATED_BY', 'UPDATED_AT', 'UPDATED_BY',
];
const HISTORY_HEADERS = ['TIMESTAMP', 'ACTION', 'RECORD_ID', 'CASE_CODE_JSON', 'USER_EMAIL'];
const DATA_TAB = 'GPQ_DATA';
const HISTORY_TAB = 'GPQ_HISTORY';

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Phiếu thu thập số liệu GPQ');
}

function getCurrentUser() {
  return getUserEmail_();
}

function initializeSheet() {
  const user = getUserEmail_();
  getSheet_(DATA_TAB, DATA_HEADERS);
  getSheet_(HISTORY_TAB, HISTORY_HEADERS);
  return 'Đã khởi tạo Google Sheet cho ' + user;
}

function listCases() {
  getUserEmail_();
  const sheet = getSheet_(DATA_TAB, DATA_HEADERS);
  if (sheet.getLastRow() < 2) return [];

  return sheet.getRange(2, 1, sheet.getLastRow() - 1, DATA_HEADERS.length)
    .getValues()
    .filter(row => row[0])
    .map(row => ({
      id: String(row[0]),
      stt: parseJson_(row[1], ''),
      f: parseJson_(row[2], {}),
      note: parseJson_(row[3], ''),
      createdAt: timestampIso_(row[4]),
      createdBy: String(row[5] || ''),
      updatedAt: timestampIso_(row[6]),
      updatedBy: String(row[7] || ''),
    }));
}

function saveCase(payload) {
  const user = getUserEmail_();
  validatePayload_(payload);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Dữ liệu đang được cập nhật. Hãy thử lại.');

  try {
    const sheet = getSheet_(DATA_TAB, DATA_HEADERS);
    const rows = sheet.getLastRow() < 2
      ? []
      : sheet.getRange(2, 1, sheet.getLastRow() - 1, DATA_HEADERS.length).getValues();
    const id = String(payload.id || '');
    const rowIndex = id ? rows.findIndex(row => String(row[0]) === id) : -1;
    if (id && rowIndex < 0) throw new Error('Ca này đã bị xóa hoặc không còn tồn tại. Hãy tải lại trang.');

    const code = String(payload.f['0_0']).trim();
    const duplicate = rows.some((row, index) => {
      if (index === rowIndex) return false;
      const fields = parseJson_(row[2], {});
      return String(fields['0_0'] || '').trim().toLowerCase() === code.toLowerCase();
    });
    if (duplicate) throw new Error('Mã hồ sơ này đã được sử dụng.');

    const old = rowIndex >= 0 ? rows[rowIndex] : null;
    if (old && timestampIso_(old[6]) !== String(payload.updatedAt || '')) {
      throw new Error('Ca này vừa được người khác cập nhật. Tải lại trang để xem thay đổi mới nhất.');
    }

    const now = Date.now();
    const savedId = id || Utilities.getUuid();
    const createdAt = old ? Number(old[4]) : now;
    const updatedAt = Math.max(now, (old ? Number(old[6]) : 0) + 1);
    const createdBy = old ? String(old[5]) : user;
    const saved = {
      id: savedId,
      stt: payload.stt,
      f: payload.f,
      note: payload.note,
      createdAt: new Date(createdAt).toISOString(),
      createdBy,
      updatedAt: new Date(updatedAt).toISOString(),
      updatedBy: user,
    };
    const values = [[
      saved.id,
      JSON.stringify(saved.stt),
      JSON.stringify(saved.f),
      JSON.stringify(saved.note),
      new Date(createdAt),
      saved.createdBy,
      new Date(updatedAt),
      saved.updatedBy,
    ]];

    if (old) sheet.getRange(rowIndex + 2, 1, 1, DATA_HEADERS.length).setValues(values);
    else sheet.appendRow(values[0]);
    SpreadsheetApp.flush();
    appendHistory_(updatedAt, old ? 'CẬP NHẬT' : 'TẠO MỚI', saved.id, code, user);
    return saved;
  } finally {
    lock.releaseLock();
  }
}

function deleteCase(id, expectedUpdatedAt) {
  const user = getUserEmail_();
  if (typeof id !== 'string' || !id) throw new Error('Mã ca không hợp lệ.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Dữ liệu đang được cập nhật. Hãy thử lại.');

  try {
    const sheet = getSheet_(DATA_TAB, DATA_HEADERS);
    if (sheet.getLastRow() < 2) throw new Error('Không tìm thấy ca cần xóa.');
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, DATA_HEADERS.length).getValues();
    const index = rows.findIndex(row => String(row[0]) === id);
    if (index < 0) throw new Error('Ca này đã bị xóa hoặc không còn tồn tại. Hãy tải lại trang.');
    const row = rows[index];
    if (timestampIso_(row[6]) !== String(expectedUpdatedAt || '')) {
      throw new Error('Ca này vừa được cập nhật. Tải lại trang trước khi xóa.');
    }

    const fields = parseJson_(row[2], {});
    sheet.deleteRow(index + 2);
    SpreadsheetApp.flush();
    appendHistory_(Date.now(), 'XÓA', id, String(fields['0_0'] || ''), user);
  } finally {
    lock.releaseLock();
  }
}

function listHistory() {
  getUserEmail_();
  const sheet = getSheet_(HISTORY_TAB, HISTORY_HEADERS);
  if (sheet.getLastRow() < 2) return [];

  return sheet.getRange(2, 1, sheet.getLastRow() - 1, HISTORY_HEADERS.length)
    .getValues()
    .slice(-500)
    .reverse()
    .map(row => ({
      timestamp: timestampIso_(row[0]),
      action: String(row[1] || ''),
      caseCode: parseJson_(row[3], ''),
      user: String(row[4] || ''),
    }));
}

function validatePayload_(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      !payload.f || typeof payload.f !== 'object' || Array.isArray(payload.f)) {
    throw new Error('Dữ liệu ca không hợp lệ.');
  }
  const code = payload.f['0_0'];
  if (typeof code !== 'string' || !code.trim() || code.trim().length > 100) {
    throw new Error('Nhập mã hồ sơ (tối đa 100 ký tự) trước khi lưu.');
  }
  if (JSON.stringify(payload.f).length > 40000) throw new Error('Dữ liệu ca vượt quá giới hạn lưu.');
  if (typeof payload.note !== 'string' || payload.note.length > 20000) {
    throw new Error('Ghi chú vượt quá giới hạn 20.000 ký tự.');
  }
}

function getUserEmail_() {
  const email = Session.getActiveUser().getEmail().trim().toLowerCase();
  if (!email) {
    throw new Error('Không xác định được tài khoản Google. Hãy đăng nhập lại bằng Gmail được cấp quyền.');
  }
  return email;
}

function getSheet_(name, headers) {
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
  } else {
    const actual = sheet.getRange(1, 1, 1, headers.length).getDisplayValues()[0];
    if (actual.join('\u0000') !== headers.join('\u0000')) {
      throw new Error('Tiêu đề tab ' + name + ' không đúng định dạng. Không tự ý đổi tên cột.');
    }
  }
  return sheet;
}

function appendHistory_(timestamp, action, id, caseCode, user) {
  getSheet_(HISTORY_TAB, HISTORY_HEADERS)
    .appendRow([new Date(timestamp), action, id, JSON.stringify(caseCode), user]);
  SpreadsheetApp.flush();
}

function timestampIso_(value) {
  const timestamp = value instanceof Date ? value.getTime() : Number(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : '';
}

function parseJson_(value, fallback) {
  if (typeof value !== 'string' || !value) return fallback;
  try {
    return JSON.parse(value);
  } catch (error) {
    console.error('Invalid JSON stored in spreadsheet:', error);
    throw new Error('Dữ liệu trong Google Sheet không đúng định dạng. Hãy báo quản trị viên.');
  }
}
