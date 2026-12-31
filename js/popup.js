// 팝업 안내문 표시 (REQ-IAM-009, REQ-PLT-007)
// <script src="js/popup.js" data-auto> 이면 페이지를 열 때 자동으로 띄운다.
// 닫은 기록은 팝업 번호만 쿠키·sessionStorage에 둔다 (REQ-PLT-001: localStorage 미사용).
(function () {
    const COOKIE = 'jjobb_popup_hidden';
    const SESSION_KEY = 'jjobb_popup_closed';
    const auto = document.currentScript && document.currentScript.hasAttribute('data-auto');

    function todayKst() {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
        }).format(new Date());
    }

    function readHiddenToday() {
        const raw = document.cookie.split('; ').find((c) => c.startsWith(COOKIE + '='));
        if (!raw) return [];
        const [date, ids] = decodeURIComponent(raw.slice(COOKIE.length + 1)).split('|');
        return date === todayKst() && ids ? ids.split('.') : [];
    }

    function hideToday(ids) {
        const all = [...new Set([...readHiddenToday(), ...ids.map(String)])];
        const value = encodeURIComponent(`${todayKst()}|${all.join('.')}`);
        const secure = location.protocol === 'https:' ? '; Secure' : '';
        document.cookie = `${COOKIE}=${value}; Max-Age=86400; Path=/; SameSite=Lax${secure}`;
    }

    function readClosed() {
        try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || '[]'); } catch (_) { return []; }
    }

    function rememberClosed(ids) {
        try {
            sessionStorage.setItem(SESSION_KEY, JSON.stringify([...new Set([...readClosed(), ...ids.map(String)])]));
        } catch (_) { /* ignore */ }
    }

    function authHeaders() {
        const token = api.getToken();
        return token ? { Authorization: `Bearer ${token}` } : {};
    }

    async function loadImage(popup) {
        if (popup.imageSrc) return popup.imageSrc;
        if (!popup.has_image) return '';
        const url = `${api.baseURL}/popups/${encodeURIComponent(popup.id)}/image?v=${encodeURIComponent(popup.updated_at || '')}`;
        if (popup.is_public) return url;
        const res = await fetch(url, { headers: authHeaders() });
        if (!res.ok) throw new Error('이미지를 불러오지 못했습니다');
        return URL.createObjectURL(await res.blob());
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    function linkTarget(value) {
        if (!value) return null;
        const href = safeUrl(value);
        if (href === '#') return null;
        return { href, external: new URL(href, location.href).origin !== location.origin };
    }

    function applyLink(anchor, target) {
        anchor.href = target.href;
        if (target.external) {
            anchor.target = '_blank';
            anchor.rel = 'noopener noreferrer';
        }
    }

    function open(popups, { preview = false } = {}) {
        if (!popups.length) return null;
        const dialog = el('dialog', 'site-popup');
        dialog.setAttribute('aria-labelledby', 'sitePopupTitle');
        const scroll = el('div', 'site-popup__scroll');
        dialog.appendChild(scroll);

        let index = 0;
        const counter = el('span');
        counter.setAttribute('aria-live', 'polite');

        function render() {
            const popup = popups[index];
            const target = linkTarget(popup.link_url);
            scroll.replaceChildren();

            if (popup.has_image || popup.imageSrc) {
                const media = el(target ? 'a' : 'div', 'site-popup__media');
                if (target) applyLink(media, target);
                const img = el('img');
                img.alt = popup.title;
                media.appendChild(img);
                scroll.appendChild(media);
                if (!popup._image) popup._image = loadImage(popup);
                popup._image.then((src) => { img.src = src; }).catch(() => media.remove());
                img.addEventListener('error', () => media.remove());
            }

            const content = el('div', 'site-popup__content');
            const title = el('h2', 'site-popup__title', popup.title);
            title.id = 'sitePopupTitle';
            content.appendChild(title);
            if (popup.body) content.appendChild(el('p', 'site-popup__body', popup.body));
            if (target) {
                const link = el('a', 'btn btn-primary site-popup__link', popup.link_label || '자세히 보기');
                applyLink(link, target);
                content.appendChild(link);
            }
            scroll.appendChild(content);
            scroll.scrollTop = 0;
            counter.textContent = `${index + 1} / ${popups.length}`;
        }

        if (popups.length > 1) {
            const pager = el('div', 'site-popup__pager');
            const step = (label, aria, delta) => {
                const btn = el('button', '', label);
                btn.type = 'button';
                btn.setAttribute('aria-label', aria);
                btn.addEventListener('click', () => {
                    index = (index + delta + popups.length) % popups.length;
                    render();
                });
                return btn;
            };
            pager.append(step('‹', '이전 팝업', -1), counter, step('›', '다음 팝업', 1));
            dialog.appendChild(pager);
        }

        const footer = el('div', 'site-popup__footer');
        const hide = el('input');
        hide.type = 'checkbox';
        if (preview) {
            footer.appendChild(el('span', '', '미리보기'));
        } else {
            const label = el('label', 'site-popup__hide');
            label.append(hide, el('span', '', '오늘 하루 보지 않기'));
            footer.appendChild(label);
        }
        const close = el('button', 'site-popup__close', '닫기');
        close.type = 'button';
        close.addEventListener('click', () => dialog.close());
        footer.appendChild(close);
        dialog.appendChild(footer);

        const remember = () => {
            if (preview) return;
            const ids = popups.map((p) => p.id);
            rememberClosed(ids);
            if (hide.checked) hideToday(ids);
        };
        // 같은 탭에서 링크로 이동하면 close 이벤트가 없으므로 먼저 기록한다
        scroll.addEventListener('click', (e) => { if (e.target.closest('a')) remember(); });
        dialog.addEventListener('close', () => {
            remember();
            popups.forEach((p) => {
                if (p._image && !p.is_public && !p.imageSrc) p._image.then((src) => URL.revokeObjectURL(src)).catch(() => {});
                delete p._image;
            });
            dialog.remove();
        });

        render();
        document.body.appendChild(dialog);
        dialog.showModal();
        close.focus();
        return dialog;
    }

    async function fetchLive() {
        let res = await fetch(`${api.baseURL}/popups`, { headers: authHeaders() });
        if (res.status === 401) res = await fetch(`${api.baseURL}/popups`);
        if (!res.ok) return [];
        return (await res.json()).popups || [];
    }

    async function autoOpen() {
        try {
            if (typeof auth !== 'undefined' && auth.isLoggedIn()) await auth.whenUserLoaded();
            const skipped = new Set([...readHiddenToday(), ...readClosed()]);
            const popups = (await fetchLive()).filter((p) => !skipped.has(String(p.id)));
            open(popups);
        } catch (err) {
            console.warn('팝업을 불러오지 못했습니다:', err.message);
        }
    }

    window.SitePopup = { open, loadImage, linkTarget };
    if (auto) document.addEventListener('DOMContentLoaded', autoOpen);
})();
