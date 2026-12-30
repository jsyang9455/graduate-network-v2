document.addEventListener('DOMContentLoaded', async () => {
    if (!auth.requireStaffAdmin()) return;
    const user = await auth.whenUserLoaded();
    const userNameEl = document.getElementById('userName');
    if (userNameEl && user && user.name) userNameEl.textContent = user.name;

    document.getElementById('storyAddBtn')?.addEventListener('click', () => openStoryModal());
    document.getElementById('storyCancelBtn')?.addEventListener('click', closeStoryModal);
    document.getElementById('storyForm')?.addEventListener('submit', saveStory);
    document.getElementById('storyTableBody')?.addEventListener('click', onStoryTableClick);

    await loadStories();
});

function setStoryStatus(message) {
    const el = document.getElementById('storyStatus');
    if (!el) return;
    if (!message) {
        el.hidden = true;
        el.textContent = '';
        return;
    }
    el.hidden = false;
    el.textContent = message;
}

async function loadStories() {
    const tbody = document.getElementById('storyTableBody');
    if (!tbody) return;
    try {
        const data = await api.get('/success-stories/manage');
        const stories = data.stories || [];
        window.__stories = stories;
        if (!stories.length) {
            tbody.innerHTML = '';
            setStoryStatus('등록된 성공 스토리가 없습니다.');
            return;
        }
        setStoryStatus('');
        tbody.innerHTML = stories.map((story) => `
            <tr>
                <td>${escapeHtml(String(story.sort_order ?? ''))}</td>
                <td>${escapeHtml(story.display_name)}</td>
                <td>${escapeHtml(story.graduation_label || '-')}</td>
                <td>${escapeHtml(story.achievement)}</td>
                <td>
                    <div class="story-admin-actions">
                        <button type="button" class="btn btn-secondary btn-sm" data-story-edit="${story.id}">수정</button>
                        <button type="button" class="btn btn-secondary btn-sm" data-story-delete="${story.id}">삭제</button>
                    </div>
                </td>
            </tr>`).join('');
    } catch (err) {
        tbody.innerHTML = '';
        setStoryStatus('성공 스토리를 불러오지 못했습니다. ' + (err.message || ''));
    }
}

async function onStoryTableClick(event) {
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
            await loadStories();
        } catch (err) {
            alert('삭제하지 못했습니다. ' + (err.message || ''));
        }
    }
}

function openStoryModal(story) {
    const modal = document.getElementById('storyModal');
    document.getElementById('storyModalTitle').textContent = story ? '성공 스토리 수정' : '성공 스토리 등록';
    document.getElementById('storyId').value = story ? story.id : '';
    document.getElementById('storyName').value = story ? story.display_name : '';
    document.getElementById('storyGrad').value = story ? (story.graduation_label || '') : '';
    document.getElementById('storyAchievement').value = story ? story.achievement : '';
    document.getElementById('storySort').value = story && story.sort_order != null ? story.sort_order : '';
    modal.hidden = false;
    document.getElementById('storyName').focus();
}

function closeStoryModal() {
    const modal = document.getElementById('storyModal');
    if (modal) modal.hidden = true;
}

async function saveStory(event) {
    event.preventDefault();
    const id = document.getElementById('storyId').value;
    const sortRaw = document.getElementById('storySort').value;
    const body = {
        display_name: document.getElementById('storyName').value,
        graduation_label: document.getElementById('storyGrad').value,
        achievement: document.getElementById('storyAchievement').value,
    };
    if (sortRaw !== '') body.sort_order = Number(sortRaw);
    try {
        if (id) await api.put(`/success-stories/${id}`, body);
        else await api.post('/success-stories', body);
        closeStoryModal();
        await loadStories();
    } catch (err) {
        alert('저장하지 못했습니다. ' + (err.message || ''));
    }
}
