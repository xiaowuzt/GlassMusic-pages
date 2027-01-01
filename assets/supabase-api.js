import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './supabase-config.js';

const SESSION_KEY = 'glassmusic.supabase.session';
const REST_URL = `${SUPABASE_URL}/rest/v1`;
const AUTH_URL = `${SUPABASE_URL}/auth/v1`;

function mapSettings(row = {}) {
    return {
        updatedAt: row.updated_at,
        siteName: row.site_name || 'GlassMusic',
        officialGroup: row.official_group || '1013680557',
        maintenance: {
            enabled: Boolean(row.maintenance_enabled),
            title: row.maintenance_title || '系统维护中',
            message: row.maintenance_message || '服务正在维护，请稍后再试。',
            estimatedEnd: row.estimated_end || ''
        }
    };
}

function mapAnnouncement(row = {}) {
    return {
        id: Number(row.id || 0),
        title: row.title || '',
        content: row.content || '',
        createdAt: row.created_at || '',
        updatedAt: row.updated_at || ''
    };
}

function mapRelease(row = {}) {
    return {
        id: Number(row.id || 0),
        versionName: row.version_name || '',
        versionCode: Number(row.version_code || 0),
        title: row.title || '',
        notes: row.notes || '',
        downloadUrl: row.download_url || '',
        forceUpdate: Boolean(row.force_update),
        published: Boolean(row.published),
        createdAt: row.created_at || '',
        updatedAt: row.updated_at || ''
    };
}

function readStoredSession() {
    try {
        const raw = window.sessionStorage.getItem(SESSION_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

function storeSession(session) {
    if (session?.access_token) {
        window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } else {
        window.sessionStorage.removeItem(SESSION_KEY);
    }
    return session;
}

async function jsonRequest(url, options = {}) {
    const response = await fetch(url, {signal: AbortSignal.timeout(15000), ...options});
    const data = await response.json().catch(() => null);
    if (!response.ok) {
        const message = response.status === 429 ? '请求过于频繁，请稍后再试。'
            : data?.error_code === 'invalid_credentials' ? '邮箱或密码错误。'
            : data?.error_code === 'email_address_not_authorized' ? '请使用项目已授权的管理员邮箱。'
            : response.status === 401 || response.status === 403 ? '登录已失效或没有管理权限。'
            : '云端服务请求失败，请稍后重试。';
        throw Object.assign(new Error(message), { status: response.status });
    }
    if (data === null) throw new Error('云端未返回有效数据。');
    return data;
}

function authHeaders(accessToken = '') {
    return {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
    };
}

async function rest(path, options = {}, accessToken = '') {
    const headers = {
        ...authHeaders(accessToken),
        Accept: 'application/json',
        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(options.headers || {})
    };
    return jsonRequest(`${REST_URL}/${path}`, {
        ...options,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });
}

export function consumeAuthRedirect() {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (params.has('error') || params.has('access_token')) {
        window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`);
    }
    if (params.has('error')) throw new Error('登录链接已失效，请重新发送。');
    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');
    if (!accessToken || !refreshToken) return;
    const expiresIn = Number(params.get('expires_in') || 3600);
    storeSession({
        access_token: accessToken,
        refresh_token: refreshToken,
        token_type: params.get('token_type') || 'bearer',
        expires_in: expiresIn,
        expires_at: Math.floor(Date.now() / 1000) + expiresIn
    });
}

async function refreshSession(session) {
    if (!session?.refresh_token) return null;
    const refreshed = await jsonRequest(`${AUTH_URL}/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: {
            ...authHeaders(),
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ refresh_token: session.refresh_token })
    });
    return storeSession({
        ...refreshed,
        expires_at: Math.floor(Date.now() / 1000) + Number(refreshed.expires_in || 3600)
    });
}

let refreshing;
export async function getSession() {
    consumeAuthRedirect();
    let session = readStoredSession();
    if (!session?.access_token) return null;
    if (Number(session.expires_at || 0) <= Math.floor(Date.now() / 1000) + 30) {
        refreshing ??= refreshSession(session).finally(() => { refreshing = null; });
        session = await refreshing;
    }
    if (!session?.access_token) return null;
    return session;
}

export async function signIn(email, password) {
    const data = await jsonRequest(`${AUTH_URL}/token?grant_type=password`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({email: email.trim(), password})
    });
    return storeSession({...data, expires_at: data.expires_at || Math.floor(Date.now()/1000) + data.expires_in});
}

export async function requestMagicLink(email) {
    const redirectTo = new URL('admin.html', window.location.href).href;
    await jsonRequest(`${AUTH_URL}/otp?redirect_to=${encodeURIComponent(redirectTo)}`, {
        method: 'POST',
        headers: {
            ...authHeaders(),
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            email: email.trim().toLowerCase(),
            create_user: true
        })
    });
}

export async function signOut() {
    const session = readStoredSession();
    storeSession(null);
    if (session?.access_token) {
        await fetch(`${AUTH_URL}/logout?scope=local`, {
            method: 'POST',
            signal: AbortSignal.timeout(5000),
            headers: authHeaders(session.access_token)
        }).catch(() => {});
    }
}

export async function loadPublicSnapshot() {
    const data = await rest('rpc/glassmusic_bootstrap', {method: 'POST', body: {}, signal: AbortSignal.timeout(6500)});
    if (!data?.ok || !data.site) throw new Error('云端站点数据不可用');
    return data;
}

export async function requireAdmin(session) {
    const result = await rest('rpc/glassmusic_is_admin', {
        method: 'POST',
        body: {}
    }, session.access_token);
    if (result !== true) throw Object.assign(new Error('这个邮箱没有 GlassMusic 后台权限'), { status: 403 });
    return session;
}

export async function loadAdminData(session) {
    await requireAdmin(session);
    const [settingsRows, announcements, releases, dashboard] = await Promise.all([
        rest('site_settings?select=*&id=eq.default', {}, session.access_token),
        rest('announcements?select=*&order=updated_at.desc,id.desc', {}, session.access_token),
        rest('releases?select=*&order=version_code.desc,updated_at.desc,id.desc', {}, session.access_token),
        rest('rpc/glassmusic_dashboard', { method: 'POST', body: {} }, session.access_token)
    ]);
    if (settingsRows.length !== 1) throw new Error('未能读取站点设置。');
    return {
        ok: true,
        dashboard,
        settings: mapSettings(settingsRows[0]),
        announcements: announcements.map((item) => ({
            ...mapAnnouncement(item),
            published: Boolean(item.published)
        })),
        releases: releases.map(mapRelease)
    };
}

async function write(session, table, item, body) {
    const method = !body ? 'DELETE' : item.id ? 'PATCH' : 'POST';
    let path = table;
    if (method !== 'POST') {
        if (!item.id || !item.updatedAt) throw new Error('记录版本缺失，请刷新后重新编辑。');
        path += `?id=eq.${encodeURIComponent(item.id)}&updated_at=eq.${encodeURIComponent(item.updatedAt)}`;
    }
    const rows = await rest(path, {
        method,
        headers: { Prefer: 'return=representation' },
        body
    }, session.access_token);
    if (rows.length !== 1) throw new Error('记录已被更改或删除，请刷新后重新编辑。');
}

export function saveSettings(session, item) {
    return write(session, 'site_settings', { ...item, id: 'default' }, {
        site_name: item.siteName,
        official_group: item.officialGroup,
        maintenance_enabled: item.maintenance.enabled,
        maintenance_title: item.maintenance.title,
        maintenance_message: item.maintenance.message,
        estimated_end: item.maintenance.estimatedEnd
    });
}

export function saveAnnouncement(session, item) {
    return write(session, 'announcements', item, {
        title: item.title, content: item.content, published: item.published
    });
}

export function saveRelease(session, item) {
    if (!validDownload(item.downloadUrl)) throw new Error('请填写有效的 HTTPS 下载地址。');
    return write(session, 'releases', item, {
        version_name: item.versionName,
        version_code: Number(item.versionCode),
        title: item.title,
        notes: item.notes,
        download_url: item.downloadUrl,
        force_update: Boolean(item.forceUpdate),
        published: Boolean(item.published)
    });
}

export const deleteRelease = (session, item) => write(session, 'releases', item);
export const deleteAnnouncement = (session, item) => write(session, 'announcements', item);

export function validDownload(value) {
    if (!/^https:\/\/[^/\\\s@]+\/[^\s\\]+$/i.test(value)) return false;
    try {
        const url = new URL(value);
        return !!url.hostname && !url.username && !url.password;
    } catch {
        return false;
    }
}
