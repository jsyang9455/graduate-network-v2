// 상담 대장 — REQ-CNS-010 / REQ-CNS-008 (counsel_mode)
// API: api.ledger.* (docs/04-api-design.md). 업무 데이터는 메모리에만 둔다(localStorage 미사용).
const PAGE_ROWS = 10; // PDF 와 동일하게 1쪽 10행
const PURPOSE_LABELS = {
    facility: '시설·공간 이용',
    counsel: '취업상담',
    interview: '면접지도',
    resume: '이력서·자소서 지도',
    simple: '단순방문',
};

let entries = [];
let page = 1;
let me = null;

function $(id) { return document.getElementById(id); }

function currentFilter() {
    const from = $('fFrom').value;
    const to = $('fTo').value;
    const params = {};
    if (from || to) {
        if (from) params.from = from;
        if (to) params.to = to;
    } else if ($('fYear').value) {
        params.year = $('fYear').value;
    }
    if ($('fMode').value) params.counsel_mode = $('fMode').value;
    return params;
}

function initYearSelect() {
    const y = new Date().getFullYear();
    const sel = $('fYear');
    let html = '<option value="">전체</option>';
    for (let i = y + 1; i >= y - 6; i--) html += `<option value="${i}">${i}년</option>`;
    sel.innerHTML = html;
    sel.value = String(y);
}

async function load() {
    $('loadMsg').style.display = '';
    $('loadMsg').textContent = '불러오는 중...';
    try {
        const data = await api.ledger.list(currentFilter());
        entries = data.entries || [];
        $('totalInfo').textContent = `총 ${data.total ?? entries.length}행`;
        page = 1;
        $('loadMsg').style.display = 'none';
        $('ledgerTable').style.display = '';
        render();
    } catch (e) {
        entries = [];
        $('ledgerTable').style.display = 'none';
        $('pager').innerHTML = '';
        $('loadMsg').textContent = '대장을 불러오지 못했습니다. ' + FormSheet.errMessage(e);
        FormSheet.toast(FormSheet.errMessage(e, '대장 조회 실패'), true);
    }
}

function purposeText(en) {
    const labels = (en.purposes || []).map((p) => PURPOSE_LABELS[p] || p);
    if (en.purpose_other) labels.push(en.purpose_other);
    return labels.join(', ');
}

function render() {
    const total = Math.max(1, Math.ceil(entries.length / PAGE_ROWS));
    if (page > total) page = total;
    const slice = entries.slice((page - 1) * PAGE_ROWS, page * PAGE_ROWS);
    const rows = slice.map((en, i) => {
        const scope = en.grad_school_scope === 'other' ? '타교' : (en.grad_school_scope === 'own' ? '본교' : '');
        return `<tr>
            <td class="fs-center">${FormSheet.esc(en.seq_no ?? ((page - 1) * PAGE_ROWS + i + 1))}</td>
            <td class="fs-center">${FormSheet.esc(en.visit_date ? formatLocalDate(en.visit_date) : '')}</td>
            <td class="fs-center">${FormSheet.esc(en.student_name || '')}</td>
            <td>${scope ? `<strong>${scope}</strong> ` : ''}${FormSheet.esc(en.grad_school_name || '')}</td>
            <td class="fs-center">${FormSheet.esc(en.graduation_year || '')}</td>
            <td>${FormSheet.esc(en.major || '')}</td>
            <td>${FormSheet.esc(purposeText(en))}</td>
            <td class="fs-center">${FormSheet.modeLabel(en.counsel_mode)}</td>
            <td>${FormSheet.esc(en.note || '')}</td>
            <td class="fs-center no-print">
                <button type="button" class="btn btn-secondary btn-sm" data-edit="${FormSheet.esc(en.id)}">수정</button>
                <button type="button" class="btn btn-danger btn-sm" data-del="${FormSheet.esc(en.id)}">삭제</button>
            </td></tr>`;
    });
    for (let i = slice.length; i < PAGE_ROWS; i++) {
        rows.push('<tr class="fs-empty-row">' + '<td></td>'.repeat(10) + '</tr>');
    }
    $('ledgerBody').innerHTML = rows.join('');
    $('ledgerBody').querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => openEntry(b.getAttribute('data-edit')); });
    $('ledgerBody').querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => removeEntry(b.getAttribute('data-del')); });

    $('pager').innerHTML = `
        <button type="button" class="btn btn-secondary btn-sm" id="pgPrev" ${page <= 1 ? 'disabled' : ''}>이전</button>
        <span>${page} / ${total} 쪽 (1쪽 ${PAGE_ROWS}행)</span>
        <button type="button" class="btn btn-secondary btn-sm" id="pgNext" ${page >= total ? 'disabled' : ''}>다음</button>`;
    $('pgPrev').onclick = () => { page -= 1; render(); };
    $('pgNext').onclick = () => { page += 1; render(); };
}

// ── 행 추가/수정 ───────────────────────────────────────────
function openEntry(id) {
    $('entryForm').reset();
    $('eId').value = '';
    $('entryTitle').textContent = '대장 행 추가';
    document.querySelectorAll('#ePurposes input').forEach((c) => { c.checked = false; });
    if (id) {
        const en = entries.find((x) => String(x.id) === String(id));
        if (!en) return;
        $('entryTitle').textContent = '대장 행 수정';
        $('eId').value = en.id;
        $('eDate').value = formatLocalDate(en.visit_date);
        $('eName').value = en.student_name || '';
        $('eScope').value = en.grad_school_scope || 'own';
        $('eSchool').value = en.grad_school_name || '';
        $('eYear').value = en.graduation_year || '';
        $('eMajor').value = en.major || '';
        const set = new Set(en.purposes || []);
        document.querySelectorAll('#ePurposes input').forEach((c) => { c.checked = set.has(c.value); });
        $('ePurposeOther').value = en.purpose_other || '';
        const mode = en.counsel_mode === 'online' ? 'online' : 'offline';
        document.querySelector(`input[name=eMode][value=${mode}]`).checked = true;
        $('eNote').value = en.note || '';
    } else {
        $('eDate').value = formatLocalDate(new Date());
    }
    $('entryModal').classList.add('open');
}

function closeEntry() { $('entryModal').classList.remove('open'); }
window.closeEntry = closeEntry;

async function saveEntry(ev) {
    ev.preventDefault();
    const id = $('eId').value;
    const body = {
        visit_date: $('eDate').value,
        student_name: $('eName').value.trim(),
        grad_school_scope: $('eScope').value,
        grad_school_name: $('eSchool').value.trim(),
        graduation_year: $('eYear').value.trim(),
        major: $('eMajor').value.trim(),
        purposes: [...document.querySelectorAll('#ePurposes input:checked')].map((c) => c.value),
        purpose_other: $('ePurposeOther').value.trim() || undefined,
        counsel_mode: document.querySelector('input[name=eMode]:checked')?.value || 'offline',
        note: $('eNote').value.trim(),
    };
    try {
        if (id) await api.ledger.update(id, body);
        else await api.ledger.create(body);
        closeEntry();
        FormSheet.toast(id ? '수정했습니다.' : '행을 추가했습니다.');
        await load();
    } catch (e) {
        FormSheet.toast('저장 실패: ' + FormSheet.errMessage(e), true);
    }
}

async function removeEntry(id) {
    if (!confirm('이 대장 행을 삭제하시겠습니까?')) return;
    try {
        await api.ledger.remove(id);
        FormSheet.toast('삭제했습니다.');
        await load();
    } catch (e) {
        FormSheet.toast('삭제 실패: ' + FormSheet.errMessage(e), true);
    }
}

// ── 상담기록에서 생성 / PDF ────────────────────────────────
async function generate() {
    let from = $('fFrom').value;
    let to = $('fTo').value;
    if (!from && !to) {
        const y = $('fYear').value;
        if (!y) { FormSheet.toast('연도 또는 기간을 선택하세요.', true); return; }
        from = `${y}-01-01`;
        to = `${y}-12-31`;
    }
    if (!confirm(`${from || '처음'} ~ ${to || '끝'} 기간의 상담일지로 대장 행을 생성합니다. 계속할까요?`)) return;
    try {
        const r = await api.ledger.generate({ from: from || undefined, to: to || undefined, overwrite: $('chkOverwrite').checked || undefined });
        FormSheet.toast(`생성 ${r.created ?? 0}건 · 갱신 ${r.updated ?? 0}건 · 건너뜀 ${r.skipped ?? 0}건`);
        await load();
    } catch (e) {
        FormSheet.toast('생성 실패: ' + FormSheet.errMessage(e), true);
    }
}

async function downloadPdf() {
    const params = currentFilter();
    if (!params.year && !params.from && !params.to) {
        FormSheet.toast('PDF는 연도 또는 기간을 선택해야 합니다.', true);
        return;
    }
    try {
        await api.ledger.pdf(params);
        FormSheet.toast('PDF 다운로드를 시작했습니다.');
    } catch (e) {
        FormSheet.toast('PDF 실패: ' + FormSheet.errMessage(e), true);
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    auth.requireAuth();
    me = await auth.whenUserLoaded();
    if (!me) return;
    if (!FormSheet.isTeacherOrAdmin(me)) {
        alert('교사·관리자만 이용할 수 있습니다.');
        location.href = 'dashboard.html';
        return;
    }
    const nameEl = $('userName');
    if (nameEl) nameEl.textContent = me.name || '';
    if (auth.isStaffAdmin(me)) {
        const sec = $('adminMenuSection');
        if (sec) sec.style.display = 'block';
    }
    initYearSelect();
    // 기간을 직접 입력하면 연도 필터는 무시됨을 명확히
    ['fFrom', 'fTo'].forEach((id) => $(id).addEventListener('change', () => {
        if ($('fFrom').value || $('fTo').value) $('fYear').value = '';
    }));
    $('fYear').addEventListener('change', () => { if ($('fYear').value) { $('fFrom').value = ''; $('fTo').value = ''; } });
    $('btnSearch').onclick = load;
    $('btnAdd').onclick = () => openEntry();
    $('btnGenerate').onclick = generate;
    $('btnPdf').onclick = downloadPdf;
    $('entryForm').addEventListener('submit', saveEntry);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeEntry(); });
    await load();
});
