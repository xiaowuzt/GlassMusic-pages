const cloud = !!document.querySelector('script[data-backend="cloud"]');

const byId = (id) => document.getElementById(id);
const toast = byId('toast');

function showToast(message) {
    toast.textContent = message;
    toast.classList.add('is-visible');
    window.setTimeout(() => toast.classList.remove('is-visible'), 2200);
}

function formatDate(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('zh-CN', {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
    }).format(date);
}

function setDownloadLink(element, release) {
    if (!release?.downloadUrl) {
        element.classList.add('is-disabled');
        element.setAttribute('aria-disabled', 'true');
        element.removeAttribute('href');
        return;
    }
    element.href = release.downloadUrl;
    element.classList.remove('is-disabled');
    element.setAttribute('aria-disabled', 'false');
}

function renderStatus(maintenance) {
    const band = byId('service-status');
    const dot = byId('status-dot');
    const title = byId('status-title');
    const message = byId('status-message');
    const active = Boolean(maintenance?.enabled);
    band.classList.toggle('is-maintenance', active);
    dot.classList.toggle('is-maintenance', active);
    title.textContent = active ? (maintenance.title || '系统维护中') : '服务运行正常';
    message.textContent = active
        ? [maintenance.message, maintenance.estimatedEnd].filter(Boolean).join(' · ')
        : '公告、更新与下载服务可用';
}

function renderRelease(release) {
    const panel = byId('release-panel');
    panel.classList.remove('is-loading');
    if (!release) {
        byId('release-version').textContent = '暂无版本';
        byId('release-type').textContent = '未发布';
        byId('release-title').textContent = '暂未发布下载版本';
        byId('release-notes').textContent = '请关注后续公告。';
        byId('release-time').textContent = '';
        setDownloadLink(byId('release-download'), null);
        setDownloadLink(byId('primary-download'), null);
        byId('primary-download').textContent = '暂无下载';
        return;
    }
    byId('release-version').textContent = `v${release.versionName}`;
    byId('release-type').textContent = release.forceUpdate ? '强制更新' : '普通更新';
    byId('release-type').classList.toggle('is-force', Boolean(release.forceUpdate));
    byId('release-title').textContent = release.title || '版本更新';
    byId('release-notes').textContent = release.notes || '本次更新未填写说明。';
    byId('release-time').textContent = formatDate(release.updatedAt);
    setDownloadLink(byId('release-download'), release);
    setDownloadLink(byId('primary-download'), release);
    byId('primary-download').textContent = release.downloadUrl ? `下载 v${release.versionName}` : '下载暂不可用';
    byId('release-download').textContent = release.downloadUrl ? '下载 APK' : '下载暂不可用';
}

function renderAnnouncements(items) {
    const list = byId('announcement-list');
    list.replaceChildren();
    byId('announcement-count').textContent = `${items.length} 条已发布`;
    if (items.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'empty-state';
        empty.textContent = '暂时没有公告。';
        list.append(empty);
        return;
    }
    items.forEach((item) => {
        const article = document.createElement('article');
        article.className = 'announcement-card';
        const meta = document.createElement('time');
        meta.textContent = formatDate(item.updatedAt);
        const title = document.createElement('h3');
        title.textContent = item.title;
        const content = document.createElement('p');
        content.textContent = item.content;
        article.append(meta, title, content);
        list.append(article);
    });
}

async function loadSite() {
    try {
        let data;
        if (cloud) {
            const api = await import('./supabase-api.js');
            try {
                data = await api.loadPublicSnapshot();
            } catch {
                const response = await fetch('site.json', { cache: 'no-cache' });
                data = await response.json();
                if (!response.ok || !data.ok) throw new Error('读取失败');
                showToast('云端暂时不可用，正在显示上次发布的快照。');
            }
            if (data.latestRelease && !api.validDownload(data.latestRelease.downloadUrl)) {
                data.latestRelease.downloadUrl = '';
            }
        } else {
            const response = await fetch('api/index.php?action=public.site', { headers: { Accept: 'application/json' } });
            data = await response.json();
            if (!response.ok || !data.ok) throw new Error(data.message || '读取失败');
        }
        document.title = `${data.site.name} | 公告与更新`;
        byId('hero-title').textContent = data.site.name;
        document.querySelector('.brand span:last-child').textContent = data.site.name;
        byId('official-group').textContent = data.site.officialGroup || '1013680557';
        if (!data.maintenance?.enabled) {
            byId('status-title').textContent = '版本与公告';
            byId('status-message').textContent = data.latestRelease?.downloadUrl
                ? '请查看下方版本说明。' : '下载链接暂不可用，请关注后续公告。';
        } else {
            renderStatus(data.maintenance);
        }
        renderRelease(data.latestRelease);
        renderAnnouncements(Array.isArray(data.announcements) ? data.announcements : []);
    } catch (error) {
        renderStatus({ enabled: true, title: '状态读取失败', message: '暂时无法连接发布服务' });
        renderRelease(null);
        renderAnnouncements([]);
    }
}

byId('copy-group').addEventListener('click', async () => {
    const group = byId('official-group').textContent.trim();
    try {
        await navigator.clipboard.writeText(group);
        showToast('群号已复制');
    } catch {
        showToast(`官方群：${group}`);
    }
});

loadSite();
