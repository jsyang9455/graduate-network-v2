// Main page functionality
document.addEventListener('DOMContentLoaded', function() {
    // Real-time stats update (1회만 실행)
    updateStats();

    // Smooth scroll
    setupSmoothScroll();

    setupHeroCarousel();
    loadSuccessStories();
});

function setupHeroCarousel() {
    const root = document.getElementById('heroCarousel');
    if (!root) return;
    const slides = Array.from(root.querySelectorAll('.hero-slide'));
    if (slides.length < 2) return;

    const currentEl = root.querySelector('[data-hero-current]');
    const totalEl = root.querySelector('[data-hero-total]');
    if (totalEl) totalEl.textContent = String(slides.length);

    let index = 0;
    let timer = null;
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function show(next) {
        index = (next + slides.length) % slides.length;
        slides.forEach((slide, i) => {
            const active = i === index;
            slide.classList.toggle('is-active', active);
            slide.setAttribute('aria-hidden', active ? 'false' : 'true');
            slide.querySelectorAll('a, button').forEach((el) => {
                if (active) el.removeAttribute('tabindex');
                else el.setAttribute('tabindex', '-1');
            });
        });
        if (currentEl) currentEl.textContent = String(index + 1);
    }

    function start() {
        if (reduceMotion) return;
        stop();
        timer = setInterval(() => show(index + 1), 6000);
    }

    function stop() {
        if (timer) clearInterval(timer);
        timer = null;
    }

    root.querySelector('[data-hero-prev]')?.addEventListener('click', () => { show(index - 1); start(); });
    root.querySelector('[data-hero-next]')?.addEventListener('click', () => { show(index + 1); start(); });
    root.addEventListener('mouseenter', stop);
    root.addEventListener('mouseleave', start);
    root.addEventListener('focusin', stop);
    root.addEventListener('focusout', start);

    show(0);
    start();
}

async function updateStats() {
    try {
        const stats = await api.get('/stats');

        const totalStudentsEl = document.getElementById('totalStudents');
        const employmentRateEl = document.getElementById('employmentRate');
        const activeMembersEl = document.getElementById('activeMembers');

        if (totalStudentsEl && stats.total_students) {
            totalStudentsEl.textContent = stats.total_students.value || '0';
            const lbl = totalStudentsEl.closest('.stat-card')?.querySelector('.stat-label');
            if (lbl && stats.total_students.label) lbl.textContent = stats.total_students.label;
        }
        if (employmentRateEl && stats.employment_rate) {
            employmentRateEl.textContent = stats.employment_rate.value || '0%';
            const lbl = employmentRateEl.closest('.stat-card')?.querySelector('.stat-label');
            if (lbl && stats.employment_rate.label) lbl.textContent = stats.employment_rate.label;
        }
        if (activeMembersEl && stats.active_members) {
            activeMembersEl.textContent = stats.active_members.value || '0';
            const lbl = activeMembersEl.closest('.stat-card')?.querySelector('.stat-label');
            if (lbl && stats.active_members.label) lbl.textContent = stats.active_members.label;
        }
    } catch (error) {
        // 조용히 실패 (콘솔 에러 스팸 방지)
    }
}

function setupSmoothScroll() {
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', function(e) {
            e.preventDefault();
            const target = document.querySelector(this.getAttribute('href'));
            if (target) {
                target.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });
            }
        });
    });
}

function setupScrollAnimations() {
    const observerOptions = {
        threshold: 0.1,
        rootMargin: '0px 0px -100px 0px'
    };

    const observer = new IntersectionObserver(function(entries) {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('fade-in-up');
            }
        });
    }, observerOptions);

    document.querySelectorAll('.service-card, .story-card').forEach(el => {
        observer.observe(el);
    });
}

let storyAdmin = false;

function storyInitial(name) {
    const text = String(name || '').trim();
    return text ? text.charAt(0) : '졸';
}

function renderStories(stories) {
    const grid = document.getElementById('storiesGrid');
    if (!grid) return;
    if (!stories.length) {
        grid.innerHTML = '<p style="color:#6b7280;">등록된 성공 스토리가 없습니다.</p>';
        return;
    }
    grid.innerHTML = stories.map((story) => {
        const title = `${story.display_name}${story.graduation_label ? ` (${story.graduation_label})` : ''}`;
        const actions = storyAdmin ? `
            <div class="story-admin-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-story-edit="${story.id}">수정</button>
                <button type="button" class="btn btn-secondary btn-sm" data-story-delete="${story.id}">삭제</button>
            </div>` : '';
        return `
            <div class="story-card">
                <div class="story-profile">
                    <div class="profile-img">${escapeHtml(storyInitial(story.display_name))}</div>
                    <div class="profile-info">
                        <h3>${escapeHtml(title)}</h3>
                        <p class="role">${escapeHtml(story.achievement)}</p>
                    </div>
                </div>
                ${actions}
            </div>`;
    }).join('');
    setupScrollAnimations();
}

async function loadSuccessStories() {
    const grid = document.getElementById('storiesGrid');
    if (!grid) return;
    try {
        if (typeof auth !== 'undefined' && auth.isLoggedIn && auth.isLoggedIn()) {
            const user = await auth.whenUserLoaded();
            storyAdmin = !!(user && auth.isStaffAdmin(user));
        }
        const addBtn = document.getElementById('storyAddBtn');
        if (addBtn) addBtn.style.display = storyAdmin ? '' : 'none';
        const data = storyAdmin
            ? await api.get('/success-stories/manage')
            : await api.get('/success-stories');
        window.__stories = data.stories || [];
        renderStories(window.__stories);
    } catch (err) {
        console.error('성공 스토리 로드 실패:', err);
    }
    bindStoryAdmin();
}

function bindStoryAdmin() {
    const addBtn = document.getElementById('storyAddBtn');
    const modal = document.getElementById('storyModal');
    const form = document.getElementById('storyForm');
    if (!storyAdmin || !modal || !form || form.dataset.bound === '1') return;
    form.dataset.bound = '1';
    addBtn?.addEventListener('click', () => openStoryModal());
    document.getElementById('storyCancelBtn')?.addEventListener('click', closeStoryModal);
    form.addEventListener('submit', saveStory);
    document.getElementById('storiesGrid')?.addEventListener('click', async (event) => {
        const editId = event.target.getAttribute('data-story-edit');
        const deleteId = event.target.getAttribute('data-story-delete');
        if (editId) {
            const story = (window.__stories || []).find((s) => String(s.id) === String(editId));
            if (story) openStoryModal(story);
        }
        if (deleteId) {
            if (!confirm('이 성공 스토리를 삭제할까요?')) return;
            try {
                await api.delete(`/success-stories/${deleteId}`);
                await loadSuccessStories();
            } catch (err) {
                alert('삭제하지 못했습니다. ' + (err.message || ''));
            }
        }
    });
}

function openStoryModal(story) {
    const modal = document.getElementById('storyModal');
    document.getElementById('storyModalTitle').textContent = story ? '성공 스토리 수정' : '성공 스토리 등록';
    document.getElementById('storyId').value = story ? story.id : '';
    document.getElementById('storyName').value = story ? story.display_name : '';
    document.getElementById('storyGrad').value = story ? (story.graduation_label || '') : '';
    document.getElementById('storyAchievement').value = story ? story.achievement : '';
    modal.hidden = false;
}

function closeStoryModal() {
    const modal = document.getElementById('storyModal');
    if (modal) modal.hidden = true;
}

async function saveStory(event) {
    event.preventDefault();
    const id = document.getElementById('storyId').value;
    const body = {
        display_name: document.getElementById('storyName').value,
        graduation_label: document.getElementById('storyGrad').value,
        achievement: document.getElementById('storyAchievement').value,
    };
    try {
        if (id) await api.put(`/success-stories/${id}`, body);
        else await api.post('/success-stories', body);
        closeStoryModal();
        await loadSuccessStories();
    } catch (err) {
        alert('저장하지 못했습니다. ' + (err.message || ''));
    }
}

// Navigate to service with authentication check
function navigateWithAuth(event, url) {
    event.preventDefault();
    event.stopPropagation();
    
    // Check if user is logged in
    if (!auth.isLoggedIn()) {
        alert('로그인이 필요한 서비스입니다.');
        window.location.href = `login.html?returnUrl=${encodeURIComponent(url)}`;
        return;
    }
    
    // User is logged in, navigate to the page
    window.location.href = url;
}
