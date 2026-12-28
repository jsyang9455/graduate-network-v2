// Dashboard functionality
document.addEventListener('DOMContentLoaded', async function() {
    // Check authentication
    if (!auth.requireAuth()) {
        return;
    }

    // Full /me user (is_counselor, school) — falls back to the JWT payload if /me is unreachable
    const user = await auth.whenUserLoaded();
    if (!user) {
        window.location.href = 'login.html';
        return;
    }
    
    // Update welcome message
    const welcomeMessage = document.getElementById('welcomeMessage');
    const welcomeSubtext = document.getElementById('welcomeSubtext');
    if (welcomeMessage && user) {
        welcomeMessage.textContent = `환영합니다, ${user.name}님!`;
        
        const hour = new Date().getHours();
        let greeting = '좋은 하루 되세요';
        if (hour < 12) greeting = '좋은 아침입니다';
        else if (hour < 18) greeting = '좋은 오후입니다';
        else greeting = '좋은 저녁입니다';
        
        if (welcomeSubtext) {
            welcomeSubtext.textContent = greeting;
        }
    }

    // Show appropriate dashboard based on user type
    if (window.SchoolBrand) {
        SchoolBrand.apply(user);
    }
    
    if (user && auth.isSystemAdmin(user)) {
        showAdminDashboard();
    } else if (user && user.user_type === 'company') {
        showCompanyDashboard();
        hideStudentMenuItems();
    } else if (user && user.user_type === 'teacher') {
        showTeacherDashboard();
    } else {
        // student, graduate, or other types
        showDefaultDashboard();
    }

    // Setup event listeners
    setupJobApplications();
    loadEmploymentStats();
});

async function loadEmploymentStats() {
    const body = document.getElementById('employmentStatsBody');
    if (!body) return;
    try {
        const stats = await api.stats.employment();
        if (stats.scope === 'self') {
            const s = stats.by_status || {};
            body.innerHTML = `
                <div class="stat-card"><div class="stat-info"><h3>${stats.applications_total || 0}</h3><p>내 지원</p></div></div>
                <div class="stat-card"><div class="stat-info"><h3>${s.pending || 0}</h3><p>접수</p></div></div>
                <div class="stat-card"><div class="stat-info"><h3>${s.interviewed || 0}</h3><p>면접</p></div></div>
                <div class="stat-card"><div class="stat-info"><h3>${s.accepted || 0}</h3><p>합격</p></div></div>`;
            return;
        }
        const s = stats.by_status || {};
        body.innerHTML = `
            <div class="stat-card"><div class="stat-info"><h3>${escapeHtml(stats.employment_rate) || '0%'}</h3><p>취업률</p></div></div>
            <div class="stat-card"><div class="stat-info"><h3>${stats.employed_seekers || stats.employed_graduates || 0}/${stats.seekers || stats.graduates || 0}</h3><p>합격 학생·졸업생</p></div></div>
            <div class="stat-card"><div class="stat-info"><h3>${stats.applications_total || 0}</h3><p>지원 건수</p></div></div>
            <div class="stat-card"><div class="stat-info"><h3>${s.accepted || 0}</h3><p>합격</p></div></div>`;
    } catch (err) {
        body.innerHTML = `<p style="text-align:center;color:#6b7280;padding:1rem;">통계를 불러오지 못했습니다.</p>`;
    }
}

function showDefaultDashboard() {
    const defaultDashboard = document.getElementById('defaultDashboard');
    const companyDashboard = document.getElementById('companyDashboard');
    
    if (defaultDashboard) defaultDashboard.style.display = 'block';
    if (companyDashboard) companyDashboard.style.display = 'none';
    
    // Load student/graduate dashboard data
    loadStudentStats();
    loadRecommendedJobs();
    loadRecentNews();
    loadEducationPrograms();
    loadInAppNotifications();
}

function hideStudentMenuItems() {
    // Hide counseling / career / journal for company users; show company tools
    const counselingMenu = document.getElementById('counselingMenu');
    const careerMenu = document.getElementById('careerMenu');
    const journalMenu = document.getElementById('journalMenu');
    const companyProfileMenu = document.getElementById('companyProfileMenu');
    const companyJobCreateMenu = document.getElementById('companyJobCreateMenu');
    const companyCounselingSection = document.getElementById('companyCounselingSection');

    if (counselingMenu) counselingMenu.style.display = 'none';
    if (careerMenu) careerMenu.style.display = 'none';
    if (journalMenu) journalMenu.style.display = 'none';
    if (companyProfileMenu) companyProfileMenu.style.display = '';
    if (companyJobCreateMenu) companyJobCreateMenu.style.display = '';
    if (companyCounselingSection) companyCounselingSection.style.display = 'none';
}

function hideCareerMenuForTeacher() {
    // Hide career menu for teacher users
    const careerMenu = document.getElementById('careerMenu');
    if (careerMenu) careerMenu.style.display = 'none';
}

function showTeacherDashboard() {
    hideCareerMenuForTeacher();

    // 상담교사로 지정되지 않은 교사는 상담 메뉴 숨김
    const user = auth.getCurrentUser();
    if (user && !user.is_counselor) {
        const counselingMenu = document.getElementById('counselingMenu');
        const journalMenu = document.getElementById('journalMenu');
        if (counselingMenu) counselingMenu.style.display = 'none';
        if (journalMenu) journalMenu.style.display = 'none';
    }
    const defaultDashboard = document.getElementById('defaultDashboard');
    const companyDashboard = document.getElementById('companyDashboard');
    
    // Show company dashboard for teachers (same as company users)
    if (defaultDashboard) defaultDashboard.style.display = 'none';
    if (companyDashboard) {
        companyDashboard.style.display = 'block';
        
        // Customize welcome message for teachers
        const welcomeMessage = document.getElementById('welcomeMessage');
        if (welcomeMessage) {
            const user = auth.getCurrentUser();
            welcomeMessage.textContent = `환영합니다, ${user.name} 선생님!`;
        }
        
        // 교사 전용 통계 카드 레이블·아이콘 변경
        const statCards = companyDashboard.querySelectorAll('.stat-card');
        if (statCards.length >= 4) {
            const setStatIcon = (el, name) => {
                if (!el) return;
                el.textContent = '';
                el.setAttribute('data-icon', name);
                el.setAttribute('aria-hidden', 'true');
            };
            setStatIcon(statCards[0].querySelector('.stat-icon'), 'books');
            statCards[0].querySelector('.stat-info p').textContent = '진행 중 프로그램';
            setStatIcon(statCards[1].querySelector('.stat-icon'), 'hand');
            statCards[1].querySelector('.stat-info p').textContent = '참여 학생 수';
            setStatIcon(statCards[2].querySelector('.stat-icon'), 'counsel');
            statCards[2].querySelector('.stat-info p').textContent = '상담 진행 건수';
            setStatIcon(statCards[3].querySelector('.stat-icon'), 'education');
            statCards[3].querySelector('.stat-info p').textContent = '수료 완료 학생';
        }
        
        // 내 교육프로그램 섹션
        const jobPostingsSection = document.getElementById('jobPostingsList')?.closest('.dashboard-section');
        if (jobPostingsSection) {
            jobPostingsSection.style.display = 'block';
            const h2 = jobPostingsSection.querySelector('.section-header h2');
            if (h2) h2.textContent = '내 교육프로그램';
            const createBtn = jobPostingsSection.querySelector('#createJobBtn');
            if (createBtn) {
                createBtn.textContent = '교육프로그램 등록';
                createBtn.onclick = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    window.location.href = 'education-programs.html?openAdd=1';
                };
            }
        }

        // 상담한 학생 내역 섹션: 헤더 변경
        const applicantsSection = document.getElementById('recentApplicantsList')?.closest('.dashboard-section');
        if (applicantsSection) {
            applicantsSection.style.display = 'block';
            const h2 = applicantsSection.querySelector('.section-header h2');
            if (h2) h2.textContent = '상담한 학생 내역';
            const link = applicantsSection.querySelector('.section-link');
            if (link) {
                link.href = 'counseling.html';
                link.textContent = '상담 목록 →';
            }
        }

        // 교사에게 기업용 평생교육 섹션은 별도 목록으로 유지하되 헤더만 정리
        const eduSection = document.getElementById('educationProgramsCompany')?.closest('.dashboard-section');
        if (eduSection) {
            const h2 = eduSection.querySelector('.section-header h2');
            if (h2) h2.textContent = 'JJOBB 교육프로그램';
        }
    }

    // 교사 전용 통계·목록 (기업용 setupCompanyEventListeners 호출 금지 — createJobBtn 충돌)
    loadTeacherDashboardStats();
    loadTeacherMyPrograms();
    loadTeacherInboxMessages();
    loadTeacherCounseledStudents();
    loadTeacherCounselingRequests();
    loadEducationProgramsForCompany();
    loadTeacherCounselingJournal();
    loadInAppNotifications();

    const journalSection = document.getElementById('journalSection');
    if (journalSection) journalSection.style.display = '';
}

/** 교사/상담교사: 받은 메시지 (상담·대시보드에서 확인) */
async function loadTeacherInboxMessages() {
    const container = document.getElementById('teacherInboxList')
        || document.getElementById('recentNewsCompany');
    if (!container) return;
    const section = container.closest('.dashboard-section');
    if (section) {
        section.style.display = 'block';
        const h2 = section.querySelector('.section-header h2');
        if (h2) h2.textContent = '받은 메시지';
        const link = section.querySelector('.section-link');
        if (link) {
            link.textContent = '상담 페이지';
            link.href = 'counseling.html';
        }
    }
    try {
        const data = await api.get('/messages/inbox');
        const messages = data.messages || [];
        if (!messages.length) {
            container.innerHTML = '<p style="text-align:center;color:#6b7280;padding:1.5rem;">받은 메시지가 없습니다.</p>';
            return;
        }
        container.innerHTML = messages.slice(0, 10).map((m) => `
            <div class="news-item" data-msg-id="${m.id}">
                <h4>${escapeHtmlDash(m.from_user_name || '학생')}</h4>
                <p>${escapeHtmlDash(m.message || '')}</p>
                <span style="font-size:0.8rem;color:#6b7280;">${formatLocalDateTime(m.sent_at)}${m.is_read ? '' : ' · 새 메시지'}</span>
            </div>
        `).join('');
        messages.filter((m) => !m.is_read).slice(0, 10).forEach((m) => {
            api.put(`/messages/${m.id}/read`).catch(() => {});
        });
    } catch (err) {
        container.innerHTML = '<p style="text-align:center;color:#ef4444;padding:1.5rem;">메시지를 불러올 수 없습니다.</p>';
    }
}

function escapeHtmlDash(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function showAdminDashboard() {
    const defaultDashboard = document.getElementById('defaultDashboard');
    const companyDashboard = document.getElementById('companyDashboard');
    
    // Show default dashboard for admins
    if (defaultDashboard) defaultDashboard.style.display = 'block';
    if (companyDashboard) companyDashboard.style.display = 'none';
    
    // Customize welcome message for admin
    const welcomeMessage = document.getElementById('welcomeMessage');
    if (welcomeMessage) {
        const user = auth.getCurrentUser();
        welcomeMessage.textContent = `환영합니다, ${user.name} 시스템 관리자님!`;
    }
    
    // 관리자용 통계 카드 라벨 (전체 공고 / 전체 회원 / 상담 건수)
    const statCards = defaultDashboard ? defaultDashboard.querySelectorAll('.stats-grid .stat-card') : [];
    const adminLabels = ['전체 공고', '전체 회원', '상담 건수'];
    adminLabels.forEach((label, i) => {
        const p = statCards[i] && statCards[i].querySelector('.stat-info p');
        if (p) p.textContent = label;
    });
    if (statCards[3]) statCards[3].style.display = 'none';

    // 학생용 추천 공고 섹션은 관리자에게 불필요 → 숨김
    const recSection = document.getElementById('recommendedJobs')?.closest('.dashboard-section');
    if (recSection) recSection.style.display = 'none';

    // Load admin dashboard data
    loadAdminStats();
    loadRecentNews();
    loadEducationPrograms();
    loadInAppNotifications();
}

async function loadAdminStats() {
    const user = auth.getCurrentUser();
    if (!user) return;

    // 전체 채용공고 수 - API에서 로드
    try {
        const data = await api.get('/jobs?status=all&limit=1');
        const totalJobsElement = document.getElementById('newJobCount');
        if (totalJobsElement) totalJobsElement.textContent = (data.pagination && data.pagination.total) || (data.jobs || []).length;
    } catch (e) {
        const el = document.getElementById('newJobCount');
        if (el) el.textContent = 0;
    }

    // 전체 유저 수
    try {
        const uData = await api.get('/users?limit=1');
        const totalUsersElement = document.getElementById('applicationCount');
        if (totalUsersElement) totalUsersElement.textContent = (uData.pagination && uData.pagination.total) || (uData.users || []).length;
    } catch (e) {
        const el = document.getElementById('applicationCount');
        if (el) el.textContent = 0;
    }

    // 상담 건수
    try {
        const cData = await api.get('/counseling');
        const counselingCountElement = document.getElementById('networkCount');
        if (counselingCountElement) counselingCountElement.textContent = (cData.sessions || []).length;
    } catch (e) {
        const el = document.getElementById('networkCount');
        if (el) el.textContent = 0;
    }
}

function loadTeacherStats() {
    // legacy: not used anymore, replaced by loadTeacherDashboardStats()
}

const COUNSELING_STATUS_LABEL = {
    pending: '대기중',
    approved: '승인됨',
    rejected: '거절됨',
    scheduled: '예약확정',
    completed: '완료',
    cancelled: '취소',
    'no-show': '미참석',
};

function normalizeEduTypeLabel(type) {
    const map = { offline: '오프라인', online: '온라인', hybrid: '혼합' };
    return map[String(type || '').toLowerCase()] || type || '-';
}

function counselingTopicTitle(topic) {
    if (!topic) return '';
    return String(topic).split('\n')[0].trim();
}

async function loadTeacherDashboardStats() {
    const user = auth.getCurrentUser();
    if (!user) return;

    try {
        const pData = await api.get('/education-programs?limit=200');
        const myPrograms = (pData.programs || []).filter((p) => String(p.created_by) === String(user.id));
        const el = document.getElementById('activeJobCount');
        if (el) el.textContent = myPrograms.length;

        let applicantCount = 0;
        let completedCount = 0;
        await Promise.all(myPrograms.map(async (p) => {
            try {
                const apps = await api.get(`/education-programs/${p.id}/applications`);
                const rows = (apps.applications || []).filter((a) => a.status !== 'cancelled');
                applicantCount += rows.length;
                completedCount += rows.filter((a) => a.status === 'approved' || a.status === 'completed').length;
            } catch (_) { /* ignore per-program errors */ }
        }));

        const totalApplicantsEl = document.getElementById('totalApplicants');
        if (totalApplicantsEl) totalApplicantsEl.textContent = applicantCount;
        const hiredEl = document.getElementById('hiredCount');
        if (hiredEl) hiredEl.textContent = completedCount;
        // 회사 레이아웃 4번째 카드(hiredCount)가 「수료 완료」 — approved를 수료 근사치로 사용
        const companyDash = document.getElementById('companyDashboard');
        if (companyDash) {
            const cards = companyDash.querySelectorAll('.stat-card');
            if (cards[3]) {
                const p = cards[3].querySelector('.stat-info p');
                if (p) p.textContent = '승인·수료 학생';
            }
        }
    } catch (e) {
        ['activeJobCount', 'hiredCount', 'totalApplicants'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.textContent = 0;
        });
    }

    try {
        const cData = await api.get('/counseling');
        const sessions = (cData.sessions || []).filter((s) => String(s.counselor_id) === String(user.id)
            && !['cancelled', 'rejected'].includes(s.status));
        const el = document.getElementById('totalViews');
        if (el) el.textContent = sessions.length;
    } catch (e) {
        const el = document.getElementById('totalViews');
        if (el) el.textContent = 0;
    }
}

// 교사 전용: 내가 등록한 교육프로그램 목록 표시 (수정/삭제 포함)
async function loadTeacherMyPrograms() {
    const user = auth.getCurrentUser();
    if (!user) return;

    const container = document.getElementById('jobPostingsList');
    if (!container) return;

    container.innerHTML = '<p style="text-align:center;color:#6b7280;padding:2rem;">불러오는 중...</p>';

    try {
        const pData = await api.get('/education-programs?limit=200');
        const myPrograms = (pData.programs || []).filter(p => String(p.created_by) === String(user.id));

        if (myPrograms.length === 0) {
            container.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 2rem;">등록된 교육프로그램이 없습니다. 우측 상단 버튼을 눌러 등록해보세요.</p>';
            return;
        }

        container.innerHTML = myPrograms.map(program => `
            <div class="job-posting-item">
                <div class="job-posting-info">
                    <div class="job-posting-title">${escapeHtml(program.title)}</div>
                    <div class="job-posting-meta">
                        <span class="job-status active">${escapeHtml(program.category) || '-'}</span>
                        <span>${escapeHtml(normalizeEduTypeLabel(program.type))}</span>
                        <span>기간: ${escapeHtml(program.duration) || '-'}</span>
                        <span>수강료: ${escapeHtml(program.cost) || '무료'}</span>
                    </div>
                </div>
                <div class="job-posting-actions">
                    <button class="btn btn-secondary" onclick="teacherEditProgram('${program.id}')">수정</button>
                    <button class="btn btn-danger" onclick="teacherDeleteProgram('${program.id}')">삭제</button>
                </div>
            </div>
        `).join('');
    } catch (err) {
        container.innerHTML = '<p style="text-align:center;color:#ef4444;padding:2rem;">데이터를 불러올 수 없습니다.</p>';
    }
}

async function teacherDeleteProgram(programId) {
    if (!confirm('이 프로그램을 삭제하시겠습니까?')) return;
    try {
        await api.delete(`/education-programs/${programId}`);
        alert('삭제되었습니다.');
        await loadTeacherMyPrograms();
        await loadTeacherDashboardStats();
    } catch (err) {
        alert('삭제 실패: ' + (err.message || '오류가 발생했습니다.'));
    }
}
window.teacherDeleteProgram = teacherDeleteProgram;

function teacherEditProgram(programId) {
    sessionStorage.setItem('editProgramId', programId);
    window.location.href = 'education-programs.html';
}
window.teacherEditProgram = teacherEditProgram;

// 교사 전용: 상담한 학생 내역 (API)
async function loadTeacherCounseledStudents() {
    const container = document.getElementById('recentApplicantsList');
    if (!container) return;
    const user = auth.getCurrentUser();

    try {
        const data = await api.get('/counseling');
        const sessions = (data.sessions || [])
            .filter((s) => s.status && s.status !== 'pending' && s.status !== 'cancelled'
                && (!user || String(s.counselor_id) === String(user.id)))
            .slice(0, 5);

        if (sessions.length === 0) {
            container.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 2rem;">상담한 학생 내역이 없습니다.</p>';
            return;
        }

        container.innerHTML = sessions.map((s) => {
            const statusText = COUNSELING_STATUS_LABEL[s.status] || s.status || '-';
            const statusClass = (s.status === 'approved' || s.status === 'completed' || s.status === 'scheduled')
                ? 'interview' : (s.status === 'rejected' ? 'rejected' : '');
            const date = new Date(s.updated_at || s.created_at).toLocaleDateString('ko-KR');
            return `
                <div class="applicant-item">
                    <div class="applicant-info">
                        <h4>${escapeHtmlDash(s.user_name || s.student_name || '학생')}</h4>
                        <p>${escapeHtmlDash(counselingTopicTitle(s.topic) || s.title || '')}</p>
                        <span class="applicant-status ${statusClass}">${escapeHtml(statusText)}</span>
                        <p style="margin-top:0.5rem;font-size:0.85rem;">${escapeHtmlDash(s.session_type || '')} · 처리일: ${date}</p>
                    </div>
                    <div class="applicant-actions">
                        <a href="counseling.html" class="btn btn-secondary">상세보기</a>
                    </div>
                </div>`;
        }).join('');
    } catch (err) {
        container.innerHTML = '<p style="text-align:center;color:#6b7280;padding:2rem;">데이터를 불러올 수 없습니다.</p>';
    }
}

const APPLICATION_STATUS_LABELS = { pending: '접수', reviewed: '서류검토', interviewed: '면접', accepted: '합격', rejected: '불합격' };

function renderMyApplications(applications) {
    const section = document.getElementById('myApplicationsSection');
    const list = document.getElementById('myApplicationsList');
    if (!section || !list) return;
    if (!applications.length) {
        section.style.display = 'none';
        return;
    }
    section.style.display = '';
    list.innerHTML = applications.map((a) => {
        const canWithdraw = a.status === 'pending' || a.status === 'reviewed';
        return `
        <div class="news-item">
            <h4>${escapeHtmlDash(a.title || '-')} <small style="color:#6b7280;">${escapeHtmlDash(a.company_name || '')}</small></h4>
            <p>상태: ${escapeHtmlDash(APPLICATION_STATUS_LABELS[a.status] || a.status)}${a.applied_at ? ' · ' + formatLocalDate(a.applied_at) + ' 지원' : ''}</p>
            ${canWithdraw ? `<button type="button" class="btn btn-secondary btn-sm" onclick="withdrawMyApplication(${Number(a.id)})">지원 취소</button>` : ''}
        </div>`;
    }).join('');
}

async function withdrawMyApplication(applicationId) {
    if (!confirm('지원을 취소하시겠습니까? 취소 후 다시 지원할 수 있습니다.')) return;
    try {
        await api.jobs.withdrawApplication(applicationId);
        alert('지원이 취소되었습니다.');
        await loadStudentStats();
    } catch (err) {
        alert('지원 취소 실패: ' + err.message);
    }
}
window.withdrawMyApplication = withdrawMyApplication;

async function loadStudentStats() {
    const user = auth.getCurrentUser();
    if (!user) return;

    // 활성 채용공고 수 - API에서 로드
    try {
        const data = await api.get('/jobs?status=active&limit=1');
        const newJobCount = document.getElementById('newJobCount');
        if (newJobCount) newJobCount.textContent = (data.pagination && data.pagination.total) || (data.jobs || []).length;
    } catch (e) {
        const el = document.getElementById('newJobCount');
        if (el) el.textContent = 0;
    }

    // 내가 지원한 공고 수 - API에서 로드
    try {
        const appData = await api.get('/jobs/my/applications');
        const applicationCount = document.getElementById('applicationCount');
        if (applicationCount) applicationCount.textContent = (appData.applications || []).length;
        renderMyApplications(appData.applications || []);
    } catch (e) {
        const el = document.getElementById('applicationCount');
        if (el) el.textContent = 0;
    }

    // 네트워크 연결 수 (API)
    try {
        const connData = await api.get('/networking/connections');
        const networkCount = document.getElementById('networkCount');
        if (networkCount) networkCount.textContent = (connData.connections || []).length;
    } catch (e) {
        const el = document.getElementById('networkCount');
        if (el) el.textContent = 0;
    }

    // 받은 메시지 수 (API)
    try {
        const msgData = await api.get('/messages/inbox');
        const unreadCount = (msgData.messages || []).filter(m => !m.is_read).length;
        const messageCount = document.getElementById('messageCount');
        if (messageCount) messageCount.textContent = unreadCount;
    } catch (e) {
        const el = document.getElementById('messageCount');
        if (el) el.textContent = 0;
    }
}

async function loadInAppNotifications() {
    const el = document.getElementById('inAppNotifications');
    if (!el) return;
    try {
        const data = await api.notifications.list();
        const items = data.notifications || [];
        if (!items.length) {
            el.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 1.5rem;">새 알림이 없습니다.</p>';
            return;
        }
        el.innerHTML = items.slice(0, 8).map((n) => `
            <div class="news-item" ${n.link ? `style="cursor:pointer;" onclick="location.href=${jsArg(safeUrl(n.link))}"` : ''}>
                <h4>${escapeHtml(n.title) || '알림'}</h4>
                <p>${escapeHtml(n.message) || ''}</p>
                <span style="font-size:0.8rem;color:#6b7280;">${formatLocalDateTime(n.created_at)}${n.is_read ? '' : ' · 새 알림'}</span>
            </div>
        `).join('');
    } catch (e) {
        el.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 1.5rem;">알림을 불러오지 못했습니다.</p>';
    }
}

async function loadRecommendedJobs() {
    const recommendedJobsContainer = document.getElementById('recommendedJobs');
    if (!recommendedJobsContainer) return;

    recommendedJobsContainer.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 2rem;">불러오는 중...</p>';

    try {
        // Sprint 4: explainable recommendations feed (REQ-REC-004)
        let items = [];
        try {
            const data = await api.get('/recommendations/me?limit=3');
            items = (data.recommendations || []).map((r) => ({
                ...(r.job || {}),
                score: r.score,
                reasons: r.reasons || [],
            }));
        } catch (_) {
            const data = await api.get('/jobs?status=active&limit=3');
            items = data.jobs || [];
        }

        if (items.length === 0) {
            let emptyMsg = '현재 추천할 채용공고가 없습니다.';
            try {
                const resumes = await api.resumes.list();
                const hasResume = (resumes.resumes || resumes || []).length > 0;
                if (!hasResume) {
                    emptyMsg = '추천 채용공고가 없습니다. 이력서를 등록하면 맞춤 추천이 생성됩니다.';
                }
            } catch (_) { /* keep default */ }
            recommendedJobsContainer.innerHTML = `<p style="text-align: center; color: #6b7280; padding: 2rem;">${emptyMsg}</p>`;
            return;
        }

        recommendedJobsContainer.innerHTML = items.map(job => {
            const deadline = job.deadline ? formatLocalDate(job.deadline) : '상시채용';
            const salary = job.salary_range || '협의';
            const desc = (job.description || '');
            const shortDesc = desc.length > 80 ? desc.substring(0, 80) + '...' : desc;
            const reasonText = Array.isArray(job.reasons) && job.reasons.length
                ? job.reasons.slice(0, 2).map((x) => x.label || x.code).join(' · ')
                : '';
            return `
            <div class="job-card">
                <div class="job-card-header">
                    <h3>${escapeHtml(job.company_name) || '-'}</h3>
                    <span class="job-badge">${job.score != null ? '추천 ' + Number(job.score).toFixed(2) : '모집중'}</span>
                </div>
                <div class="job-card-body">
                    <h4>${escapeHtml(job.title) || '-'}</h4>
                    <div class="job-meta">
                        <span>📍 ${escapeHtml(job.location) || '위치 미정'}</span>
                        <span>💰 ${escapeHtml(salary)}</span>
                        <span>📅 ${deadline}</span>
                    </div>
                    <p class="job-description">${escapeHtml(shortDesc)}</p>
                    ${reasonText ? `<p class="job-description" style="color:#1d4ed8;font-size:0.85rem;">사유: ${escapeHtml(reasonText)}</p>` : ''}
                </div>
                <div class="job-card-footer">
                    <button class="btn btn-primary btn-sm" onclick="location.href='jobs.html'">지원하기</button>
                    <button class="btn btn-secondary btn-sm" onclick="location.href='jobs.html'">자세히보기</button>
                </div>
            </div>`;
        }).join('');
    } catch (e) {
        console.error('추천 채용공고 로드 실패:', e);
        recommendedJobsContainer.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 2rem;">채용공고를 불러올 수 없습니다.</p>';
    }
}

function showCompanyDashboard() {
    const defaultDashboard = document.getElementById('defaultDashboard');
    const companyDashboard = document.getElementById('companyDashboard');
    
    if (defaultDashboard) defaultDashboard.style.display = 'none';
    if (companyDashboard) companyDashboard.style.display = 'block';
    
    // 기업에는 평생교육프로그램 섹션 불필요 → 숨김 (교사 대시보드 전용)
    const companyEduSection = document.getElementById('educationProgramsCompany')?.closest('.dashboard-section');
    if (companyEduSection) companyEduSection.style.display = 'none';

    // Load company dashboard data
    loadCompanyApprovalBanner();
    loadCompanyStats();
    loadCompanyJobPostings();
    loadRecentApplicants();
    loadInAppNotificationsForCompany();
    setupCompanyEventListeners();
}

async function loadInAppNotificationsForCompany() {
    const el = document.getElementById('recentNewsCompany') || document.getElementById('inAppNotifications');
    if (!el) return;
    const section = el.closest('.dashboard-section');
    if (section) {
        const h2 = section.querySelector('.section-header h2');
        if (h2) h2.textContent = '알림';
    }
    try {
        const data = await api.notifications.list();
        const items = data.notifications || [];
        if (!items.length) {
            el.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 1.5rem;">새 알림이 없습니다.</p>';
            return;
        }
        el.innerHTML = items.slice(0, 8).map((n) => `
            <div class="news-item" ${n.link ? `style="cursor:pointer;" onclick="location.href=${jsArg(safeUrl(n.link))}"` : ''}>
                <h4>${escapeHtml(n.title) || '알림'}</h4>
                <p>${escapeHtml(n.message) || ''}</p>
                <span style="font-size:0.8rem;color:#6b7280;">${formatLocalDateTime(n.created_at)}${n.is_read ? '' : ' · 새 알림'}</span>
            </div>
        `).join('');
    } catch (e) {
        el.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 1.5rem;">알림을 불러오지 못했습니다.</p>';
    }
}

async function loadCompanyApprovalBanner() {
    const host = document.getElementById('companyDashboard');
    if (!host) return;
    let existing = document.getElementById('companyApprovalDashBanner');
    if (existing) existing.remove();

    try {
        const data = await api.users.getCompanyProfile();
        const status = data.profile?.approval_status || 'pending';
        if (status === 'approved') return;

        const banner = document.createElement('div');
        banner.id = 'companyApprovalDashBanner';
        banner.className = status === 'rejected'
            ? 'status-banner status-banner--rejected'
            : 'status-banner status-banner--pending';
        banner.setAttribute('role', 'status');
        banner.innerHTML = status === 'rejected'
            ? '기업 승인이 반려되었습니다. <a href="company-profile.html">프로필</a>을 확인한 뒤 관리자에게 문의하세요.'
            : '<strong>승인 대기 중</strong> — 관리자 승인 전에는 채용 공고를 등록할 수 없습니다. <a href="company-profile.html">기업 프로필</a>';
        host.insertBefore(banner, host.firstChild);
    } catch (e) {
        console.warn('approval banner:', e.message);
    }
}

async function loadCompanyStats() {
    const user = auth.getCurrentUser();
    if (!user) return;

    try {
        const data = await api.get('/jobs?status=all&limit=200');
        const myJobs = (data.jobs || []).filter(j => String(j.company_id) === String(user.id));

        const activeJobs = myJobs.filter(j => j.status === 'active').length;
        const totalApplicants = myJobs.reduce((sum, j) => sum + (Number(j.applications_count) || 0), 0);
        const totalViews = myJobs.reduce((sum, j) => sum + (Number(j.views_count) || 0), 0);

        const activeJobCount = document.getElementById('activeJobCount');
        const totalApplicantsEl = document.getElementById('totalApplicants');
        const totalViewsEl = document.getElementById('totalViews');

        if (activeJobCount) activeJobCount.textContent = activeJobs;
        if (totalApplicantsEl) totalApplicantsEl.textContent = totalApplicants;
        if (totalViewsEl) totalViewsEl.textContent = totalViews;
    } catch (e) {
        console.error('회사 통계 로드 실패:', e);
    }
}

function loadCompanyJobPostings() {
    loadJobPostings();
}

async function loadJobPostings() {
    const jobPostingsList = document.getElementById('jobPostingsList');
    if (!jobPostingsList) return;
    
    const user = auth.getCurrentUser();
    jobPostingsList.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 2rem;">불러오는 중...</p>';

    try {
        // API에서 전체 공고 불러와서 본인 것만 필터
        const data = await api.get('/jobs?status=all&limit=200');
        let jobs = (data.jobs || []).filter(j => String(j.company_id) === String(user.id));

        if (jobs.length === 0) {
            jobPostingsList.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 2rem;">등록된 채용 공고가 없습니다.</p>';
            return;
        }

        jobPostingsList.innerHTML = jobs.map(job => {
            const statusLabel = job.status === 'active' ? '모집중' : job.status === 'closed' ? '마감완료' : '기간만료';
            const title = job.title || '제목 없음';
            const deadline = job.deadline ? formatLocalDate(job.deadline) : '-';
            return `
            <div class="job-posting-item">
                <div class="job-posting-info">
                    <div class="job-posting-title">${escapeHtml(title)}</div>
                    <div class="job-posting-meta">
                        <span class="job-status ${escapeHtml(job.status)}">${statusLabel}</span>
                        <span>지원자: ${job.applications_count || 0}명</span>
                        <span>조회: ${job.views_count || 0}회</span>
                        <span>마감: ${deadline}</span>
                    </div>
                </div>
                <div class="job-posting-actions">
                    <button class="btn btn-secondary" onclick="window.location.href='jobs.html'">보기</button>
                    <button class="btn btn-primary" onclick="window.location.href='job-edit.html?id=${job.id}'">수정</button>
                </div>
            </div>`;
        }).join('');

        // Update stats
        const activeJobs = jobs.filter(j => j.status === 'active').length;
        const totalApplicants = jobs.reduce((sum, j) => sum + (Number(j.applications_count) || 0), 0);
        const totalViews = jobs.reduce((sum, j) => sum + (Number(j.views_count) || 0), 0);

        if (document.getElementById('activeJobCount')) {
            document.getElementById('activeJobCount').textContent = activeJobs;
        }
        if (document.getElementById('totalApplicants')) {
            document.getElementById('totalApplicants').textContent = totalApplicants;
        }
        if (document.getElementById('totalViews')) {
            document.getElementById('totalViews').textContent = totalViews;
        }
    } catch (e) {
        console.error('채용 공고 로드 실패:', e);
        jobPostingsList.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 2rem;">채용 공고를 불러오지 못했습니다.</p>';
    }
}

function viewJob(jobId) {
    // job-detail.html 대신 jobs.html로 이동 (상세 페이지는 추후 구현)
    window.location.href = 'jobs.html';
}

function editJob(jobId) {
    window.location.href = `job-edit.html?id=${jobId}`;
}

async function loadRecentApplicants() {
    const applicantsList = document.getElementById('recentApplicantsList');
    if (!applicantsList) return;

    const user = auth.getCurrentUser();
    if (!user) return;
    applicantsList.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 2rem;">불러오는 중...</p>';

    const statusLabel = {
        pending: '접수',
        reviewed: '서류검토',
        interviewed: '면접',
        accepted: '합격',
        rejected: '불합격',
    };
    const statusClass = {
        pending: 'applied',
        reviewed: 'applied',
        interviewed: 'interview',
        accepted: 'interview',
        rejected: 'rejected',
    };

    try {
        const data = await api.get('/jobs?status=all&limit=50');
        const myJobs = (data.jobs || []).filter((j) => String(j.company_id) === String(user.id));
        const collected = [];
        for (const job of myJobs.slice(0, 8)) {
            const appData = await api.get(`/jobs/${job.id}/applicants`);
            (appData.applicants || []).forEach((a) => {
                collected.push({
                    id: a.id,
                    name: a.name,
                    position: job.title,
                    status: a.application_status,
                    appliedDate: a.applied_at ? formatLocalDate(a.applied_at) : '',
                    resumeUrl: a.resume_url,
                });
            });
        }
        collected.sort((x, y) => String(y.appliedDate).localeCompare(String(x.appliedDate)));
        const slice = collected.slice(0, 8);
        if (!slice.length) {
            applicantsList.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 2rem;">최근 지원자가 없습니다.</p>';
            return;
        }
        applicantsList.innerHTML = slice.map((applicant) => `
            <div class="applicant-item">
                <div class="applicant-info">
                    <h4>${escapeHtml(applicant.name) || '-'}</h4>
                    <p>${escapeHtml(applicant.position) || ''}</p>
                    <span class="applicant-status ${statusClass[applicant.status] || ''}">${statusLabel[applicant.status] || escapeHtml(applicant.status) || '-'}</span>
                    <p style="margin-top: 0.5rem; font-size: 0.85rem;">신청일: ${escapeHtml(applicant.appliedDate) || '-'}</p>
                </div>
                <div class="applicant-actions">
                    ${applicant.resumeUrl ? `<a class="btn btn-secondary" href="${escapeHtml(safeUrl(applicant.resumeUrl))}" target="_blank" rel="noopener">이력서</a>` : ''}
                    <button class="btn btn-primary" onclick="manageApplicant('${applicant.id}')">상태 변경</button>
                </div>
            </div>
        `).join('');
    } catch (e) {
        console.error('최근 지원자 로드 실패:', e);
        applicantsList.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 2rem;">지원자 정보를 불러오지 못했습니다.</p>';
    }
}

function viewResume(applicantId) {
    alert('이력서 보기 기능은 준비중입니다.');
}

function manageApplicant(applicantId) {
    window.location.href = `applicant-detail.html?id=${applicantId}`;
}

function setupCompanyEventListeners() {
    // Create job button
    const createJobBtn = document.getElementById('createJobBtn');
    if (createJobBtn) {
        createJobBtn.addEventListener('click', function() {
            window.location.href = 'job-create.html';
        });
    }
    
    // Quick action buttons with specific IDs
    const quickJobCreate = document.getElementById('quickJobCreate');
    if (quickJobCreate) {
        quickJobCreate.addEventListener('click', function() {
            window.location.href = 'job-create.html';
        });
    }
    
    const quickApplicantManage = document.getElementById('quickApplicantManage');
    if (quickApplicantManage) {
        quickApplicantManage.addEventListener('click', function() {
            window.location.href = 'jobs.html';
        });
    }
    
    const quickTalentPool = document.getElementById('quickTalentPool');
    if (quickTalentPool) {
        quickTalentPool.addEventListener('click', function() {
            alert('인재풀 기능은 준비중입니다.');
        });
    }
    
    const quickAnalytics = document.getElementById('quickAnalytics');
    if (quickAnalytics) {
        quickAnalytics.addEventListener('click', function() {
            alert('분석 기능은 준비중입니다.');
        });
    }
}

async function loadTeacherCounselingRequests() {
    const user = auth.getCurrentUser();
    if (!user || (user.user_type !== 'teacher' && !user.is_counselor)) return;

    const container = document.getElementById('counselingRequestsList');
    if (!container) return;

    try {
        const data = await api.get('/counseling');
        const sessions = (data.sessions || [])
            .filter((s) => String(s.counselor_id) === String(user.id))
            .slice(0, 5);

        if (sessions.length === 0) {
            container.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 2rem;">상담 신청 내역이 없습니다.</p>';
            return;
        }

        container.innerHTML = sessions.map((s) => {
            const statusText = COUNSELING_STATUS_LABEL[s.status] || s.status || '-';
            const statusClass = s.status === 'pending' ? 'status-pending'
                : (s.status === 'approved' || s.status === 'completed' || s.status === 'scheduled') ? 'status-approved'
                    : (s.status === 'rejected' || s.status === 'cancelled') ? 'status-rejected' : '';
            const date = new Date(s.created_at).toLocaleDateString('ko-KR');
            return `
                <div class="counseling-request-item">
                    <div class="request-info">
                        <h4>${escapeHtmlDash(s.user_name || s.student_name || '학생')}</h4>
                        <p class="request-title">${escapeHtmlDash(counselingTopicTitle(s.topic) || s.title || '')}</p>
                        <div class="request-meta">
                            <span class="request-type-badge">${escapeHtmlDash(s.session_type || '')}</span>
                            <span class="request-date">${date}</span>
                            <span class="request-status ${statusClass}">${escapeHtml(statusText)}</span>
                        </div>
                    </div>
                    <a href="counseling.html" class="btn btn-sm btn-secondary">상세보기</a>
                </div>`;
        }).join('');
    } catch (err) {
        container.innerHTML = '<p style="text-align:center;color:#6b7280;padding:2rem;">데이터를 불러올 수 없습니다.</p>';
    }
}

function setupJobApplications() {
    const applyButtons = document.querySelectorAll('.btn-apply');
    applyButtons.forEach(btn => {
        btn.addEventListener('click', function() {
            const jobCard = this.closest('.job-item');
            const company = jobCard.querySelector('h3').textContent;
            const position = jobCard.querySelector('p').textContent;

            if (confirm(`${company}의 ${position} 포지션에 지원하시겠습니까?`)) {
                alert('지원이 완료되었습니다!');
                // Here you would normally send the application to a server
            }
        });
    });
}

// 최근 소식 로드 (API)
async function loadRecentNews() {
    const newsContainer = document.getElementById('recentNews');
    if (!newsContainer) return;

    try {
        const data = await api.get('/posts?limit=3');
        const posts = data.posts || [];

        if (posts.length === 0) {
            newsContainer.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 2rem;">등록된 소식이 없습니다.</p>';
            return;
        }

        newsContainer.innerHTML = posts.map(post => `
            <div class="news-item" onclick="showNewsDetail(${post.id})" style="cursor: pointer;">
                <div class="news-date">${new Date(post.created_at).toLocaleDateString('ko-KR')}</div>
                <div class="news-content">
                    <h4>${escapeHtml(post.title)}</h4>
                    <p>${escapeHtml((post.content || '').substring(0, 80))}${post.content && post.content.length > 80 ? '...' : ''}</p>
                </div>
            </div>
        `).join('');
    } catch (e) {
        newsContainer.innerHTML = '<p style="text-align:center;color:#6b7280;padding:2rem;">소식을 불러올 수 없습니다.</p>';
    }
}

// 최근 소식 상세보기 (API) + scrap (REQ-COM-003)
let currentNewsId = null;
let currentNewsScraped = false;

async function showNewsDetail(newsId) {
    try {
        const data = await api.get(`/posts/${newsId}`);
        const post = data.post;
        if (!post) return;

        currentNewsId = post.id;
        currentNewsScraped = Boolean(data.scraped);
        document.getElementById('newsDetailTitle').textContent = post.title;
        document.getElementById('newsDetailDate').textContent = new Date(post.created_at).toLocaleDateString('ko-KR');
        document.getElementById('newsDetailContent').textContent = post.content;
        const tagsEl = document.getElementById('newsDetailTags');
        if (tagsEl) {
            const tags = Array.isArray(post.tags) ? post.tags : [];
            tagsEl.innerHTML = tags.map((t) =>
                `<span style="background:#eff6ff;color:#1d4ed8;padding:0.2rem 0.5rem;border-radius:6px;font-size:0.8rem;margin-right:0.35rem;">#${escapeHtml(t)}</span>`
            ).join('');
        }
        const scrapBtn = document.getElementById('newsScrapBtn');
        if (scrapBtn) scrapBtn.textContent = currentNewsScraped ? '스크랩 해제' : '스크랩';
        document.getElementById('newsDetailModal').style.display = 'flex';
    } catch (e) {
        alert('공지사항을 불러올 수 없습니다.');
    }
}

async function toggleNewsScrap() {
    if (!currentNewsId) return;
    try {
        if (currentNewsScraped) {
            await api.posts.unscrap(currentNewsId);
            currentNewsScraped = false;
        } else {
            await api.posts.scrap(currentNewsId);
            currentNewsScraped = true;
        }
        const scrapBtn = document.getElementById('newsScrapBtn');
        if (scrapBtn) scrapBtn.textContent = currentNewsScraped ? '스크랩 해제' : '스크랩';
    } catch (e) {
        alert(e.message || '스크랩 처리에 실패했습니다.');
    }
}

function closeNewsDetailModal() {
    document.getElementById('newsDetailModal').style.display = 'none';
    currentNewsId = null;
}

// 교육프로그램 로드 (API)
async function loadEducationPrograms() {
    const eduContainer = document.getElementById('educationPrograms');
    if (!eduContainer) return;

    try {
        const data = await api.get('/education-programs?limit=3');
        const programs = data.programs || [];

        if (programs.length === 0) {
            eduContainer.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 2rem;">등록된 교육프로그램이 없습니다.</p>';
            return;
        }

        eduContainer.innerHTML = programs.map(program => `
            <div class="news-item" onclick="showEducationDetail(${program.id})" style="cursor: pointer;">
                <div class="news-date">${escapeHtml(normalizeEduTypeLabel(program.type))} | ${escapeHtml(program.duration) || '-'}</div>
                <div class="news-content">
                    <h4>${escapeHtml(program.title)}</h4>
                    <p>강사: ${escapeHtml(program.instructor) || '-'} | 수강료: ${escapeHtml(program.cost) || '-'}</p>
                </div>
            </div>
        `).join('');
    } catch (e) {
        eduContainer.innerHTML = '<p style="text-align:center;color:#6b7280;padding:2rem;">교육프로그램을 불러올 수 없습니다.</p>';
    }
}

// 교육프로그램 상세보기 (API)
async function showEducationDetail(programId) {
    try {
        const data = await api.get(`/education-programs/${programId}`);
        const program = data.program;
        if (!program) return;

        document.getElementById('educationDetailTitle').textContent = program.title;
        document.getElementById('educationDetailPeriod').textContent = `${normalizeEduTypeLabel(program.type)} | ${program.duration || '-'}`;
        document.getElementById('educationDetailDeadline').textContent = program.category || '-';
        document.getElementById('educationDetailFee').textContent = program.cost || '-';
        document.getElementById('educationDetailDescription').textContent = program.description || '';
        document.getElementById('educationDetailModal').style.display = 'flex';
    } catch (e) {
        alert('프로그램 정보를 불러올 수 없습니다.');
    }
}

function closeEducationDetailModal() {
    document.getElementById('educationDetailModal').style.display = 'none';
}

// 회사/선생님 대시보드용 최근 소식 로드 (API)
async function loadRecentNewsForCompany() {
    const newsContainer = document.getElementById('recentNewsCompany');
    if (!newsContainer) return;

    try {
        const data = await api.get('/posts?limit=3');
        const posts = data.posts || [];

        if (posts.length === 0) {
            newsContainer.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 2rem;">등록된 소식이 없습니다.</p>';
            return;
        }

        newsContainer.innerHTML = posts.map(post => `
            <div class="news-item" onclick="showNewsDetail(${post.id})" style="cursor: pointer;">
                <div class="news-date">${new Date(post.created_at).toLocaleDateString('ko-KR')}</div>
                <div class="news-content">
                    <h4>${escapeHtml(post.title)}</h4>
                    <p>${escapeHtml((post.content || '').substring(0, 80))}${post.content && post.content.length > 80 ? '...' : ''}</p>
                </div>
            </div>
        `).join('');
    } catch (e) {
        newsContainer.innerHTML = '<p style="text-align:center;color:#6b7280;padding:2rem;">소식을 불러올 수 없습니다.</p>';
    }
}

// 회사/선생님 대시보드용 교육프로그램 로드 (API)
async function loadEducationProgramsForCompany() {
    const eduContainer = document.getElementById('educationProgramsCompany');
    if (!eduContainer) return;

    try {
        const data = await api.get('/education-programs?limit=3');
        const programs = data.programs || [];

        if (programs.length === 0) {
            eduContainer.innerHTML = '<p style="text-align: center; color: #6b7280; padding: 2rem;">등록된 교육프로그램이 없습니다.</p>';
            return;
        }

        eduContainer.innerHTML = programs.map(program => `
            <div class="news-item" onclick="showEducationDetail(${program.id})" style="cursor: pointer;">
                <div class="news-date">${escapeHtml(normalizeEduTypeLabel(program.type))} | ${escapeHtml(program.duration) || '-'}</div>
                <div class="news-content">
                    <h4>${escapeHtml(program.title)}</h4>
                    <p>강사: ${escapeHtml(program.instructor) || '-'} | 수강료: ${escapeHtml(program.cost) || '-'}</p>
                </div>
            </div>
        `).join('');
    } catch (e) {
        eduContainer.innerHTML = '<p style="text-align:center;color:#6b7280;padding:2rem;">교육프로그램을 불러올 수 없습니다.</p>';
    }
}

// 교사 대시보드 - 상담일지 최근 3건 표시 (API 연동, localStorage 폴백)
async function loadTeacherCounselingJournal() {
    const container = document.getElementById('journalDashboardList');
    if (!container) return;

    const user = auth.getCurrentUser();
    if (!user) return;

    function escH(str) {
        return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    function renderItems(journals) {
        if (journals.length === 0) {
            container.innerHTML = `<p style="text-align:center; color:#6b7280; padding:2rem;">작성된 상담일지가 없습니다.</p>`;
            return;
        }
        container.innerHTML = journals.slice(0, 3).map(j => {
            const dateStr = (formatLocalDate(j.counseling_date || j.counselingDate) || '-');
            const studentName = j.student_name || j.studentName || '-';
            return `
            <div class="applicant-item" style="cursor:pointer;" onclick="window.location.href='counseling-journal.html'">
                <div class="applicant-name">${escH(j.title || '')}</div>
                <div class="applicant-info">
                    <span>📅 ${dateStr}</span>
                    <span style="margin-left:0.8rem;">👤 ${escH(studentName)}</span>
                    <span style="margin-left:0.8rem; background:#e0e7ff; color:#3730a3; padding:0.15rem 0.5rem; border-radius:12px; font-size:0.78rem;">${escH(j.type || '')}</span>
                </div>
            </div>`;
        }).join('');
    }

    try {
        const token = localStorage.getItem('token') || '';
        const apiBase = typeof API_BASE_URL !== 'undefined' ? API_BASE_URL : '/api';
        const res = await fetch(`${apiBase}/counseling-journals`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!res.ok) throw new Error('API 오류');
        const data = await res.json();
        const journals = (data.journals || []).sort((a, b) =>
            new Date(b.created_at || b.createdAt) - new Date(a.created_at || a.createdAt)
        );
        renderItems(journals);
    } catch (e) {
        container.innerHTML = '<p style="text-align:center;color:#6b7280;padding:2rem;">상담일지를 불러올 수 없습니다.</p>';
    }
}
