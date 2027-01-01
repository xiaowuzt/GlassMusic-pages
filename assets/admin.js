const apiUrl = (action) => `api/index.php?action=${encodeURIComponent(action)}`;
const byId = (id) => document.getElementById(id);
const cloud = document.querySelector('script[data-backend="cloud"]') ? await import('./supabase-api.js') : null;

const state = {
    csrfToken: '',
    data: null,
    activeView: 'dashboard',
    magicLink: Boolean(cloud),
    settingsDirty: false
};

function showToast(message, isError = false) {
    const toast = byId('admin-toast');
    toast.textContent = message;
    toast.classList.toggle('is-error', isError);
    toast.classList.add('is-visible');
    window.setTimeout(() => toast.classList.remove('is-visible'), 2400);
}

async function api(action, options = {}) {
    if (cloud) {
        const session = await cloud.getSession().catch(async (error) => {
            if (error.status === 400 || error.status === 401) {
                showLogin();
                await cloud.signOut();
            }
            throw error;
        });
        if (!session) {
            showLogin();
            throw new Error('请先登录。');
        }
        const handler = {
            'admin.data': cloud.loadAdminData,
            'admin.settings.save': cloud.saveSettings,
            'admin.announcement.save': cloud.saveAnnouncement,
            'admin.announcement.delete': cloud.deleteAnnouncement,
            'admin.release.save': cloud.saveRelease,
            'admin.release.delete': cloud.deleteRelease
        }[action];
        try {
            return await handler(session, options.body);
        } catch (error) {
            if (error.status === 401 || error.status === 403) {
                showLogin();
                await cloud.signOut();
            }
            throw error;
        }
    }
    const headers = { Accept: 'application/json', ...(options.headers || {}) };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (state.csrfToken && action !== 'admin.login') headers['X-CSRF-Token'] = state.csrfToken;
    const response = await fetch(apiUrl(action), {
        method: options.method || 'GET',
        credentials: 'same-origin',
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });
    const data = await response.json().catch(() => ({ ok: false, message: '服务器响应格式错误' }));
    if (response.status === 401 && action !== 'admin.login') {
        showLogin();
    }
    if (!response.ok || !data.ok) throw new Error(data.message || '操作失败');
    if (data.csrfToken) state.csrfToken = data.csrfToken;
    return data;
}

function showLogin() {
    byId('login-view').hidden = false;
    byId('admin-shell').hidden = true;
    state.csrfToken = '';
    state.data = null;
    state.settingsDirty = false;
    resetAnnouncementForm();
    resetReleaseForm();
    byId('settings-form').reset();
    byId('admin-announcement-list').replaceChildren();
    byId('admin-release-list').replaceChildren();
    switchView('dashboard');
}

function showAdmin() {
    byId('login-view').hidden = true;
    byId('admin-shell').hidden = false;
}

function formatDate(value) {
    if (!value) return '未记录';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
    }).format(date);
}

function switchView(view) {
    state.activeView = view;
    const titles = {
        dashboard: '运营概览',
        announcements: '公告管理',
        releases: '版本管理',
        maintenance: '维护与站点设置'
    };
    byId('view-title').textContent = titles[view] || '控制中心';
    document.querySelectorAll('[data-view]').forEach((button) => {
        button.classList.toggle('is-active', button.dataset.view === view);
    });
    document.querySelectorAll('[data-panel]').forEach((panel) => {
        panel.classList.toggle('is-active', panel.dataset.panel === view);
    });
}

function renderTrend(items) {
    const chart = byId('trend-chart');
    chart.replaceChildren();
    const max = Math.max(1, ...items.flatMap((item) => [item.active, item.new]));
    items.forEach((item) => {
        const column = document.createElement('div');
        column.className = 'trend-column';
        column.title = `${item.day} 活跃 ${item.active}，新增 ${item.new}`;
        const bars = document.createElement('div');
        bars.className = 'trend-bars';
        const active = document.createElement('span');
        active.className = 'trend-bar trend-bar--active';
        active.style.height = `${Math.max(3, item.active / max * 100)}%`;
        const fresh = document.createElement('span');
        fresh.className = 'trend-bar trend-bar--new';
        fresh.style.height = `${Math.max(3, item.new / max * 100)}%`;
        const label = document.createElement('small');
        label.textContent = item.day.slice(5);
        bars.append(active, fresh);
        column.append(bars, label);
        chart.append(column);
    });
}

function statusPill(text, tone) {
    const span = document.createElement('span');
    span.className = `record-status record-status--${tone}`;
    span.textContent = text;
    return span;
}

function actionButton(label, onClick, danger = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = danger ? 'text-button text-button--danger' : 'text-button';
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
}

function renderAnnouncements(items) {
    const list = byId('admin-announcement-list');
    list.replaceChildren();
    if (items.length === 0) {
        list.innerHTML = '<p class="empty-state">还没有公告。</p>';
        return;
    }
    items.forEach((item) => {
        const row = document.createElement('article');
        row.className = 'record-row';
        const body = document.createElement('div');
        const heading = document.createElement('div');
        heading.className = 'record-row__heading';
        const title = document.createElement('h3');
        title.textContent = item.title;
        heading.append(title, statusPill(item.published ? '已发布' : '草稿', item.published ? 'live' : 'draft'));
        const excerpt = document.createElement('p');
        excerpt.textContent = item.content;
        const time = document.createElement('small');
        time.textContent = `更新于 ${formatDate(item.updatedAt)}`;
        body.append(heading, excerpt, time);
        const actions = document.createElement('div');
        actions.className = 'record-actions';
        actions.append(
            actionButton('编辑', () => editAnnouncement(item)),
            actionButton('删除', () => deleteAnnouncement(item.id), true)
        );
        row.append(body, actions);
        list.append(row);
    });
}

function renderReleases(items) {
    const list = byId('admin-release-list');
    list.replaceChildren();
    if (items.length === 0) {
        list.innerHTML = '<p class="empty-state">还没有版本记录。</p>';
        return;
    }
    items.forEach((item) => {
        const row = document.createElement('article');
        row.className = 'record-row';
        const body = document.createElement('div');
        const heading = document.createElement('div');
        heading.className = 'record-row__heading';
        const title = document.createElement('h3');
        title.textContent = `v${item.versionName} · ${item.title}`;
        heading.append(
            title,
            statusPill(item.forceUpdate ? '强制' : '普通', item.forceUpdate ? 'force' : 'normal'),
            statusPill(item.published ? '已发布' : '草稿', item.published ? 'live' : 'draft')
        );
        const excerpt = document.createElement('p');
        excerpt.textContent = item.notes;
        const time = document.createElement('small');
        time.textContent = `versionCode ${item.versionCode} · ${formatDate(item.updatedAt)}`;
        body.append(heading, excerpt, time);
        const actions = document.createElement('div');
        actions.className = 'record-actions';
        actions.append(
            actionButton('编辑', () => editRelease(item)),
            actionButton('删除', () => deleteRelease(item.id), true)
        );
        row.append(body, actions);
        list.append(row);
    });
}

function renderSettings(settings) {
    byId('settings-form').dataset.revision = settings.updatedAt || '';
    byId('settings-site-name').value = settings.siteName || 'GlassMusic';
    byId('settings-group').value = settings.officialGroup || '1013680557';
    const maintenance = settings.maintenance || {};
    byId('maintenance-enabled').checked = Boolean(maintenance.enabled);
    byId('maintenance-title').value = maintenance.title || '系统维护中';
    byId('maintenance-message').value = maintenance.message || '';
    byId('maintenance-end').value = maintenance.estimatedEnd || '';
}

function renderData(data) {
    state.data = data;
    const dashboard = data.dashboard;
    byId('metric-active').textContent = dashboard.todayActive;
    byId('metric-new').textContent = dashboard.todayNew;
    byId('metric-total').textContent = dashboard.totalUsers;
    renderTrend(dashboard.trend || []);
    const maintenance = data.settings.maintenance || {};
    byId('dashboard-maintenance').textContent = maintenance.enabled ? `维护中：${maintenance.title}` : '服务正常';
    const publishedRelease = data.releases.find((item) => item.published);
    byId('dashboard-release').textContent = publishedRelease ? `v${publishedRelease.versionName} · ${publishedRelease.forceUpdate ? '强制更新' : '普通更新'}` : '暂未发布';
    const publishedCount = data.announcements.filter((item) => item.published).length;
    byId('dashboard-announcements').textContent = `${publishedCount} 条已发布`;
    renderAnnouncements(data.announcements || []);
    renderReleases(data.releases || []);
    if (!state.settingsDirty) renderSettings(data.settings || {});
}

async function refreshData(showMessage = false) {
    try {
        const data = await api('admin.data');
        renderData(data);
        if (showMessage) showToast('数据已刷新');
    } catch (error) {
        showToast(error.message, true);
    }
}

function resetAnnouncementForm() {
    byId('announcement-form').dataset.revision = '';
    byId('announcement-id').value = '';
    byId('announcement-title').value = '';
    byId('announcement-content').value = '';
    byId('announcement-published').checked = true;
    byId('announcement-form-title').textContent = '新建公告';
}

function editAnnouncement(item) {
    byId('announcement-form').dataset.revision = item.updatedAt || '';
    byId('announcement-id').value = item.id;
    byId('announcement-title').value = item.title;
    byId('announcement-content').value = item.content;
    byId('announcement-published').checked = Boolean(item.published);
    byId('announcement-form-title').textContent = '编辑公告';
    switchView('announcements');
    byId('announcement-title').focus();
}

async function deleteAnnouncement(id) {
    if (!window.confirm('确定删除这条公告吗？')) return;
    try {
        const updatedAt = state.data.announcements.find(i => i.id === id).updatedAt;
        await api('admin.announcement.delete', { method: 'POST', body: { id, updatedAt } });
        if (Number(byId('announcement-id').value) === id) resetAnnouncementForm();
        showToast('公告已删除');
        await refreshData();
    } catch (error) {
        showToast(error.message, true);
    }
}

function resetReleaseForm() {
    byId('release-form').dataset.revision = '';
    byId('release-id').value = '';
    byId('release-version-name').value = '';
    byId('release-version-code').value = '';
    byId('release-title-input').value = '';
    byId('release-notes-input').value = '';
    byId('release-download-url').value = '';
    byId('release-force').checked = false;
    byId('release-published').checked = true;
    byId('release-form-title').textContent = '发布版本';
}

function editRelease(item) {
    byId('release-form').dataset.revision = item.updatedAt || '';
    byId('release-id').value = item.id;
    byId('release-version-name').value = item.versionName;
    byId('release-version-code').value = item.versionCode;
    byId('release-title-input').value = item.title;
    byId('release-notes-input').value = item.notes;
    byId('release-download-url').value = item.downloadUrl;
    byId('release-force').checked = Boolean(item.forceUpdate);
    byId('release-published').checked = Boolean(item.published);
    byId('release-form-title').textContent = '编辑版本';
    switchView('releases');
    byId('release-version-name').focus();
}

async function deleteRelease(id) {
    if (!window.confirm('确定删除这条版本记录吗？')) return;
    try {
        const updatedAt = state.data.releases.find(i => i.id === id).updatedAt;
        await api('admin.release.delete', { method: 'POST', body: { id, updatedAt } });
        if (Number(byId('release-id').value) === id) resetReleaseForm();
        showToast('版本记录已删除');
        await refreshData();
    } catch (error) {
        showToast(error.message, true);
    }
}

function setLoginMethod(magicLink) {
    state.magicLink = magicLink;
    byId('login-hint').textContent = '';
    byId('login-error').textContent = '';
    byId('password-field').hidden = magicLink;
    byId('login-password').required = !magicLink;
    byId('login-password').value = '';
    byId('login-method').textContent = magicLink ? '使用密码登录' : '使用邮箱链接登录';
    byId('login-submit').textContent = magicLink ? '发送登录链接' : '登录';
    byId('login-description').textContent = magicLink
        ? '输入管理员邮箱，在邮件中打开一次性登录链接。'
        : '适用于已设置密码的云端管理员账号。';
}

if (cloud) {
    byId('email-field').hidden = false;
    byId('login-email').required = true;
    byId('login-method').hidden = false;
    byId('login-method').addEventListener('click', () => setLoginMethod(!state.magicLink));
    setLoginMethod(true);
}

byId('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    byId('login-error').textContent = '';
    byId('login-hint').textContent = '';
    byId('login-submit').disabled = true;
    byId('login-method').disabled = true;
    try {
        const email = byId('login-email').value;
        if (state.magicLink) {
            await cloud.requestMagicLink(email);
            byId('login-hint').textContent = '请查收登录邮件，在需要管理网站的设备上打开链接。';
            return;
        }
        const password = byId('login-password').value;
        if (cloud) await cloud.signIn(email, password);
        else await api('admin.login', { method: 'POST', body: { password } });
        byId('login-password').value = '';
        renderData(await api('admin.data'));
        showAdmin();
    } catch (error) {
        byId('login-error').textContent = error.message;
    } finally {
        byId('login-submit').disabled = false;
        byId('login-method').disabled = false;
    }
});

byId('logout-button').addEventListener('click', async () => {
    try {
        if (cloud) await cloud.signOut();
        else await api('admin.logout', { method: 'POST', body: {} });
    } finally {
        showLogin();
    }
});

document.querySelectorAll('[data-view]').forEach((button) => {
    button.addEventListener('click', () => switchView(button.dataset.view));
});

byId('settings-form').addEventListener('input', () => { state.settingsDirty = true; });
byId('refresh-button').addEventListener('click', () => {
    if (state.settingsDirty && !window.confirm('刷新将放弃未保存的站点设置，继续吗？')) return;
    state.settingsDirty = false;
    refreshData(true);
});
byId('announcement-reset').addEventListener('click', resetAnnouncementForm);
byId('release-reset').addEventListener('click', resetReleaseForm);

function onSave(id, submit) {
    byId(id).addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = event.target.querySelector('button[type=submit]');
        if (button.disabled) return;
        button.disabled = true;
        try {
            await submit(event);
        } catch (error) {
            showToast(error.message, true);
        } finally {
            button.disabled = false;
        }
    });
}

onSave('announcement-form', async (event) => {
    await api('admin.announcement.save', {
        method: 'POST',
        body: {
            id: Number(byId('announcement-id').value) || 0,
            updatedAt: event.target.dataset.revision,
            title: byId('announcement-title').value,
            content: byId('announcement-content').value,
            published: byId('announcement-published').checked
        }
    });
    resetAnnouncementForm();
    showToast('公告已保存');
    await refreshData();
});

onSave('release-form', async (event) => {
    await api('admin.release.save', {
        method: 'POST',
        body: {
            id: Number(byId('release-id').value) || 0,
            updatedAt: event.target.dataset.revision,
            versionName: byId('release-version-name').value,
            versionCode: Number(byId('release-version-code').value),
            title: byId('release-title-input').value,
            notes: byId('release-notes-input').value,
            downloadUrl: byId('release-download-url').value,
            forceUpdate: byId('release-force').checked,
            published: byId('release-published').checked
        }
    });
    resetReleaseForm();
    showToast('版本已保存');
    await refreshData();
});

onSave('settings-form', async (event) => {
    await api('admin.settings.save', {
        method: 'POST',
        body: {
            updatedAt: event.target.dataset.revision,
            siteName: byId('settings-site-name').value,
            officialGroup: byId('settings-group').value,
            maintenance: {
                enabled: byId('maintenance-enabled').checked,
                title: byId('maintenance-title').value,
                message: byId('maintenance-message').value,
                estimatedEnd: byId('maintenance-end').value
            }
        }
    });
    state.settingsDirty = false;
    showToast('设置已保存');
    await refreshData();
});

async function initialize() {
    try {
        const authenticated = cloud ? await cloud.getSession() : (await api('admin.session')).authenticated;
        if (!authenticated) {
            showLogin();
            return;
        }
        renderData(await api('admin.data'));
        showAdmin();
    } catch (error) {
        showLogin();
        byId('login-error').textContent = error.message;
    }
}

initialize();
