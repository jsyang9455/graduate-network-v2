// 기업체 방문조사카드 — REQ-JOB-008
// 상태: draft → submitted → approved/rejected. API: api.visitCards.* (docs/04-api-design.md)
const STATUS_LABEL = { draft: '임시저장', submitted: '승인 대기', approved: '승인', rejected: '반려' };
let current = null; // 열려 있는 카드 { id, status, ... } 또는 null(새 카드)
let me = null;

function $(id) { return document.getElementById(id); }

function statusBadge(status) {
    const s = STATUS_LABEL[status] ? status : 'draft';
    return `<span class="fs-badge fs-badge--${s}">${STATUS_LABEL[s]}</span>`;
}

// data-k="a.b" 경로 입력 ↔ payload 객체 변환
function getPath(obj, path) {
    return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setPath(obj, path, val) {
    const keys = path.split('.');
    let o = obj;
    keys.slice(0, -1).forEach((k) => { if (typeof o[k] !== 'object' || o[k] === null) o[k] = {}; o = o[k]; });
    o[keys[keys.length - 1]] = val;
}

function collectPayload() {
    const payload = {};
    document.querySelectorAll('#vcForm [data-k]').forEach((el) => setPath(payload, el.getAttribute('data-k'), el.value.trim()));
    document.querySelectorAll('#vcForm [data-radio]').forEach((g) => {
        setPath(payload, g.getAttribute('data-radio'), g.querySelector('input:checked')?.value || '');
    });
    document.querySelectorAll('#vcForm [data-group]').forEach((g) => {
        setPath(payload, g.getAttribute('data-group'), [...g.querySelectorAll('input[type=checkbox]:checked')].map((i) => i.value));
    });
    return payload;
}

function fillPayload(payload) {
    document.querySelectorAll('#vcForm [data-k]').forEach((el) => {
        const v = getPath(payload || {}, el.getAttribute('data-k'));
        el.value = v == null ? '' : v;
    });
    document.querySelectorAll('#vcForm [data-radio]').forEach((g) => {
        const v = getPath(payload || {}, g.getAttribute('data-radio'));
        g.querySelectorAll('input').forEach((i) => { i.checked = i.value === v; });
    });
    document.querySelectorAll('#vcForm [data-group]').forEach((g) => {
        const set = new Set(getPath(payload || {}, g.getAttribute('data-group')) || []);
        g.querySelectorAll('input[type=checkbox]').forEach((i) => { i.checked = set.has(i.value); });
    });
}

function buildBody() {
    const body = {
        payload: collectPayload(),
        visitor_name: $('visitorName').value.trim() || undefined,
        visitor_phone: $('visitorPhone').value.trim() || undefined,
        visit_date: $('visitDate').value || undefined,
    };
    const jobId = $('vcJobId').value;
    if (jobId) body.job_id = jobId;
    return body;
}

function applyState() {
    const st = current?.status;
    const locked = st === 'submitted';
    document.querySelectorAll('#vcForm input, #vcForm textarea, #vcForm select').forEach((el) => { el.disabled = locked; });
    $('statusBadge').innerHTML = current ? statusBadge(st) + ` <span class="fs-note" style="margin:0;">#${FormSheet.esc(current.id)}</span>` : '<span class="fs-note" style="margin:0;">새 카드</span>';
    $('btnSaveDraft').disabled = locked;
    $('btnSubmit').disabled = locked || st === 'approved';
    $('btnDelete').style.display = current && (st === 'draft' || st === 'rejected') ? '' : 'none';
    const rej = $('rejectBox');
    if (st === 'rejected' && current.rejection_reason) {
        rej.style.display = '';
        rej.textContent = '반려 사유: ' + current.rejection_reason;
    } else {
        rej.style.display = 'none';
    }
    // PDF: 승인 후 활성. 작성자 draft 는 「미승인」 워터마크 미리보기
    const pdf = $('btnPdf');
    if (!current) {
        pdf.disabled = true; pdf.textContent = 'PDF 다운로드'; $('pdfHint').textContent = '저장 후 PDF를 받을 수 있습니다.';
    } else if (st === 'approved') {
        pdf.disabled = false; pdf.textContent = 'PDF 다운로드'; $('pdfHint').textContent = '';
    } else {
        pdf.disabled = false; pdf.textContent = '미승인 미리보기 PDF';
        $('pdfHint').textContent = st === 'submitted' ? '승인 대기 중입니다. 승인 후 정식 PDF를 받을 수 있습니다.' : '승인 전 PDF에는 「미승인」 워터마크가 표시됩니다.';
    }
}

function openCard(card) {
    current = card;
    fillPayload(card?.payload || {});
    $('visitorName').value = card?.visitor_name || '';
    $('visitorPhone').value = card?.visitor_phone || '';
    $('visitDate').value = card?.visit_date ? formatLocalDate(card.visit_date) : '';
    $('vcJobId').value = card?.job_id || $('vcJobId').value || '';
    applyState();
}

function newCard() {
    current = null;
    const jobId = new URLSearchParams(location.search).get('job_id') || '';
    $('vcForm').reset();
    $('vcJobId').value = jobId;
    openCard(null);
    // 로그인 사용자 정보로 방문자 기본값 (교사 방문 작성 시 수정 가능)
    if (me && me.user_type === 'teacher') {
        $('visitorName').value = me.name || '';
        $('visitorPhone').value = me.phone || '';
        $('visitDate').value = formatLocalDate(new Date());
    }
    history.replaceState(null, '', location.pathname + (jobId ? '?job_id=' + encodeURIComponent(jobId) : ''));
}

async function loadList() {
    const body = $('cardList');
    try {
        const data = await api.visitCards.list();
        const cards = data.cards || data.items || data.visit_cards || [];
        if (!cards.length) {
            body.innerHTML = '<tr><td colspan="5" class="fs-center">작성한 카드가 없습니다.</td></tr>';
            return cards;
        }
        body.innerHTML = cards.map((c) => `<tr>
            <td>${FormSheet.esc(c.payload?.company?.name || c.company_name || '(업체명 없음)')}</td>
            <td class="fs-center">${c.visit_date ? FormSheet.esc(formatLocalDate(c.visit_date)) : '-'}</td>
            <td class="fs-center">${c.created_at ? FormSheet.esc(formatLocalDate(c.created_at)) : '-'}</td>
            <td class="fs-center">${statusBadge(c.status)}</td>
            <td class="fs-center"><button type="button" class="btn btn-secondary btn-sm" data-open="${FormSheet.esc(c.id)}">열기</button>
                ${c.status === 'approved' ? `<button type="button" class="btn btn-primary btn-sm" data-pdf="${FormSheet.esc(c.id)}">PDF</button>` : ''}</td>
        </tr>`).join('');
        body.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => loadOne(b.getAttribute('data-open')); });
        body.querySelectorAll('[data-pdf]').forEach((b) => { b.onclick = () => downloadPdf(b.getAttribute('data-pdf')); });
        return cards;
    } catch (e) {
        body.innerHTML = `<tr><td colspan="5" class="fs-center">${FormSheet.esc(FormSheet.errMessage(e, '목록을 불러오지 못했습니다.'))}</td></tr>`;
        FormSheet.toast(FormSheet.errMessage(e, '목록 조회 실패'), true);
        return [];
    }
}

async function loadOne(id) {
    try {
        const data = await api.visitCards.get(id);
        openCard(data.card || data.visit_card || data);
        history.replaceState(null, '', location.pathname + '?id=' + encodeURIComponent(id));
        window.scrollTo({ top: $('vcForm').offsetTop - 80, behavior: 'smooth' });
    } catch (e) {
        FormSheet.toast('카드를 열 수 없습니다: ' + FormSheet.errMessage(e), true);
    }
}

function validate() {
    const body = buildBody();
    if (!body.payload.company?.name) {
        FormSheet.toast('사업체명을 입력하세요.', true);
        return null;
    }
    return body;
}

async function save() {
    const body = validate();
    if (!body) return null;
    if (current?.status === 'approved' && !confirm('승인된 카드를 수정하면 다시 승인 대기 상태로 돌아갑니다. 계속할까요?')) return null;
    const data = current
        ? await api.visitCards.update(current.id, body)
        : await api.visitCards.create(body);
    const saved = data.card || data.visit_card || data;
    openCard({ ...(current || {}), ...saved });
    history.replaceState(null, '', location.pathname + '?id=' + encodeURIComponent(saved.id || current?.id));
    return saved;
}

async function saveDraft() {
    try {
        const saved = await save();
        if (saved) { FormSheet.toast('임시저장했습니다.'); loadList(); }
    } catch (e) {
        FormSheet.toast('저장 실패: ' + FormSheet.errMessage(e), true);
    }
}

async function submitCard() {
    try {
        const saved = await save();
        if (!saved) return;
        const id = saved.id || current.id;
        const data = await api.visitCards.submit(id);
        openCard({ ...(current || {}), ...(data.card || data.visit_card || data), status: (data.card || data).status || 'submitted' });
        FormSheet.toast('제출했습니다. 관리자 승인 후 PDF를 받을 수 있습니다.');
        loadList();
    } catch (e) {
        FormSheet.toast('제출 실패: ' + FormSheet.errMessage(e), true);
    }
}

async function downloadPdf(id) {
    const target = id || current?.id;
    if (!target) return;
    try {
        await api.visitCards.pdf(target);
        FormSheet.toast('PDF 다운로드를 시작했습니다.');
    } catch (e) {
        FormSheet.toast(e.code === 'VISIT_CARD_NOT_APPROVED' ? '승인된 카드만 PDF를 받을 수 있습니다.' : 'PDF 실패: ' + FormSheet.errMessage(e), true);
    }
}

async function removeCard() {
    if (!current || !confirm('이 카드를 삭제하시겠습니까?')) return;
    try {
        await api.visitCards.remove(current.id);
        FormSheet.toast('삭제했습니다.');
        newCard();
        loadList();
    } catch (e) {
        FormSheet.toast('삭제 실패: ' + FormSheet.errMessage(e), true);
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    auth.requireAuth();
    me = await auth.whenUserLoaded();
    if (!me) return;
    $('userName').textContent = me.name || '';
    const ok = me.user_type === 'company' || me.user_type === 'teacher' || auth.isStaffAdmin(me);
    if (!ok) {
        alert('기업·교사·관리자만 이용할 수 있습니다.');
        location.href = 'dashboard.html';
        return;
    }
    $('btnNew').onclick = newCard;
    $('btnSaveDraft').onclick = saveDraft;
    $('btnSubmit').onclick = submitCard;
    $('btnPdf').onclick = () => downloadPdf();
    $('btnDelete').onclick = removeCard;

    newCard();
    await loadList();
    const id = new URLSearchParams(location.search).get('id');
    if (id) await loadOne(id);
});
