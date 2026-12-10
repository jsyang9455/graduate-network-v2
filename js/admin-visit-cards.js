// admin-users.html 「방문조사카드」 탭 — REQ-JOB-008 (승인/반려/PDF)
// 권한: company_approval write (서버 가드). 새 관리자 사이드바 항목 없음.
(function () {
    const STATUS = {
        draft: ['임시저장', 'draft'], submitted: ['승인 대기', 'submitted'],
        approved: ['승인', 'approved'], rejected: ['반려', 'rejected'],
    };
    let rows = [];
    let openId = null;

    const el = (id) => document.getElementById(id);
    const esc = (v) => FormSheet.esc(v);
    const badge = (st) => { const [t, c] = STATUS[st] || [st, 'draft']; return `<span class="fs-badge fs-badge--${c}">${esc(t)}</span>`; };
    const d = (v) => (v ? formatLocalDate(v) : '-');

    async function loadVisitCards() {
        const tbody = el('visitCardsTableBody');
        if (!tbody) return;
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:2rem;color:#6b7280;">불러오는 중...</td></tr>';
        const status = el('visitCardStatusFilter')?.value;
        try {
            const data = await api.visitCards.list(status ? { status } : {});
            rows = data.cards || data.items || data.visit_cards || [];
            if (status === 'submitted') {
                const c = el('visitCardPendingCount');
                if (c) c.textContent = rows.length;
            }
            if (!rows.length) {
                tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:2rem;color:#9ca3af;">해당 카드가 없습니다.</td></tr>';
                return;
            }
            tbody.innerHTML = rows.map((c) => `<tr>
                <td style="padding:0.85rem;">${esc(c.payload?.company?.name || c.company_name || '-')}</td>
                <td style="padding:0.85rem;">${esc(c.created_by_name || c.author_name || c.created_by || '-')}</td>
                <td style="padding:0.85rem;">${esc(c.visitor_name || '-')} / ${esc(d(c.visit_date))}</td>
                <td style="padding:0.85rem;">${badge(c.status)}</td>
                <td style="padding:0.85rem;">${esc(d(c.submitted_at || c.updated_at || c.created_at))}</td>
                <td style="padding:0.85rem;text-align:center;"><button class="btn btn-secondary btn-sm" data-vc="${esc(c.id)}">상세</button></td>
            </tr>`).join('');
            tbody.querySelectorAll('[data-vc]').forEach((b) => { b.onclick = () => openVisitCard(b.getAttribute('data-vc')); });
        } catch (e) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:2rem;color:#b91c1c;">${esc(FormSheet.errMessage(e, '목록을 불러오지 못했습니다.'))}</td></tr>`;
            FormSheet.toast(FormSheet.errMessage(e, '목록 조회 실패'), true);
        }
    }
    window.loadVisitCards = loadVisitCards;

    async function loadVisitCardPendingCount() {
        try {
            const data = await api.visitCards.list({ status: 'submitted' });
            const c = el('visitCardPendingCount');
            if (c) c.textContent = (data.cards || data.items || data.visit_cards || []).length;
        } catch (_) {
            const c = el('visitCardPendingCount');
            if (c) c.textContent = '-';
        }
    }

    // 상세: form1 섹션을 읽기 전용 표로
    function line(label, value) {
        return `<tr><th class="fs-label">${esc(label)}</th><td>${esc(value == null || value === '' ? '-' : value)}</td></tr>`;
    }
    function detailHtml(c) {
        const p = c.payload || {};
        const co = p.company || {}, hi = p.hiring || {}, cd = p.conditions || {}, pr = p.process || {};
        const welfareLabel = { insurance4: '4대보험', meal: '중식', dorm: '기숙사', bus: '통근버스', other: '그 외' };
        const welfare = (cd.welfare || []).map((w) => welfareLabel[w] || w).join(', ') + (cd.welfare_other ? ` (${cd.welfare_other})` : '');
        const sec = (title, inner) => `<table class="form-sheet" style="margin-bottom:0.75rem;"><caption>${title}</caption><colgroup><col style="width:9rem"><col></colgroup><tbody>${inner}</tbody></table>`;
        return `<p style="margin:0 0 0.6rem;">${badge(c.status)} ${c.rejection_reason ? `<span style="color:#991b1b;">반려 사유: ${esc(c.rejection_reason)}</span>` : ''}</p>`
            + sec('업체현황',
                line('사업체명', co.name) + line('대표자', co.representative) + line('사업자등록번호', co.biz_no) + line('홈페이지', co.homepage)
                + line('주소', co.address) + line('전화 / FAX', `${co.phone || '-'} / ${co.fax || '-'}`) + line('업종', co.industry)
                + line('채용담당자', [co.hr_title, co.hr_name, co.hr_phone, co.hr_email].filter(Boolean).join(' · '))
                + line('사업내용', co.business) + line('종업원 수', co.employees)
                + line('병역특례', co.military === 'designated' ? '지정' : (co.military === 'not_designated' ? '미지정' : '')))
            + sec('구인사항',
                line('채용인원', hi.count) + line('근무예정지', hi.location) + line('채용분야', hi.field)
                + line('근무형태', hi.work_type === 'regular' ? '정규' : (hi.work_type === 'irregular' ? '비정규' : ''))
                + line('직무내용', hi.duties) + line('우대사항', hi.preferences) + line('전공학과', hi.majors))
            + sec('근로조건',
                line('급여액', cd.salary) + line('근무시간', cd.hours) + line('주 근로시간', cd.weekly_hours)
                + line('일 기본/연장', `${cd.daily_basic || '-'} / ${cd.daily_overtime || '-'}`) + line('식사/휴게', cd.meal_break) + line('복리후생', welfare))
            + sec('전형사항',
                line('접수기간', pr.apply_period) + line('접수방법', pr.apply_method) + line('접수서류', pr.documents)
                + line('면접예정일', pr.interview_date) + line('입사예정일', pr.join_date))
            + sec('기타 · 방문자',
                line('기타사항', p.etc?.note) + line('방문자', `${c.visitor_name || '-'} (${c.visitor_phone || '-'})`) + line('방문일', d(c.visit_date)));
    }

    async function openVisitCard(id) {
        let card = rows.find((r) => String(r.id) === String(id));
        try {
            const data = await api.visitCards.get(id);
            card = data.card || data.visit_card || data;
        } catch (e) {
            if (!card) { FormSheet.toast('카드를 열 수 없습니다: ' + FormSheet.errMessage(e), true); return; }
        }
        openId = card.id;
        el('visitCardModalTitle').textContent = '방문조사카드 — ' + (card.payload?.company?.name || '');
        el('visitCardDetail').innerHTML = detailHtml(card);
        const reviewable = card.status === 'submitted' || card.status === 'rejected' || card.status === 'approved';
        el('vcApproveBtn').style.display = reviewable && card.status !== 'approved' ? '' : 'none';
        el('vcRejectBtn').style.display = card.status === 'submitted' || card.status === 'approved' ? '' : 'none';
        el('vcPdfBtn').textContent = card.status === 'approved' ? 'PDF 다운로드' : '미승인 미리보기 PDF';
        el('visitCardModal').style.display = 'flex';
    }

    function closeVisitCardModal() {
        el('visitCardModal').style.display = 'none';
        openId = null;
    }
    window.closeVisitCardModal = closeVisitCardModal;

    async function approve() {
        if (!openId || !confirm('이 방문조사카드를 승인하시겠습니까?')) return;
        try {
            await api.visitCards.review(openId, 'approved');
            FormSheet.toast('승인했습니다.');
            closeVisitCardModal();
            loadVisitCards();
            loadVisitCardPendingCount();
        } catch (e) {
            FormSheet.toast('승인 실패: ' + FormSheet.errMessage(e), true);
        }
    }

    async function reject() {
        if (!openId) return;
        const reason = prompt('반려 사유를 입력하세요. (필수)');
        if (reason == null) return;
        if (!reason.trim()) { FormSheet.toast('반려 사유가 필요합니다.', true); return; }
        try {
            await api.visitCards.review(openId, 'rejected', reason.trim());
            FormSheet.toast('반려했습니다.');
            closeVisitCardModal();
            loadVisitCards();
            loadVisitCardPendingCount();
        } catch (e) {
            FormSheet.toast('반려 실패: ' + FormSheet.errMessage(e), true);
        }
    }

    async function pdf() {
        if (!openId) return;
        try {
            await api.visitCards.pdf(openId);
        } catch (e) {
            FormSheet.toast('PDF 실패: ' + FormSheet.errMessage(e), true);
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        el('vcApproveBtn')?.addEventListener('click', approve);
        el('vcRejectBtn')?.addEventListener('click', reject);
        el('vcPdfBtn')?.addEventListener('click', pdf);
        el('visitCardStatusFilter')?.addEventListener('change', () => { if (typeof currentView !== 'undefined' && currentView === 'visitcards') loadVisitCards(); });
        loadVisitCardPendingCount();
    });
})();
