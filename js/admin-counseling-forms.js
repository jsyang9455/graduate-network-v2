// 상담 양식 관리 — REQ-CNS-009 (counseling:manage)
// API: api.counselingForms.* — 학교별 copy-on-write 템플릿. 시스템 항목은 삭제 불가(409), 숨김만.
const FIELD_TYPES = [
    ['text', '한 줄 입력'], ['textarea', '여러 줄 입력'], ['checkbox_group', '체크박스 묶음'],
    ['radio', '라디오(택1)'], ['date', '날짜'],
];
let sections = [];

function $(id) { return document.getElementById(id); }
const esc = (v) => FormSheet.esc(v);
const formCode = () => $('formCode').value;

function slug() {
    return 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
}

async function load() {
    $('loadMsg').style.display = '';
    $('loadMsg').textContent = '불러오는 중...';
    try {
        const data = await api.counselingForms.templates(formCode());
        sections = (data.sections || data.templates?.sections || [])
            .slice().sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
        sections.forEach((s) => { s.items = (s.items || []).slice().sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)); });
        $('loadMsg').style.display = 'none';
        $('addSectionBox').style.display = '';
        render();
    } catch (e) {
        $('sections').innerHTML = '';
        $('addSectionBox').style.display = 'none';
        $('loadMsg').textContent = '양식을 불러오지 못했습니다. ' + FormSheet.errMessage(e);
        FormSheet.toast(FormSheet.errMessage(e), true);
    }
}

function render() {
    $('sections').innerHTML = sections.map((s, si) => {
        const off = s.is_active === false;
        const items = s.items.map((it, ii) => {
            const iOff = it.is_active === false;
            const typeLabel = (FIELD_TYPES.find((t) => t[0] === it.field_type) || [, it.field_type])[1];
            return `<li class="cf-item">
                <span class="cf-label">${esc(it.label)}${it.required ? ' *' : ''}
                    <span class="cf-tag">${esc(typeLabel)}</span>
                    ${it.is_system ? '<span class="cf-tag cf-tag--system">시스템</span>' : ''}
                    ${iOff ? '<span class="cf-tag cf-tag--off">숨김</span>' : ''}</span>
                <button class="cf-iconbtn" data-act="item-up" data-si="${si}" data-ii="${ii}" ${ii === 0 ? 'disabled' : ''} aria-label="위로">↑</button>
                <button class="cf-iconbtn" data-act="item-down" data-si="${si}" data-ii="${ii}" ${ii === s.items.length - 1 ? 'disabled' : ''} aria-label="아래로">↓</button>
                ${it.is_system
                    ? `<button class="btn btn-secondary btn-sm" data-act="item-toggle" data-si="${si}" data-ii="${ii}">${iOff ? '표시' : '숨김'}</button>
                       <button class="btn btn-danger btn-sm" disabled title="시스템 기본 항목은 삭제할 수 없습니다">삭제</button>`
                    : `<button class="btn btn-danger btn-sm" data-act="item-del" data-si="${si}" data-ii="${ii}">삭제</button>`}
            </li>`;
        }).join('') || '<li class="cf-item" style="color:#9ca3af;">항목이 없습니다.</li>';
        return `<div class="cf-section">
            <div class="cf-section-head">
                <strong>${esc(s.title)} ${s.is_system ? '<span class="cf-tag cf-tag--system">시스템</span>' : ''} ${off ? '<span class="cf-tag cf-tag--off">숨김</span>' : ''}</strong>
                <button class="cf-iconbtn" data-act="sec-up" data-si="${si}" ${si === 0 ? 'disabled' : ''} aria-label="섹션 위로">↑</button>
                <button class="cf-iconbtn" data-act="sec-down" data-si="${si}" ${si === sections.length - 1 ? 'disabled' : ''} aria-label="섹션 아래로">↓</button>
                ${s.is_system
                    ? `<button class="btn btn-secondary btn-sm" data-act="sec-toggle" data-si="${si}">${off ? '표시' : '숨김'}</button>
                       <button class="btn btn-danger btn-sm" disabled title="시스템 기본 섹션은 삭제할 수 없습니다">삭제</button>`
                    : `<button class="btn btn-danger btn-sm" data-act="sec-del" data-si="${si}">삭제</button>`}
            </div>
            <ul class="cf-items">${items}</ul>
            <div class="cf-add">
                <input type="text" placeholder="항목 이름" data-new-label="${si}" maxlength="60">
                <select data-new-type="${si}">${FIELD_TYPES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
                <input type="text" placeholder="선택지(쉼표 구분, 체크/라디오)" data-new-options="${si}" style="min-width:14rem;">
                <label style="display:inline-flex;gap:0.3rem;align-items:center;"><input type="checkbox" data-new-required="${si}">필수</label>
                <button type="button" class="btn btn-primary btn-sm" data-act="item-add" data-si="${si}">항목 추가</button>
            </div>
        </div>`;
    }).join('');
}

async function run(fn, okMsg) {
    try {
        await fn();
        if (okMsg) FormSheet.toast(okMsg);
        await load();
    } catch (e) {
        FormSheet.toast(e.status === 409 ? '시스템 기본 항목은 삭제할 수 없습니다.' : FormSheet.errMessage(e), true);
    }
}

// 인접 항목과 sort_order 교환
async function swap(list, a, b, update) {
    const A = list[a], B = list[b];
    const sa = A.sort_order ?? a, sb = B.sort_order ?? b;
    const newA = sb === sa ? sa + (b > a ? 1 : -1) : sb;
    await update(A.id, { sort_order: newA });
    await update(B.id, { sort_order: sa });
}

async function onAction(ev) {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.getAttribute('data-act');
    const si = Number(btn.getAttribute('data-si'));
    const ii = Number(btn.getAttribute('data-ii'));
    const s = sections[si];
    const it = s?.items?.[ii];
    const upd = (id, body) => api.counselingForms.updateItem(id, body);
    const updSec = (id, body) => api.counselingForms.updateSection(id, body);

    switch (act) {
    case 'sec-up': return run(() => swap(sections, si, si - 1, updSec));
    case 'sec-down': return run(() => swap(sections, si, si + 1, updSec));
    case 'sec-toggle': return run(() => updSec(s.id, { is_active: s.is_active === false }), '변경했습니다.');
    case 'sec-del':
        if (!confirm(`섹션「${s.title}」을(를) 삭제할까요? (소프트 삭제 · 과거 일지 값은 보존)`)) return;
        return run(() => api.counselingForms.deleteSection(s.id), '삭제했습니다.');
    case 'item-up': return run(() => swap(s.items, ii, ii - 1, upd));
    case 'item-down': return run(() => swap(s.items, ii, ii + 1, upd));
    case 'item-toggle': return run(() => upd(it.id, { is_active: it.is_active === false }), '변경했습니다.');
    case 'item-del':
        if (!confirm(`항목「${it.label}」을(를) 삭제할까요? (과거 일지 값은 보존)`)) return;
        return run(() => api.counselingForms.deleteItem(it.id), '삭제했습니다.');
    case 'item-add': {
        const label = document.querySelector(`[data-new-label="${si}"]`).value.trim();
        const type = document.querySelector(`[data-new-type="${si}"]`).value;
        const optsRaw = document.querySelector(`[data-new-options="${si}"]`).value;
        const required = document.querySelector(`[data-new-required="${si}"]`).checked;
        if (!label) { FormSheet.toast('항목 이름을 입력하세요.', true); return; }
        const options = optsRaw.split(',').map((x) => x.trim()).filter(Boolean);
        if ((type === 'checkbox_group' || type === 'radio') && !options.length) {
            FormSheet.toast('선택지를 쉼표로 구분해 입력하세요.', true);
            return;
        }
        return run(() => api.counselingForms.createItem({
            section_id: s.id, item_key: slug(), label, field_type: type,
            options: (type === 'checkbox_group' || type === 'radio') ? options : undefined,
            required, sort_order: (s.items.length ? Math.max(...s.items.map((x) => x.sort_order ?? 0)) : 0) + 1,
        }), '항목을 추가했습니다.');
    }
    default:
    }
}

async function addSection() {
    const title = $('newSectionTitle').value.trim();
    if (!title) { FormSheet.toast('섹션 제목을 입력하세요.', true); return; }
    const sort = (sections.length ? Math.max(...sections.map((x) => x.sort_order ?? 0)) : 0) + 1;
    await run(() => api.counselingForms.createSection({ form_code: formCode(), section_key: slug(), title, sort_order: sort }), '섹션을 추가했습니다.');
    $('newSectionTitle').value = '';
}

document.addEventListener('DOMContentLoaded', async () => {
    auth.requireAuth();
    const user = await auth.whenUserLoaded();
    if (!user) return;
    $('userName').textContent = user.name || '';
    if (!(await FormSheet.canManageForms())) {
        alert('양식 관리 권한(상담 관리)이 필요합니다.');
        location.href = 'counseling-journal.html';
        return;
    }
    const fc = new URLSearchParams(location.search).get('form_code');
    if (fc === 'journal' || fc === 'card') $('formCode').value = fc;
    $('formCode').addEventListener('change', load);
    $('sections').addEventListener('click', onAction);
    $('btnAddSection').onclick = addSection;
    await load();
});
