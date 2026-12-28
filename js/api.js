// API Configuration — local API is port 5000 (compose/backend default). Nginx `/api` in production.
// Override: localStorage.jjobb_api_base = 'http://localhost:5050/api' (macOS AirPlay often holds 5000).
const API_BASE_URL = (() => {
  const hostname = window.location.hostname;
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
  try {
    const override = localStorage.getItem('jjobb_api_base');
    // Honor override only on localhost (AirPlay → :5050). On EC2/:8090 a stale
    // `http://localhost:5000/api` override would break login in the browser.
    if (override && isLocal) return override.replace(/\/$/, '');
  } catch (_) { /* ignore */ }
  if (isLocal) {
    return 'http://localhost:5000/api';
  }
  // EC2 공인 IP·도메인·:8090: same-origin Nginx `/api` (must NOT use :5000)
  return '/api';
})();

// HTML 출력용 공용 이스케이프 (REQ-NFR-002). 회원이 입력한 값은 innerHTML 에 넣기 전에 반드시 거친다.
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// onclick="fn(${jsArg(name)})" 처럼 속성 안의 JS 인자로 넣을 때 사용 (따옴표 포함해서 반환)
function jsArg(value) {
  return escapeHtml(JSON.stringify(String(value ?? '')));
}

// href/src 용: http(s) 가 아닌 주소(javascript: 등)는 '#' 로 바꾼다
function safeUrl(value) {
  try {
    const url = new URL(String(value ?? ''), window.location.href);
    return ['http:', 'https:'].includes(url.protocol) ? String(value) : '#';
  } catch (_) {
    return '#';
  }
}

// DATE columns come back as UTC midnight of the KST date (e.g. '2026-12-30T15:00:00Z'
// for 2026-12-31), so slicing the ISO string shows the previous day. Format in KST.
function formatLocalDate(value) {
  if (!value) return '';
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}

function formatLocalDateTime(value) {
  if (!value) return '';
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 16);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

// API Helper Functions
const api = {
  baseURL: API_BASE_URL,

  // Get token from localStorage
  getToken() {
    return localStorage.getItem('token');
  },

  // Set token to localStorage
  setToken(token) {
    localStorage.setItem('token', token);
  },

  // Remove token from localStorage
  removeToken() {
    localStorage.removeItem('token');
  },

  // Make authenticated request
  async request(endpoint, options = {}) {
    const token = this.getToken();

    const headers = {
      'Content-Type': 'application/json',
      ...options.headers,
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      const response = await fetch(`${API_BASE_URL}${endpoint}`, {
        ...options,
        headers,
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const msg = (typeof data.error === 'string' ? data.error : data.error?.message) || 'Request failed';
        const detail = data.detail ? `\n상세: ${data.detail}` : '';
        const err = new Error(msg + detail);
        err.status = response.status;
        err.code = data.code || null;
        throw err;
      }

      return data;
    } catch (error) {
      console.error('API request error:', error);
      if (error && error.name === 'TypeError' && !error.status) {
        const net = new Error('NETWORK');
        net.code = 'NETWORK';
        net.cause = error;
        throw net;
      }
      throw error;
    }
  },

  // GET request
  async get(endpoint) {
    return this.request(endpoint, { method: 'GET' });
  },

  // POST request
  async post(endpoint, body) {
    return this.request(endpoint, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  // PUT request
  async put(endpoint, body) {
    return this.request(endpoint, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  // PATCH request
  async patch(endpoint, body) {
    return this.request(endpoint, {
      method: 'PATCH',
      body: body ? JSON.stringify(body) : undefined,
    });
  },

  // DELETE request
  async delete(endpoint) {
    return this.request(endpoint, { method: 'DELETE' });
  },

  async uploadFile(file, kind) {
    const token = this.getToken();
    const form = new FormData();
    form.append('file', file);
    if (kind) form.append('kind', kind);
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`${API_BASE_URL}/files`, {
      method: 'POST',
      headers,
      body: form,
    });
    if (response.status === 413) {
      throw new Error('파일이 너무 큽니다. 8MB 이하 파일만 올릴 수 있습니다.');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const msg = (typeof data.error === 'string' ? data.error : data.error?.message) || 'Upload failed';
      throw new Error(msg);
    }
    return data;
  },

  recommendations: {
    async me(limit = 10) {
      return api.get(`/recommendations/me?limit=${limit}`);
    },
    async associated(limit = 10) {
      return api.get(`/recommendations/associated?limit=${limit}`);
    },
    async recompute(body = {}) {
      return api.post('/recommendations/recompute', body);
    },
    async feedback(jobId, event) {
      return api.post('/recommendations/feedback', { job_id: jobId, event });
    },
  },

  fieldTrips: {
    async list() {
      return api.get('/field-trips');
    },
    async get(id) {
      return api.get(`/field-trips/${id}`);
    },
    async apply(id, body) {
      return api.post(`/field-trips/${id}/apply`, body);
    },
    async getReport(id) {
      return api.get(`/field-trips/${id}/report`);
    },
    async saveReport(id, body) {
      return api.put(`/field-trips/${id}/report`, body);
    },
  },

  jobsApi: {
    async scrap(id) {
      return api.post(`/jobs/${id}/scrap`, {});
    },
    async unscrap(id) {
      return api.delete(`/jobs/${id}/scrap`);
    },
    async myScraps() {
      return api.get('/jobs/scraps/me');
    },
  },

  worknet: {
    async status() {
      return api.get('/worknet/status');
    },
  },

  async download(endpoint, { method = 'GET', body, filename } = {}) {
    const token = this.getToken();
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) {
      let msg = 'Download failed';
      try {
        const data = await response.json();
        msg = (typeof data.error === 'string' ? data.error : data.error?.message) || msg;
      } catch { /* ignore */ }
      throw new Error(msg);
    }
    // 문서 대신 JSON 이 오면 열리지 않는 .pdf 로 저장하지 않고 오류로 알린다
    const type = response.headers.get('content-type') || '';
    if (/\.(pdf|docx)$/i.test(filename || '') && type.includes('application/json')) {
      throw new Error('파일 대신 다른 응답을 받았습니다. 새로고침 후 다시 시도해 주세요.');
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'download';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // Auth APIs
  auth: {
    async register(userData) {
      return api.post('/auth/register', userData);
    },

    async login(email, password) {
      return api.post('/auth/login', { email, password });
    },

    async getCurrentUser() {
      return api.get('/auth/me');
    },

    async changePassword(currentPassword, newPassword) {
      return api.post('/auth/change-password', { currentPassword, newPassword });
    },

    async permissions() {
      return api.get('/me/permissions');
    },
  },

  schools: {
    async list(includeInactive = false) {
      const q = includeInactive ? '?include_inactive=true' : '';
      return api.get(`/schools${q}`);
    },
    async get(id) {
      return api.get(`/schools/${id}`);
    },
    async create(data) {
      return api.post('/schools', data);
    },
    async update(id, data) {
      return api.patch(`/schools/${id}`, data);
    },
    async departments(schoolId) {
      return api.get(`/schools/${schoolId}/departments`);
    },
    async uploadLogo(schoolId, file) {
      const token = api.getToken();
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(`${API_BASE_URL}/schools/${schoolId}/logo`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      });
      const text = await res.text();
      let data;
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { raw: text };
      }
      if (!res.ok) {
        const msg = data.error || data.message || `Upload failed (${res.status})`;
        const err = new Error(msg);
        err.status = res.status;
        err.data = data;
        throw err;
      }
      return data;
    },
  },

  roles: {
    async list() {
      return api.get('/roles');
    },
    async getPermissions(code) {
      return api.get(`/roles/${encodeURIComponent(code)}/permissions`);
    },
    async updatePermissions(code, permissions) {
      return api.put(`/roles/${encodeURIComponent(code)}/permissions`, { permissions });
    },
  },

  // User APIs
  users: {
    async search(params) {
      const queryString = new URLSearchParams(params).toString();
      return api.get(`/users?${queryString}`);
    },

    // 회원이 많아도 잘리지 않도록 끝 페이지까지 모두 가져온다
    async listAll(params = {}) {
      const limit = 500;
      const byId = new Map();
      for (let page = 1; ; page += 1) {
        const data = await this.search({ ...params, limit, page });
        const rows = data.users || [];
        rows.forEach((u) => byId.set(u.id, u));
        if (rows.length < limit) break;
      }
      return { users: [...byId.values()] };
    },

    async resetPassword(userId) {
      return api.post(`/users/${userId}/reset-password`, {});
    },

    async getProfile(userId) {
      return api.get(`/users/${userId}`);
    },

    async updateProfile(data) {
      return api.put('/users/profile', data);
    },

    async getGraduateProfile(userId) {
      return api.get(`/users/graduate-profile/${userId}`);
    },

    async updateGraduateProfile(data) {
      return api.put('/users/graduate-profile', data);
    },

    async getCompanyProfile() {
      return api.get('/users/company-profile');
    },

    async updateCompanyProfile(data) {
      return api.put('/users/company-profile', data);
    },

    async listCompanies(params = {}) {
      const queryString = new URLSearchParams(params).toString();
      return api.get(`/users/companies${queryString ? `?${queryString}` : ''}`);
    },

    async setCompanyApproval(userId, data) {
      return api.patch(`/users/${userId}/company-approval`, data);
    },
  },

  // Job APIs
  jobs: {
    async getAll(params) {
      const queryString = new URLSearchParams(params).toString();
      return api.get(`/jobs?${queryString}`);
    },

    async getById(id) {
      return api.get(`/jobs/${id}`);
    },

    async create(jobData) {
      return api.post('/jobs', jobData);
    },

    async update(id, jobData) {
      return api.put(`/jobs/${id}`, jobData);
    },

    async delete(id) {
      return api.delete(`/jobs/${id}`);
    },

    async apply(id, applicationData) {
      return api.post(`/jobs/${id}/apply`, applicationData);
    },

    async getMyApplications() {
      return api.get('/jobs/my/applications');
    },

    async withdrawApplication(id) {
      return api.delete(`/jobs/applications/${id}`);
    },

    async getApplicants(jobId) {
      return api.get(`/jobs/${jobId}/applicants`);
    },

    async getApplication(id) {
      return api.get(`/jobs/applications/${id}`);
    },

    async updateApplicationStatus(id, status) {
      return api.patch(`/jobs/applications/${id}/status`, { status });
    },
  },

  notifications: {
    async list(unreadOnly) {
      const q = unreadOnly ? '?unread=true' : '';
      return api.get(`/notifications${q}`);
    },
    async markRead(id) {
      return api.patch(`/notifications/${id}/read`);
    },
    async markAllRead() {
      return api.post('/notifications/read-all', {});
    },
  },

  stats: {
    async employment() {
      return api.get('/stats/employment');
    },
  },

  resumes: {
    async list(userId) {
      const q = userId ? `?user_id=${encodeURIComponent(userId)}` : '';
      return api.get(`/resumes${q}`);
    },
    async get(id) {
      return api.get(`/resumes/${id}`);
    },
    async create(data) {
      return api.post('/resumes', data);
    },
    async update(id, data) {
      return api.put(`/resumes/${id}`, data);
    },
    async remove(id) {
      return api.delete(`/resumes/${id}`);
    },
    async setPrimary(id) {
      return api.post(`/resumes/${id}/primary`, {});
    },
    async preview(id) {
      return api.get(`/resumes/${id}/preview`);
    },
    async pdf(id, template_code) {
      return api.download(`/resumes/${id}/pdf?download=1`, {
        method: 'POST',
        body: template_code ? { template_code } : {},
        filename: 'resume.pdf',
      });
    },
    async versions(id) {
      return api.get(`/resumes/${id}/versions`);
    },
    async restoreVersion(id, versionId) {
      return api.post(`/resumes/${id}/versions/${versionId}/restore`, {});
    },
  },

  counselingJournals: {
    async list() {
      return api.get('/counseling-journals');
    },
    async stats(params = {}) {
      const q = new URLSearchParams(params).toString();
      return api.get(`/counseling-journals/stats${q ? `?${q}` : ''}`);
    },
    async timeline(studentId) {
      return api.get(`/counseling-journals/timeline/${studentId}`);
    },
    async pdf(id, kindOrBody) {
      const body = kindOrBody && typeof kindOrBody === 'object'
        ? kindOrBody
        : (kindOrBody ? { kind: kindOrBody } : {});
      return api.download(`/counseling-journals/${id}/pdf?download=1`, {
        method: 'POST',
        body,
        filename: body.kind === 'employment_card' ? '취업상담카드.pdf' : 'counseling.pdf',
      });
    },
    async docx(id, kindOrBody) {
      const body = kindOrBody && typeof kindOrBody === 'object'
        ? kindOrBody
        : (kindOrBody ? { kind: kindOrBody } : {});
      return api.download(`/counseling-journals/${id}/docx?download=1`, {
        method: 'POST',
        body,
        filename: body.kind === 'employment_card' ? '취업상담카드.docx' : 'counseling.docx',
      });
    },
    async cardPrefill(id) {
      return api.get(`/counseling-journals/${id}/card-prefill`);
    },
    // REQ-CNS-007: 사진 최대 4장 — 업로드는 api.uploadFile(file, 'attachment') 후 file id 배열 저장
    async photos(id, fileIds) {
      return api.put(`/counseling-journals/${id}/photos`, { file_ids: fileIds });
    },
  },

  // REQ-CNS-010/008: 상담 대장 (docs/04-api-design.md)
  ledger: {
    _qs(params = {}) {
      const clean = {};
      Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') clean[k] = v; });
      const q = new URLSearchParams(clean).toString();
      return q ? `?${q}` : '';
    },
    async list(params = {}) {
      return api.get(`/counseling-ledger${api.ledger._qs(params)}`);
    },
    async create(body) {
      return api.post('/counseling-ledger', body);
    },
    async update(id, body) {
      return api.put(`/counseling-ledger/${id}`, body);
    },
    async remove(id) {
      return api.delete(`/counseling-ledger/${id}`);
    },
    async generate(body) {
      return api.post('/counseling-ledger/generate', body);
    },
    async pdf(params = {}) {
      // download=1 이 없으면 서버는 PDF 대신 { file } JSON 을 돌려준다
      return api.download('/counseling-ledger/pdf?download=1', {
        method: 'POST',
        body: params,
        filename: '상담대장.pdf',
      });
    },
  },

  // REQ-JOB-008: 기업체방문조사카드 (draft → submitted → approved/rejected)
  visitCards: {
    async list(params = {}) {
      return api.get(`/visit-cards${api.ledger._qs(params)}`);
    },
    async get(id) {
      return api.get(`/visit-cards/${id}`);
    },
    async create(body) {
      return api.post('/visit-cards', body);
    },
    async update(id, body) {
      return api.put(`/visit-cards/${id}`, body);
    },
    async remove(id) {
      return api.delete(`/visit-cards/${id}`);
    },
    async submit(id) {
      return api.post(`/visit-cards/${id}/submit`, {});
    },
    async review(id, status, rejection_reason) {
      return api.request(`/visit-cards/${id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ status, ...(rejection_reason ? { rejection_reason } : {}) }),
      });
    },
    async pdf(id) {
      return api.download(`/visit-cards/${id}/pdf?download=1`, {
        method: 'POST',
        body: {},
        filename: '기업체방문조사카드.pdf',
      });
    },
  },

  // REQ-CNS-009: 상담 양식 템플릿(섹션·항목) 관리
  counselingForms: {
    async templates(formCode) {
      return api.get(`/counseling-forms/templates${formCode ? `?form_code=${encodeURIComponent(formCode)}` : ''}`);
    },
    async createSection(body) {
      return api.post('/counseling-forms/sections', body);
    },
    async updateSection(id, body) {
      return api.request(`/counseling-forms/sections/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
    },
    async deleteSection(id) {
      return api.delete(`/counseling-forms/sections/${id}`);
    },
    async createItem(body) {
      return api.post('/counseling-forms/items', body);
    },
    async updateItem(id, body) {
      return api.request(`/counseling-forms/items/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
    },
    async deleteItem(id) {
      return api.delete(`/counseling-forms/items/${id}`);
    },
  },

  files: {
    async download(id, filename) {
      return api.download(`/files/${id}?download=1`, { filename: filename || 'file' });
    },
  },

  // Networking APIs
  networking: {
    async getConnections() {
      return api.get('/networking/connections');
    },

    async getRequests() {
      return api.get('/networking/requests');
    },

    async sendRequest(userId, message) {
      return api.post(`/networking/connect/${userId}`, { message });
    },

    async respondToRequest(requestId, action) {
      return api.put(`/networking/requests/${requestId}`, { action });
    },

    async getMentors(params) {
      const queryString = new URLSearchParams(params).toString();
      return api.get(`/networking/mentors?${queryString}`);
    },

    async requestMentorship(mentorId, notes) {
      return api.post(`/networking/mentorship/${mentorId}`, { notes });
    },

    async getMyMentorships() {
      return api.get('/networking/my-mentorships');
    },
  },

  // Counseling APIs
  counseling: {
    async getSessions() {
      return api.get('/counseling');
    },

    async bookSession(sessionData) {
      return api.post('/counseling', sessionData);
    },

    async updateSession(id, sessionData) {
      return api.put(`/counseling/${id}`, sessionData);
    },

    async cancelSession(id) {
      return api.delete(`/counseling/${id}`);
    },

    async getAvailableSlots(date) {
      return api.get(`/counseling/available-slots?date=${date}`);
    },
  },

  // Certificate APIs
  certificates: {
    async getAll() {
      return api.get('/certificates');
    },

    async request(certificateData) {
      return api.post('/certificates', certificateData);
    },

    async getById(id) {
      return api.get(`/certificates/${id}`);
    },
  },

  // Post APIs
  posts: {
    async getAll(params) {
      const queryString = new URLSearchParams(params).toString();
      return api.get(`/posts?${queryString}`);
    },

    async getById(id) {
      return api.get(`/posts/${id}`);
    },

    async create(postData) {
      return api.post('/posts', postData);
    },

    async update(id, postData) {
      return api.put(`/posts/${id}`, postData);
    },

    async delete(id) {
      return api.delete(`/posts/${id}`);
    },

    async getComments(id) {
      return api.get(`/posts/${id}/comments`);
    },

    async addComment(id, content, parent_id = null) {
      return api.post(`/posts/${id}/comments`, { content, parent_id });
    },

    async like(id) {
      return api.post(`/posts/${id}/like`, {});
    },

    async categories() {
      return api.get('/posts/categories');
    },

    async scrap(id) {
      return api.post(`/posts/${id}/scrap`, {});
    },

    async unscrap(id) {
      return api.delete(`/posts/${id}/scrap`);
    },

    async myScraps() {
      return api.get('/posts/scraps/me');
    },

    async report(id, reason) {
      return api.post(`/posts/${id}/report`, { reason });
    },

    async blind(id, reason) {
      return api.post(`/posts/${id}/blind`, { reason });
    },

    async unblind(id) {
      return api.delete(`/posts/${id}/blind`);
    },

    async reports() {
      return api.get('/posts/reports');
    },
  },
};

// Export for use in other files
if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
}
