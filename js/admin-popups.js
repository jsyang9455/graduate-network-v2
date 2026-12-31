// 팝업 안내문 관리 (REQ-IAM-009, REQ-PLT-003)
const POPUP_STATUS = { live: '노출 중', scheduled: '예정', ended: '종료', hidden: '숨김' };
const POPUP_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const POPUP_MAX_BYTES = 5 * 1024 * 1024;

let adminPopups = [];
let popupIsSystem = false;
let editingPopup = null;
let popupNewFile = null;
let popupImageSrc = '';
let popupImageRemoved = false;
let popupThumbUrls = [];
let popupEditorSeq = 0;

const popupEl = (id) => document.getElementById(id);

document.addEventListener('DOMContentLoaded', async () => {
    if (!auth.requireStaffAdmin()) return;
    const user = await auth.whenUserLoaded();
    if (!user) return;
    popupEl('userName').textContent = user.name || '';
    popupIsSystem = auth.isSystemAdmin(user);
    popupEl('popupIntro').textContent = popupIsSystem
        ? '메인 화면과 대시보드에 띄울 팝업 안내문을 관리합니다. 전체 공개 팝업은 로그인하지 않은 방문자에게도 보입니다.'
        : '메인 화면과 대시보드에 띄울 팝업 안내문을 관리합니다. 등록한 팝업은 우리 학교 회원에게만 보입니다.';

    popupEl('popupAddBtn').addEventListener('click', () => openPopupEditor(null));
    popupEl('popupCancelBtn').addEventListener('click', () => popupEl('popupEditor').close());
    popupEl('popupEditor').addEventListener('close', resetPopupImage);
    popupEl('popupPreviewBtn').addEventListener('click', previewPopupForm);
    popupEl('popupForm').addEventListener('submit', savePopup);
    popupEl('popupImage').addEventListener('change', onPopupImageChange);
    popupEl('popupImageRemove').addEventListener('click', () => {
        resetPopupImage();
        popupImageRemoved = true;
    });
    popupEl('popupList').addEventListener('click', onPopupListClick);

    await Promise.all([loadAdminPopups(), popupIsSystem ? loadPopupSchools() : null]);
});

async function loadPopupSchools() {
    try {
        const data = await api.schools.list();
        (data.schools || []).forEach((s) => addPopupSchoolOption(s.id, s.name));
        popupEl('popupSchoolField').hidden = false;
    } catch (err) {
        console.warn('학교 목록을 불러오지 못했습니다:', err.message);
    }
}

function addPopupSchoolOption(id, name) {
    const select = popupEl('popupSchool');
    if (![...select.options].some((o) => o.value === String(id))) {
        select.appendChild(new Option(`${name || '학교'} 회원만`, String(id)));
    }
}

function setPopupStatus(message) {
    popupEl('popupStatus').textContent = message;
    popupEl('popupStatus').hidden = !message;
}

function popupPeriod(p) {
    if (!p.start_date && !p.end_date) return '기간 제한 없음';
    return `${p.start_date || ''} ~ ${p.end_date || ''}`.trim();
}

async function loadAdminPopups() {
    const list = popupEl('popupList');
    try {
        adminPopups = (await api.get('/popups/manage')).popups || [];
    } catch (err) {
        list.innerHTML = '';
        popupEl('popupAddBtn').hidden = err.status === 403;
        setPopupStatus(err.status === 403 ? '팝업을 관리할 권한이 없습니다.' : '팝업을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
        return;
    }
    popupThumbUrls.forEach((url) => URL.revokeObjectURL(url));
    popupThumbUrls = [];
    setPopupStatus(adminPopups.length ? '' : '등록된 팝업이 없습니다. 「팝업 등록」을 눌러 첫 안내문을 만들어 보세요.');
    list.innerHTML = adminPopups.map((p) => {
        const id = Number(p.id);
        const target = p.school_id ? `${p.school_name || '학교'} 회원` : '전체 공개';
        return `
        <li class="popup-card">
            <div class="popup-card__thumb" data-thumb="${id}">${p.has_image ? '' : '텍스트'}</div>
            <div class="popup-card__info">
                <span class="popup-badge popup-badge--${escapeHtml(p.status)}">${escapeHtml(POPUP_STATUS[p.status] || '')}</span>
                <h2 class="popup-card__title">${escapeHtml(p.title)}</h2>
                <p class="popup-card__meta">${escapeHtml(target)} · ${escapeHtml(popupPeriod(p))} · 순서 ${Number(p.sort_order)}</p>
                ${p.link_url ? `<p class="popup-card__meta popup-card__meta--link" title="${escapeHtml(p.link_url)}">${escapeHtml(p.link_url)}</p>` : ''}
            </div>
            <div class="popup-card__actions">
                <button type="button" class="btn btn-secondary btn-sm" data-action="preview" data-id="${id}">미리보기</button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="edit" data-id="${id}">수정</button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="delete" data-id="${id}">삭제</button>
            </div>
        </li>`;
    }).join('');

    adminPopups.filter((p) => p.has_image).forEach(async (p) => {
        const box = list.querySelector(`[data-thumb="${Number(p.id)}"]`);
        try {
            const src = await SitePopup.loadImage(p);
            popupThumbUrls.push(src);
            const img = document.createElement('img');
            img.src = src;
            img.alt = '';
            box.appendChild(img);
        } catch (_) {
            box.textContent = '이미지 없음';
        }
    });
}

async function onPopupListClick(event) {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;
    const popup = adminPopups.find((p) => String(p.id) === btn.dataset.id);
    if (!popup) return;
    if (btn.dataset.action === 'preview') SitePopup.open([{ ...popup }], { preview: true });
    if (btn.dataset.action === 'edit') openPopupEditor(popup);
    if (btn.dataset.action === 'delete') {
        if (!confirm(`「${popup.title}」 팝업을 삭제할까요? 삭제한 팝업은 되돌릴 수 없습니다.`)) return;
        btn.disabled = true;
        try {
            await api.delete(`/popups/${popup.id}`);
            await loadAdminPopups();
        } catch (err) {
            btn.disabled = false;
            alert('삭제하지 못했습니다. ' + (err.message || ''));
        }
    }
}

function showPopupError(message) {
    const box = popupEl('popupError');
    box.textContent = message;
    box.hidden = !message;
    if (message) box.scrollIntoView({ block: 'nearest' });
}

function setPopupImage(src) {
    if (popupImageSrc) URL.revokeObjectURL(popupImageSrc);
    popupImageSrc = src;
    const img = popupEl('popupImagePreview');
    if (src) img.src = src; else img.removeAttribute('src');
    popupEl('popupImageBox').hidden = !src;
}

function resetPopupImage() {
    popupEditorSeq += 1;
    popupNewFile = null;
    popupImageRemoved = false;
    popupEl('popupImage').value = '';
    setPopupImage('');
}

async function openPopupEditor(popup) {
    editingPopup = popup;
    popupEl('popupForm').reset();
    resetPopupImage();
    showPopupError('');
    popupEl('popupEditorTitle').textContent = popup ? '팝업 수정' : '팝업 등록';
    popupEl('popupTitle').value = popup?.title || '';
    popupEl('popupBody').value = popup?.body || '';
    popupEl('popupLink').value = popup?.link_url || '';
    popupEl('popupLinkLabel').value = popup?.link_label || '';
    popupEl('popupStart').value = popup?.start_date || '';
    popupEl('popupEnd').value = popup?.end_date || '';
    popupEl('popupSort').value = popup?.sort_order ?? 0;
    popupEl('popupActive').checked = popup ? popup.is_active : true;
    if (popup?.school_id) addPopupSchoolOption(popup.school_id, popup.school_name);
    popupEl('popupSchool').value = popup?.school_id ? String(popup.school_id) : '';
    popupEl('popupEditor').showModal();
    popupEl('popupTitle').focus();

    if (popup?.has_image) {
        const seq = popupEditorSeq;
        try {
            const src = await SitePopup.loadImage(popup);
            if (seq === popupEditorSeq) setPopupImage(src); else URL.revokeObjectURL(src);
        } catch (_) {
            if (seq === popupEditorSeq) showPopupError('기존 이미지를 불러오지 못했습니다. 새 이미지를 선택해 주세요.');
        }
    }
}

function onPopupImageChange(event) {
    const file = event.target.files[0];
    if (!file) return;
    let error = '';
    if (!POPUP_IMAGE_TYPES.includes(file.type)) error = '이미지는 JPG, PNG, GIF, WEBP 파일만 올릴 수 있습니다.';
    else if (file.size > POPUP_MAX_BYTES) error = '이미지는 5MB 이하만 올릴 수 있습니다.';
    showPopupError(error);
    if (error) {
        event.target.value = '';
        return;
    }
    popupEditorSeq += 1;
    popupNewFile = file;
    popupImageRemoved = false;
    setPopupImage(URL.createObjectURL(file));
}

function readPopupForm() {
    const value = (id) => popupEl(id).value.trim();
    let link = value('popupLink');
    // www.example.com 처럼 입력하면 https:// 를 붙인다
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(?:[/?#:].*)?$/i.test(link) && !/^[a-z0-9_-]+\.html(?:[?#].*)?$/i.test(link)) {
        link = `https://${link}`;
    }
    return {
        title: value('popupTitle'),
        body: value('popupBody'),
        link_url: link,
        link_label: value('popupLinkLabel'),
        start_date: value('popupStart'),
        end_date: value('popupEnd'),
        sort_order: value('popupSort') || '0',
        is_active: popupEl('popupActive').checked ? 'true' : 'false',
    };
}

function validatePopupForm(f) {
    const hasImage = Boolean(popupNewFile) || Boolean(editingPopup?.has_image && !popupImageRemoved);
    if (!f.title) return '제목을 입력하세요.';
    if (!f.body && !hasImage) return '안내 내용이나 이미지 중 하나는 입력하세요.';
    if (f.link_url) {
        const ok = !/[\s\\]/.test(f.link_url)
            && (/^https?:\/\/[^/]/i.test(f.link_url) || /^\/(?!\/)/.test(f.link_url) || /^[A-Za-z0-9_-]+\.html(?:[?#].*)?$/.test(f.link_url))
            && SitePopup.linkTarget(f.link_url);
        if (!ok) return '링크는 https://로 시작하는 주소나 jobs.html 같은 사이트 내부 주소로 입력하세요.';
    }
    if (f.start_date && f.end_date && f.start_date > f.end_date) return '종료일은 시작일과 같거나 뒤여야 합니다.';
    return '';
}

function previewPopupForm() {
    const f = readPopupForm();
    const error = validatePopupForm(f);
    showPopupError(error);
    if (!error) SitePopup.open([{ ...f, imageSrc: popupImageSrc }], { preview: true });
}

async function savePopup(event) {
    event.preventDefault();
    const f = readPopupForm();
    const error = validatePopupForm(f);
    showPopupError(error);
    if (error) return;

    const form = new FormData();
    Object.entries(f).forEach(([k, v]) => form.append(k, v));
    if (popupIsSystem && !popupEl('popupSchoolField').hidden) form.append('school_id', popupEl('popupSchool').value);
    if (popupNewFile) form.append('image', popupNewFile);
    else if (popupImageRemoved) form.append('remove_image', 'true');

    const btn = popupEl('popupSaveBtn');
    btn.disabled = true;
    btn.textContent = '저장 중...';
    try {
        const res = await fetch(`${api.baseURL}/popups${editingPopup ? `/${editingPopup.id}` : ''}`, {
            method: editingPopup ? 'PUT' : 'POST',
            headers: { Authorization: `Bearer ${api.getToken()}` },
            body: form,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.error || (res.status === 413 ? '이미지 용량이 너무 큽니다. 더 작은 이미지를 선택해 주세요.' : '저장하지 못했습니다.'));
        }
        popupEl('popupEditor').close();
        await loadAdminPopups();
    } catch (err) {
        showPopupError(err instanceof TypeError ? '서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.' : err.message);
    } finally {
        btn.disabled = false;
        btn.textContent = '저장';
    }
}
