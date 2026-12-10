// 교사 양식(상담카드·상담대장·기업체방문조사카드) 공통 헬퍼 — REQ-DOC-001
// 업무 데이터는 저장하지 않는다(localStorage 미사용, JWT 는 api.js/auth.js 가 관리).
(function (global) {
    function esc(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function toast(msg, isError) {
        let el = document.getElementById('formSheetToast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'formSheetToast';
            el.setAttribute('role', 'status');
            el.style.cssText = 'position:fixed;bottom:2rem;right:2rem;color:#fff;padding:0.8rem 1.4rem;border-radius:8px;font-size:0.9rem;z-index:9999;opacity:0;transition:opacity .3s;max-width:80vw;';
            document.body.appendChild(el);
        }
        el.style.background = isError ? '#b91c1c' : '#1e3a8a';
        el.textContent = msg;
        el.style.opacity = '1';
        clearTimeout(el._t);
        el._t = setTimeout(() => { el.style.opacity = '0'; }, isError ? 4500 : 2500);
    }

    /** API 미배포(404/501)·네트워크 실패를 토스트로 안내 */
    function errMessage(e, fallback) {
        if (!e) return fallback || '요청 실패';
        if (e.code === 'NETWORK' || e.message === 'NETWORK') return '서버에 연결할 수 없습니다.';
        if (e.status === 404) return '서버에 아직 해당 기능(API)이 배포되지 않았습니다.';
        return e.message || fallback || '요청 실패';
    }

    function isTeacherOrAdmin(user) {
        return !!user && (user.user_type === 'teacher' || auth.isStaffAdmin(user));
    }

    /** counseling:manage 권한 (양식 관리 진입) */
    async function canManageForms() {
        try {
            await auth.ensurePermissions();
            return auth.hasMenuAction('counseling', 'manage') === true;
        } catch (_) {
            return false;
        }
    }

    /** 인증 헤더가 필요한 파일을 blob URL 로 변환(미리보기용) */
    async function fileBlobUrl(fileId) {
        try {
            const token = auth.isLoggedIn() ? localStorage.getItem('token') : null;
            const res = await fetch(API_BASE_URL + '/files/' + encodeURIComponent(fileId), {
                headers: token ? { Authorization: 'Bearer ' + token } : {},
            });
            if (!res.ok) return '';
            return URL.createObjectURL(await res.blob());
        } catch (_) {
            return '';
        }
    }

    function modeLabel(mode) {
        if (mode === 'online') return '온라인';
        if (mode === 'offline') return '오프라인';
        return '-';
    }

    /**
     * 템플릿 항목(관리자 추가 항목)을 입력 요소로 렌더.
     * item: { item_key, label, field_type, options[], required }
     */
    function customFieldHtml(item) {
        const key = esc(item.item_key);
        const opts = Array.isArray(item.options) ? item.options : [];
        const optLabel = (o) => esc(typeof o === 'object' ? (o.label ?? o.value) : o);
        const optValue = (o) => esc(typeof o === 'object' ? (o.value ?? o.label) : o);
        switch (item.field_type) {
        case 'textarea':
            return `<textarea data-custom="${key}" rows="2"></textarea>`;
        case 'date':
            return `<input type="date" data-custom="${key}">`;
        case 'checkbox_group':
            return `<div class="fs-checks" data-custom-group="${key}">${opts.map((o) =>
                `<label><input type="checkbox" value="${optValue(o)}">${optLabel(o)}</label>`).join('')}</div>`;
        case 'radio':
            return `<div class="fs-checks" data-custom-radio="${key}">${opts.map((o) =>
                `<label><input type="radio" name="custom_${key}" value="${optValue(o)}">${optLabel(o)}</label>`).join('')}</div>`;
        default:
            return `<input type="text" data-custom="${key}">`;
        }
    }

    function collectCustom(root) {
        const out = {};
        root.querySelectorAll('[data-custom]').forEach((el) => { out[el.getAttribute('data-custom')] = el.value; });
        root.querySelectorAll('[data-custom-group]').forEach((g) => {
            out[g.getAttribute('data-custom-group')] = [...g.querySelectorAll('input:checked')].map((i) => i.value);
        });
        root.querySelectorAll('[data-custom-radio]').forEach((g) => {
            out[g.getAttribute('data-custom-radio')] = g.querySelector('input:checked')?.value || '';
        });
        return out;
    }

    function fillCustom(root, custom) {
        Object.entries(custom || {}).forEach(([k, v]) => {
            const sel = (a) => root.querySelector(`[${a}="${(window.CSS && CSS.escape) ? CSS.escape(k) : k}"]`);
            const single = sel('data-custom');
            if (single) { single.value = v ?? ''; return; }
            const group = sel('data-custom-group');
            if (group) {
                const set = new Set(Array.isArray(v) ? v : []);
                group.querySelectorAll('input').forEach((i) => { i.checked = set.has(i.value); });
                return;
            }
            const radio = sel('data-custom-radio');
            if (radio) radio.querySelectorAll('input').forEach((i) => { i.checked = i.value === v; });
        });
    }

    global.FormSheet = { esc, toast, errMessage, isTeacherOrAdmin, canManageForms, fileBlobUrl, modeLabel, customFieldHtml, collectCustom, fillCustom };
})(window);
