// Authentication Management
// REQ-PLT-001: localStorage holds only the JWT ('token'). The user record lives in
// memory (this.user), loaded from GET /api/auth/me on every page load.
const LEGACY_USER_KEYS = ['graduateNetwork_user', 'graduateNetwork_users'];

// bfcache(뒤로가기)로 옛 DOM·메뉴·문구가 보이면 강제 재로드 (페이지 전환 캐시 이슈)
try {
    window.addEventListener('pageshow', (e) => {
        if (e && e.persisted) {
            window.location.reload();
        }
    });
} catch (_) { /* ignore */ }

function decodeJwtPayload(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length < 2) return null;
    try {
        let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4) b64 += '=';
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        return JSON.parse(new TextDecoder().decode(bytes));
    } catch (_) {
        return null;
    }
}

class AuthManager {
    constructor() {
        this.tokenKey = 'token';
        this.user = null;
        this.permissions = null;
        this._permissionsPromise = null;
        this._readyPromise = null;
        this.init();
    }

    init() {
        try {
            LEGACY_USER_KEYS.forEach((k) => localStorage.removeItem(k));
        } catch (_) { /* ignore */ }
        if (this.isLoggedIn()) {
            document.documentElement.classList.add('rbac-pending');
        }
        this.updateAuthUI();
        this.checkAuth();
        this.startIdleWatch();
    }

    /** Resolves with the full /me user (or token payload if /me is unreachable, null if logged out). */
    whenUserLoaded() {
        if (!this._readyPromise) this.checkAuth();
        return this._readyPromise;
    }

    get ready() {
        return this.whenUserLoaded();
    }

    checkAuth() {
        if (!this.isLoggedIn()) {
            this._readyPromise = Promise.resolve(null);
            return this._readyPromise;
        }
        if (this.tokenExpired()) {
            this.clearSession();
            this._readyPromise = Promise.resolve(null);
            return this._readyPromise;
        }
        this._readyPromise = (async () => {
            try {
                const response = await api.auth.getCurrentUser();
                if (response.user) {
                    this.user = { ...response.user };
                    this.updateAuthUI();
                    this.applyPermissionMenus().then(() => {
                        if (window.SchoolBrand) window.SchoolBrand.applyFromUser(this.user);
                    });
                    return this.user;
                }
            } catch (error) {
                if (error && (error.status === 401 || error.code === 'UNAUTHENTICATED')) {
                    this.clearSession();
                    return null;
                }
                console.warn('auth /me failed', error);
            }
            return this.getCurrentUser();
        })();
        return this._readyPromise;
    }

    idleLimitMs() {
        const minutes = Number(window.JJOBB_IDLE_MINUTES || 30);
        return Math.max(1, minutes) * 60 * 1000;
    }

    touchActivity() {
        try { sessionStorage.setItem('jjobb_last_active', String(Date.now())); } catch (_) { /* ignore */ }
    }

    lastActiveAt() {
        try {
            const raw = sessionStorage.getItem('jjobb_last_active');
            return raw ? Number(raw) : Date.now();
        } catch (_) {
            return Date.now();
        }
    }

    startIdleWatch() {
        if (this._idleWatchStarted) return;
        this._idleWatchStarted = true;
        const bump = () => { if (this.isLoggedIn()) this.touchActivity(); };
        ['click', 'keydown', 'mousemove', 'scroll', 'touchstart'].forEach((ev) => {
            window.addEventListener(ev, bump, { passive: true });
        });
        if (this.isLoggedIn()) this.touchActivity();
        this._idleTimer = setInterval(() => this.enforceSessionTimeout(), 15000);
        this.enforceSessionTimeout();
    }

    enforceSessionTimeout() {
        if (!this.isLoggedIn()) return;
        if (this.tokenExpired()) {
            this.clearSession();
            if (!/login\.html/i.test(location.pathname)) {
                alert('로그인이 만료되었습니다. 다시 로그인해주세요.');
                window.location.href = 'login.html';
            }
            return;
        }
        if (Date.now() - this.lastActiveAt() > this.idleLimitMs()) {
            this.clearSession();
            try { sessionStorage.removeItem('jjobb_last_active'); } catch (_) { /* ignore */ }
            if (!/login\.html/i.test(location.pathname)) {
                alert('장시간 활동이 없어 자동 로그아웃되었습니다.');
                window.location.href = 'login.html';
            }
        }
    }

    clearSession() {
        this.user = null;
        this.permissions = null;
        this._permissionsPromise = null;
        try {
            localStorage.removeItem(this.tokenKey);
            LEGACY_USER_KEYS.forEach((k) => localStorage.removeItem(k));
        } catch (_) { /* ignore */ }
        document.documentElement.classList.remove('rbac-pending');
        this.updateAuthUI();
    }

    isLoggedIn() {
        return localStorage.getItem(this.tokenKey) !== null;
    }

    getToken() {
        return localStorage.getItem(this.tokenKey);
    }

    tokenExpired() {
        const payload = decodeJwtPayload(this.getToken());
        if (!payload || !payload.exp) return false;
        return payload.exp * 1000 <= Date.now();
    }

    /** Full user after /me; before that, the minimal JWT payload (id, email, name, user_type, role, school_id). */
    getCurrentUser() {
        if (this.user) return this.user;
        const payload = decodeJwtPayload(localStorage.getItem(this.tokenKey));
        if (!payload || !payload.id) return null;
        return {
            id: payload.id,
            email: payload.email,
            name: payload.name,
            user_type: payload.user_type,
            role: payload.role,
            school_id: payload.school_id ?? null,
            _partial: true,
        };
    }

    /** Merge fresh fields into the in-memory user (never persisted). */
    setUser(user) {
        if (!user) return;
        this.user = { ...(this.user || {}), ...user };
    }

    isStaffAdmin(user = this.getCurrentUser()) {
        if (!user) return false;
        return ['admin', 'system_admin', 'school_admin'].includes(user.user_type)
            || ['system_admin', 'school_admin'].includes(user.role);
    }

    isSystemAdmin(user = this.getCurrentUser()) {
        if (!user) return false;
        return user.user_type === 'admin' || user.user_type === 'system_admin' || user.role === 'system_admin';
    }

    login(userData, token) {
        localStorage.setItem(this.tokenKey, token);
        this.touchActivity();
        this.user = userData ? { ...userData } : null;
        this._readyPromise = Promise.resolve(this.getCurrentUser());
        this.permissions = null;
        this._permissionsPromise = null;
        document.documentElement.classList.add('rbac-pending');
        this.updateAuthUI();
        this.applyPermissionMenus().then(() => {
            if (window.SchoolBrand) {
                window.SchoolBrand.applyFromUser(userData);
            }
        });
    }

    logout() {
        this.clearSession();
        window.location.href = 'index.html';
    }

    menuCodeForHref(href) {
        if (!href) return null;
        const path = href.split('?')[0];
        if (path.includes('company-profile')) return 'jobs';
        if (path.includes('applicant-detail')) return 'applications';
        if (path.includes('admin-permissions')) return 'schools';
        if (path.includes('admin-codes') || path.includes('admin-schools')) return 'schools';
        if (path.includes('admin-users')) return 'users';
        if (path.includes('company-approval')) return 'company_approval';
        if (path.includes('admin-jobs') || path.includes('job-create') || path.includes('job-edit')) return 'jobs';
        if (path.includes('admin-board')) return 'community';
        if (path.includes('admin-popups')) return 'field_trips';
        if (path.includes('admin-announcements') || path.includes('industry-visit') || path.includes('job-fair')) return 'field_trips';
        if (path.includes('counseling-journal') || path.includes('counseling-ledger') || path.includes('counseling-card') || path.includes('counseling.html')) return 'counseling';
        if (path.includes('career.html')) return 'resumes';
        if (path.includes('jobs.html')) return 'jobs';
        if (path.includes('networking')) return 'community';
        return null;
    }

    /** Minimum action for a menu link: data-menu-min="manage|write|read|apply" */
    menuMinAction(link, href) {
        const explicit = link.getAttribute('data-menu-min');
        if (explicit) return explicit;
        const path = (href || '').split('?')[0];
        if (path.includes('admin-permissions')) return 'manage';
        if (path.includes('admin-codes') || path.includes('admin-schools')) return 'write';
        if (path.includes('job-create') || path.includes('job-edit') || path.includes('company-profile')) return 'write';
        return null;
    }

    hasMenuAction(menuCode, action) {
        if (!this.permissions || !this.permissions.menus) return null;
        const entry = this.permissions.menus.find((m) => m.code === menuCode);
        if (!entry) return false;
        return (entry.actions || []).includes(action);
    }

    linkAllowed(link) {
        const href = link.getAttribute('href') || '';
        if (this.isPublicPath(href)) return true;
        const menu = link.getAttribute('data-menu') || this.menuCodeForHref(href);
        if (!menu) return true;
        if (href.split('?')[0].includes('company-profile')) {
            const user = this.getCurrentUser();
            if (!(user && (user.user_type === 'company' || this.isStaffAdmin(user)))) return false;
        }
        const minAction = this.menuMinAction(link, href);
        if (minAction) {
            return this.hasMenuAction(menu, minAction) === true;
        }
        return this.hasMenuAction(menu, 'read')
            || this.hasMenuAction(menu, 'write')
            || this.hasMenuAction(menu, 'manage')
            || this.hasMenuAction(menu, 'apply');
    }

    async ensurePermissions() {
        if (this.permissions) return this.permissions;
        if (this._permissionsPromise) return this._permissionsPromise;
        this._permissionsPromise = api.auth.permissions()
            .then((data) => {
                this.permissions = data;
                return data;
            })
            .catch((err) => {
                this._permissionsPromise = null;
                throw err;
            });
        return this._permissionsPromise;
    }

    async applyPermissionMenus() {
        let user = this.getCurrentUser();
        if (user && user._partial) {
            // JWT 부분 정보에는 is_counselor 등이 없어 메뉴/접근 판단이 틀어짐 — /me 완료 후 판단
            user = (await this.whenUserLoaded()) || this.getCurrentUser();
        }
        if (!user) {
            document.documentElement.classList.remove('rbac-pending');
            return;
        }

        const adminMenuSection = document.getElementById('adminMenuSection');
        // Never show admin chrome until permissions are known (prevents flicker).
        if (adminMenuSection) {
            adminMenuSection.style.display = 'none';
        }

        try {
            await this.ensurePermissions();
        } catch (err) {
            console.warn('permissions load failed', err);
            document.documentElement.classList.remove('rbac-pending');
            return;
        }

        this.ensureJournalMenuLink();
        this.ensureTeacherFormMenuLinks(user);
        this.normalizeAdminMenu();

        const links = document.querySelectorAll('.sidebar-menu a.menu-item, #adminMenuSection a.menu-item');
        links.forEach((link) => {
            const menu = link.getAttribute('data-menu') || this.menuCodeForHref(link.getAttribute('href') || '');
            const roleAllowed = this.roleAllowsHref(user, link.getAttribute('href') || '', link);
            if (roleAllowed === false) {
                link.style.display = 'none';
                link.setAttribute('aria-hidden', 'true');
                return;
            }
            if (!menu) {
                link.style.display = '';
                link.removeAttribute('aria-hidden');
                return;
            }
            const allowed = this.linkAllowed(link);
            if (allowed === false) {
                link.style.display = 'none';
                link.setAttribute('aria-hidden', 'true');
            } else {
                link.style.display = '';
                link.removeAttribute('aria-hidden');
            }
        });

        // 상단 네비도 역할별 숨김 (기업: 진로상담 등)
        document.querySelectorAll('.nav-menu a[href], .main-nav a[href], header nav a[href]').forEach((link) => {
            let href = link.getAttribute('href') || '';
            if (!href || href === '#' || href.startsWith('javascript:')) {
                const m = (link.getAttribute('onclick') || '').match(/navigateWithAuth\([^,]+,\s*['"]([^'"]+)['"]/);
                if (!m) return;
                href = m[1];
            }
            if (this.roleAllowsHref(user, href, link) === false) {
                const li = link.closest('li');
                if (li) {
                    li.style.display = 'none';
                    li.setAttribute('aria-hidden', 'true');
                } else {
                    link.style.display = 'none';
                    link.setAttribute('aria-hidden', 'true');
                }
            }
        });

        this.applyRoleMenuExtras(user);
        this.hideEmptyMenuSections();

        const currentPage = (location.pathname.split('/').pop() || '').toLowerCase();
        if (currentPage && this.roleAllowsHref(user, currentPage, null) === false) {
            location.replace('dashboard.html');
            return;
        }

        if (adminMenuSection) {
            // Admin pages guard with requireStaffAdmin(); teachers with e.g. field_trips:write stay out.
            const canAdmin = this.isStaffAdmin(user) && (this.hasMenuAction('schools', 'write')
                || this.hasMenuAction('schools', 'manage')
                || this.hasMenuAction('users', 'write')
                || this.hasMenuAction('users', 'manage')
                || this.hasMenuAction('company_approval', 'read')
                || this.hasMenuAction('company_approval', 'write')
                || this.hasMenuAction('jobs', 'manage')
                || this.hasMenuAction('community', 'manage')
                || this.hasMenuAction('stats', 'read'));
            adminMenuSection.classList.remove('rbac-pending');
            adminMenuSection.style.display = canAdmin ? 'block' : 'none';
        }

        document.documentElement.classList.remove('rbac-pending');
        document.documentElement.classList.add('rbac-ready');
    }

    /** 페이지마다 상담일지 유무가 달라 깜빡이던 문제 — 진로상담 옆에 항상 삽입 후 역할로 표시 */
    ensureJournalMenuLink() {
        const counseling = document.getElementById('counselingMenu')
            || document.querySelector('.sidebar-menu a[href="counseling.html"]');
        if (!counseling || !counseling.parentElement) return;
        let journal = document.getElementById('journalMenu');
        if (!journal) {
            journal = document.createElement('a');
            journal.href = 'counseling-journal.html';
            journal.className = 'menu-item';
            journal.id = 'journalMenu';
            journal.setAttribute('data-menu', 'counseling');
            journal.innerHTML = '<span class="icon" data-icon="journal" aria-hidden="true"></span><span>상담일지</span>';
            counseling.insertAdjacentElement('afterend', journal);
            if (window.MenuIcons && typeof window.MenuIcons.apply === 'function') {
                try { window.MenuIcons.apply(journal); } catch (_) { /* ignore */ }
            }
        }
        this.applyJournalMenuLabel(this.getCurrentUser());
    }

    /** 학생·졸업생: 「내 상담 내역」(열람). 교사·관리자: 「상담일지」(작성) — REQ-CNS-006 / P1 */
    applyJournalMenuLabel(user) {
        const journal = document.getElementById('journalMenu');
        if (!journal) return;
        const type = user && (user.user_type || user.role);
        const isOwnView = type === 'student' || type === 'graduate';
        const label = isOwnView ? '내 상담 내역' : '상담일지';
        const span = journal.querySelector('span:not(.icon)');
        if (span) span.textContent = label;
        else journal.innerHTML = `<span class="icon" data-icon="journal" aria-hidden="true"></span><span>${label}</span>`;
    }

    /** REQ-CNS-010/JOB-008: 상담대장·기업방문카드 사이드바 링크 (표시 여부는 roleAllowsHref) */
    ensureTeacherFormMenuLinks(user) {
        if (!user) return;
        const type = user.user_type || user.role;
        const isCompany = type === 'company';
        if (!(type === 'teacher' || isCompany || this.isStaffAdmin(user))) return;
        let anchor = document.getElementById('journalMenu')
            || document.getElementById('counselingMenu')
            || document.querySelector('.sidebar-menu a[href="counseling.html"]')
            || document.querySelector('.sidebar-menu a[href="jobs.html"]');
        if (!anchor || !anchor.parentElement) return;
        const defs = [
            { id: 'ledgerMenu', href: 'counseling-ledger.html', icon: 'journal', label: '상담대장', menu: 'counseling' },
            { id: 'visitCardMenu', href: 'visit-card.html', icon: 'company', label: '기업방문카드' },
        ];
        defs.forEach((d) => {
            if (isCompany && d.id === 'ledgerMenu') return;
            let el = document.getElementById(d.id);
            if (!el) {
                el = document.createElement('a');
                el.href = d.href;
                el.className = 'menu-item';
                el.id = d.id;
                if (d.menu) el.setAttribute('data-menu', d.menu);
                el.innerHTML = `<span class="icon" data-icon="${d.icon}" aria-hidden="true"></span><span>${d.label}</span>`;
                anchor.insertAdjacentElement('afterend', el);
                if (window.MenuIcons && typeof window.MenuIcons.apply === 'function') {
                    try { window.MenuIcons.apply(el); } catch (_) { /* ignore */ }
                }
            }
            anchor = el;
        });
    }

    /** 일반 페이지의 관리자 메뉴를 관리자 페이지(admin-*.html)와 같은 목록·권한 기준으로 통일 */
    normalizeAdminMenu() {
        const section = document.getElementById('adminMenuSection');
        if (!section || section.dataset.normalized === '1') return;
        const defs = [
            ['admin-users.html', 'users', 'write', 'users', '회원 관리'],
            ['admin-permissions.html', 'schools', 'manage', 'lock', '권한 매트릭스'],
            ['admin-jobs.html', 'jobs', 'manage', 'jobs', '채용공고 관리'],
            ['admin-board.html', 'community', 'manage', 'board', '게시판 관리'],
            ['admin-codes.html', 'schools', 'write', 'settings', '코드 관리'],
            ['admin-announcements.html', 'field_trips', 'write', 'announce', '공지사항 관리'],
            ['admin-success-stories.html', '', '', 'board', '성공 스토리'],
            ['admin-popups.html', 'field_trips', 'write', 'bell', '팝업 관리'],
        ];
        section.querySelectorAll('a.menu-item').forEach((a) => a.remove());
        defs.forEach(([href, menu, min, icon, label]) => {
            const a = document.createElement('a');
            a.href = href;
            a.className = 'menu-item';
            if (menu) a.setAttribute('data-menu', menu);
            if (min) a.setAttribute('data-menu-min', min);
            a.innerHTML = `<span class="icon" data-icon="${icon}" aria-hidden="true"></span><span>${label}</span>`;
            section.appendChild(a);
            if (window.MenuIcons && typeof window.MenuIcons.apply === 'function') {
                try { window.MenuIcons.apply(a); } catch (_) { /* ignore */ }
            }
        });
        section.dataset.normalized = '1';
    }

    /** 기업 메뉴(공고 등록·기업 프로필)를 대시보드 외 페이지에도 동일하게 삽입 */
    ensureCompanyMenuLinks() {
        const jobsLink = document.querySelector('.sidebar-menu a.menu-item[href="jobs.html"]');
        if (!jobsLink || !jobsLink.parentElement) return;
        const here = (location.pathname.split('/').pop() || '').toLowerCase();
        const defs = [
            { id: 'companyJobCreateMenu', href: 'job-create.html', icon: 'create', label: '공고 등록', menu: 'jobs' },
            { id: 'companyProfileMenu', href: 'company-profile.html', icon: 'company', label: '기업 프로필' },
        ];
        let anchor = jobsLink;
        defs.forEach((d) => {
            let el = document.getElementById(d.id);
            if (!el) {
                el = document.createElement('a');
                el.href = d.href;
                el.className = 'menu-item';
                el.id = d.id;
                if (d.menu) el.setAttribute('data-menu', d.menu);
                el.innerHTML = `<span class="icon" data-icon="${d.icon}" aria-hidden="true"></span><span>${d.label}</span>`;
                anchor.insertAdjacentElement('afterend', el);
                if (window.MenuIcons && typeof window.MenuIcons.apply === 'function') {
                    try { window.MenuIcons.apply(el); } catch (_) { /* ignore */ }
                }
            }
            if (here === d.href) el.classList.add('active');
            anchor = el;
        });
    }

    /** 하위 메뉴가 모두 숨겨진 구분 제목(예: 공지사항) 숨김 */
    hideEmptyMenuSections() {
        document.querySelectorAll('.sidebar-menu > div:not(#adminMenuSection)').forEach((divider) => {
            if (!divider.querySelector('p')) return;
            let n = divider.nextElementSibling;
            let anyVisible = false;
            while (n && !(n.tagName === 'DIV')) {
                if (n.matches('a.menu-item') && n.style.display !== 'none') {
                    anyVisible = true;
                    break;
                }
                n = n.nextElementSibling;
            }
            divider.style.display = anyVisible ? '' : 'none';
        });
    }

    /** REQ-PLT-008: 로그인 없이 열람하는 페이지 (RBAC·리다이렉트 대상 아님) */
    isPublicPath(href) {
        const path = (href || '').split('?')[0].split('#')[0].toLowerCase();
        return ['help.html', 'index.html', 'login.html', 'register.html'].some((p) => path === p || path.endsWith('/' + p));
    }

    /**
     * 역할별 메뉴 허용. false면 숨김, true/undefined면 RBAC 계속.
     * 기업: 진로상담·상담일지·경력·교육·자격증·JJOBB 밴드 불필요.
     */
    roleAllowsHref(user, href, link) {
        if (!user) return true;
        const path = (href || '').split('?')[0];
        // REQ-PLT-008: 도움말은 항상 공개 — 역할 숨김 대상 아님
        if (this.isPublicPath(path)) return true;
        const type = user.user_type || user.role;
        const isCompany = type === 'company';
        const isTeacher = type === 'teacher';
        const isGraduateOrStudent = type === 'graduate' || type === 'student';

        if (isCompany) {
            const companyHidden = [
                'counseling.html',
                'counseling-journal.html',
                'career.html',
                'education-programs.html',
                'certification-support.html',
                'networking.html',
            ];
            if (companyHidden.some((p) => path.endsWith(p))) return false;
            if (link && (link.id === 'counselingMenu' || link.id === 'journalMenu' || link.id === 'careerMenu')) {
                return false;
            }
        }

        if (isTeacher && !user.is_counselor && !this.isStaffAdmin(user)
            && (path.endsWith('counseling.html') || (link && link.id === 'counselingMenu'))) {
            return false;
        }

        if (path.endsWith('counseling-journal.html') || (link && link.id === 'journalMenu')) {
            if (isCompany) return false;
            if (isTeacher && !user.is_counselor && !this.isStaffAdmin(user)) return false;
            // 졸업생·재학생: 본인 열람만(메뉴 라벨「내 상담 내역」). 교사·관리자: 작성 메뉴「상담일지」
        }

        // REQ-CNS-010: 상담대장 — 상담교사·관리자만.
        // REQ-JOB-008: 기업방문카드 메뉴 — 관리자만. 화면은 관리자 + 기업(job-create.html 작성 버튼으로 진입)
        if (path.endsWith('counseling-ledger.html') || (link && link.id === 'ledgerMenu')) {
            if (!(this.isStaffAdmin(user) || (isTeacher && user.is_counselor))) return false;
        }
        if (link && link.id === 'visitCardMenu' && !this.isStaffAdmin(user)) return false;
        if (path.endsWith('visit-card.html') && !(this.isStaffAdmin(user) || isCompany)) return false;
        if (path.endsWith('admin-success-stories.html') && !this.isStaffAdmin(user)) return false;
        if (path.endsWith('admin-popups.html') && !this.isStaffAdmin(user)) return false;

        if (!isCompany && link && (link.id === 'companyJobCreateMenu' || link.id === 'companyProfileMenu')) {
            return false;
        }

        if (!isGraduateOrStudent && (path.endsWith('career.html') || (link && link.id === 'careerMenu'))) {
            return false;
        }

        if ((isGraduateOrStudent || isTeacher) && path.endsWith('job-create.html')) return false;
        if ((isGraduateOrStudent || isTeacher) && path.endsWith('company-profile.html')) return false;

        return true;
    }

    applyRoleMenuExtras(user) {
        if (!user) return;
        this.applyJournalMenuLabel(user);
        const type = user.user_type || user.role;
        if (type === 'company') this.ensureCompanyMenuLinks();
        const companyProfileMenu = document.getElementById('companyProfileMenu');
        const companyJobCreateMenu = document.getElementById('companyJobCreateMenu');
        if (type === 'company') {
            if (companyProfileMenu) {
                companyProfileMenu.style.display = '';
                companyProfileMenu.removeAttribute('aria-hidden');
            }
            if (companyJobCreateMenu) {
                companyJobCreateMenu.style.display = '';
                companyJobCreateMenu.removeAttribute('aria-hidden');
            }
        }
    }

    /** Display label for badges/menus (admin → 시스템 관리자) */
    roleDisplayLabel(user = this.getCurrentUser()) {
        if (window.RoleLabels) return RoleLabels.displayRoleLabel(user);
        if (!user) return '';
        if (user.user_type === 'admin' || user.user_type === 'system_admin' || user.role === 'system_admin') {
            return '시스템 관리자';
        }
        return user.user_type || '';
    }

    updateAuthUI() {
        const user = this.getCurrentUser();
        const authButtons = document.getElementById('authButtons');
        const userMenu = document.getElementById('userMenu');
        const userName = document.getElementById('userName');

        if (user) {
            if (authButtons) authButtons.style.display = 'none';
            if (userMenu) userMenu.style.display = 'flex';
            if (userName && user.name) userName.textContent = user.name;
            // Do NOT reveal adminMenuSection here — wait for applyPermissionMenus.
        } else {
            if (authButtons) authButtons.style.display = 'flex';
            if (userMenu) userMenu.style.display = 'none';
            const adminMenuSection = document.getElementById('adminMenuSection');
            if (adminMenuSection) adminMenuSection.style.display = 'none';
        }
    }

    requireAuth() {
        if (!this.isLoggedIn()) {
            alert('로그인이 필요한 서비스입니다.');
            const returnUrl = encodeURIComponent(window.location.pathname + window.location.search);
            window.location.href = 'login.html?returnUrl=' + returnUrl;
            return false;
        }
        return true;
    }

    requireStaffAdmin() {
        if (!this.requireAuth()) return false;
        if (!this.isStaffAdmin()) {
            alert('관리자만 접근할 수 있습니다.');
            window.location.href = 'dashboard.html';
            return false;
        }
        return true;
    }
}

const auth = new AuthManager();

function logout() {
    if (confirm('로그아웃 하시겠습니까?')) {
        auth.logout();
    }
}

function navigateToService(url) {
    if (auth.isLoggedIn()) {
        window.location.href = url;
    } else {
        alert('로그인이 필요한 서비스입니다.');
        window.location.href = 'login.html?returnUrl=' + encodeURIComponent(url);
    }
}

const PLATFORM_SLOGAN = '전북 직업계고 졸업생 취업 네트워크';

/** 모든 페이지 헤더 로고 옆 문구를 동일하게 (학교명 대신 플랫폼 슬로건) */
function ensureBrandSlogan() {
    const logo = document.querySelector('header .logo');
    if (!logo || !logo.querySelector('.logo-img')) return;
    let label = logo.querySelector('.logo-tagline, #schoolContextLabel, .school-context-label');
    if (!label) {
        label = document.createElement('span');
        logo.appendChild(label);
    }
    label.className = 'logo-tagline';
    label.textContent = PLATFORM_SLOGAN;
    label.hidden = false;
}

/** 헤더·사이드바 JJOBB 로고 → 홈(index.html). 가능하면 <a>로 교체 */
function ensureLogoHomeLink() {
    document.querySelectorAll('header .logo, .content-header .logo').forEach((logo) => {
        linkifyLogo(logo);
    });
    // admin 등 사이드바만 있는 페이지: 상단에 홈 로고 삽입
    const sidebar = document.querySelector('.dashboard-container > aside.sidebar');
    if (sidebar && !document.querySelector('header#mainHeader .logo') && !sidebar.querySelector('.sidebar-home-logo')) {
        const brand = document.createElement('a');
        brand.className = 'sidebar-home-logo';
        brand.href = 'index.html';
        brand.setAttribute('aria-label', 'JJOBB 홈');
        brand.innerHTML = '<img src="images/logo-jjobb.png?v=20261228" alt="JJOBB" class="logo-img" width="126" height="32">';
        brand.style.cssText = 'display:flex;align-items:center;padding:1rem 1.25rem 0.5rem;text-decoration:none;';
        sidebar.insertBefore(brand, sidebar.firstChild);
    }
    // register 등 auth-buttons만 있는 페이지
    document.querySelectorAll('.logo').forEach((logo) => {
        if (!logo.closest('header') && !logo.classList.contains('sidebar-home-logo')) return;
        linkifyLogo(logo);
    });
}

function linkifyLogo(logo) {
    if (!logo || !logo.querySelector('.logo-img')) return;
    if (logo.tagName === 'A') {
        logo.setAttribute('href', 'index.html');
        logo.setAttribute('aria-label', 'JJOBB 홈');
        return;
    }
    if (logo.dataset.homeLinked === '1') return;
    const anchor = document.createElement('a');
    anchor.href = 'index.html';
    anchor.className = logo.className || 'logo';
    anchor.setAttribute('aria-label', 'JJOBB 홈');
    while (logo.firstChild) anchor.appendChild(logo.firstChild);
    logo.parentNode.replaceChild(anchor, logo);
    anchor.dataset.homeLinked = '1';
}

/** 헤더/콘텐츠헤더 인앱 알림 벨 — 유저명·로그아웃 바로 왼쪽 */
async function initHeaderNotifications() {
    if (!auth.isLoggedIn()) return;
    const userMenu = document.getElementById('userMenu')
        || document.querySelector('header .user-menu')
        || document.querySelector('.content-header .user-info');
    if (!userMenu || !userMenu.parentNode) return;
    let wrap = document.getElementById('headerNotifyWrap');
    if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'headerNotifyWrap';
        wrap.className = 'header-notify-wrap';
        wrap.innerHTML = `
            <button type="button" id="headerNotifyBtn" class="header-notify-btn" aria-label="알림" aria-expanded="false">
                <span class="header-notify-icon" aria-hidden="true">🔔</span>
                <span id="headerNotifyBadge" class="header-notify-badge" hidden>0</span>
            </button>
            <div id="headerNotifyPanel" class="header-notify-panel" hidden role="dialog" aria-label="알림 목록">
                <div class="header-notify-head">
                    <strong>알림</strong>
                    <button type="button" id="headerNotifyReadAll" class="header-notify-readall">모두 읽음</button>
                </div>
                <div id="headerNotifyList" class="header-notify-list"></div>
            </div>`;
        // user-menu 안 맨 앞(이름·로그아웃 옆). content-header .user-info도 동일
        if (userMenu.classList.contains('user-menu') || userMenu.classList.contains('user-info')) {
            userMenu.insertBefore(wrap, userMenu.firstChild);
            userMenu.classList.add('has-notify');
        } else {
            userMenu.parentNode.insertBefore(wrap, userMenu);
        }
        const btn = wrap.querySelector('#headerNotifyBtn');
        const panel = wrap.querySelector('#headerNotifyPanel');
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const open = panel.hidden;
            panel.hidden = !open;
            btn.setAttribute('aria-expanded', open ? 'true' : 'false');
            if (open) refreshHeaderNotifications();
        });
        wrap.querySelector('#headerNotifyReadAll').addEventListener('click', async (e) => {
            e.stopPropagation();
            try {
                await api.notifications.markAllRead();
                await refreshHeaderNotifications();
            } catch (_) { /* ignore */ }
        });
        document.addEventListener('click', (e) => {
            if (!wrap.contains(e.target)) {
                panel.hidden = true;
                btn.setAttribute('aria-expanded', 'false');
            }
        });
    }
    await refreshHeaderNotifications();
}

async function refreshHeaderNotifications() {
    const list = document.getElementById('headerNotifyList');
    const badge = document.getElementById('headerNotifyBadge');
    if (!list || !badge) return;
    try {
        const data = await api.notifications.list();
        const items = data.notifications || [];
        const unread = typeof data.unread_count === 'number'
            ? data.unread_count
            : items.filter((n) => !n.is_read).length;
        if (unread > 0) {
            badge.hidden = false;
            badge.textContent = unread > 99 ? '99+' : String(unread);
        } else {
            badge.hidden = true;
        }
        if (!items.length) {
            list.innerHTML = '<p class="header-notify-empty">새 알림이 없습니다.</p>';
            return;
        }
        list.innerHTML = items.slice(0, 12).map((n) => {
            const link = n.link ? escapeHtml(safeUrl(n.link)) : '';
            const title = escapeHtml(n.title || '알림');
            const msg = escapeHtml(n.message);
            return `<button type="button" class="header-notify-item${n.is_read ? '' : ' is-unread'}" data-id="${n.id}" data-link="${link}">
                <strong>${title}</strong>
                <span>${msg}</span>
            </button>`;
        }).join('');
        list.querySelectorAll('.header-notify-item').forEach((el) => {
            el.addEventListener('click', async () => {
                const id = el.getAttribute('data-id');
                const link = el.getAttribute('data-link');
                try { if (id) await api.notifications.markRead(id); } catch (_) { /* ignore */ }
                if (link) window.location.href = link;
                else refreshHeaderNotifications();
            });
        });
    } catch (err) {
        list.innerHTML = '<p class="header-notify-empty">알림을 불러오지 못했습니다.</p>';
    }
}

window.initHeaderNotifications = initHeaderNotifications;

document.addEventListener('DOMContentLoaded', function() {
    ensureBrandSlogan();
    ensureLogoHomeLink();
    auth.updateAuthUI();
    if (auth.isLoggedIn()) {
        auth.applyPermissionMenus();
        initHeaderNotifications();
    } else {
        document.documentElement.classList.remove('rbac-pending');
    }
});
