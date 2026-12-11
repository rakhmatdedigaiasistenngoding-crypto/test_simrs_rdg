/**
 * PortalBackend & SimrsUrlShortener
 * Menangani deteksi backend otomatis (`local_php` -> `apps_script` -> `local_storage`),
 * adapter OOP untuk `SimrsPrintHighlighter` (lintas perangkat + catatan), Log Share terstruktur,
 * dan penyingkat URL gratis 3-lapis (TinyURL via proxy, da.gd, clck.ru) + Share WhatsApp.
 */
(function (global) {
    'use strict';

    const LS_APPS_URL_KEY = 'test_simrs_rdg_apps_script_url';
    const LS_HL_KEY       = 'test_simrs_rdg_hl_cache_v1';
    const LS_SHARES_KEY   = 'test_simrs_rdg_shares_v1';
    const LS_ANN_KEY      = 'test_simrs_rdg_ann_v1';
    const LS_PART_KEY     = 'test_simrs_rdg_participant_v1';
    const LS_CLIENT_KEY   = 'test_simrs_rdg_client_uid_v1';

    function getOrCreateClientUid() {
        try {
            let uid = localStorage.getItem(LS_CLIENT_KEY);
            if (!uid) {
                uid = 'CL_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
                localStorage.setItem(LS_CLIENT_KEY, uid);
            }
            return uid;
        } catch (e) {
            return 'CL_MEM_' + Math.random().toString(36).slice(2, 10);
        }
    }

    function normalizeIdentityPart(s) {
        return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    }

    function computeParticipantUid(name, unit) {
        const n = normalizeIdentityPart(name);
        const u = normalizeIdentityPart(unit);
        if (!n && !u) return getOrCreateClientUid();
        const combined = n + '|' + u;
        let h1 = 0x811c9dc5;
        let h2 = 0x9e3779b9;
        for (let i = 0; i < combined.length; i++) {
            const c = combined.charCodeAt(i);
            h1 ^= c;
            h1 = Math.imul(h1, 0x01000193) >>> 0;
            h2 ^= (c + ((i + 1) * 31));
            h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
        }
        return 'PID_' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
    }

    function isSameParticipant(ann, participant) {
        if (!ann || !participant) return false;
        const aUid = String(ann.client_uid || '').trim();
        const pUid = String(participant.client_uid || '').trim();
        if (aUid && pUid && aUid === pUid) return true;
        const an = normalizeIdentityPart(ann.participant_name);
        const au = normalizeIdentityPart(ann.participant_unit);
        const pn = normalizeIdentityPart(participant.name || participant.participant_name);
        const pu = normalizeIdentityPart(participant.unit || participant.participant_unit);
        return Boolean(pn && pu && an === pn && au === pu);
    }

    function getSavedParticipant() {
        try {
            const raw = localStorage.getItem(LS_PART_KEY);
            if (raw) {
                const p = JSON.parse(raw);
                if (p && typeof p === 'object') {
                    const nm = String(p.name || '');
                    const un = String(p.unit || '');
                    return { name: nm, unit: un, client_uid: computeParticipantUid(nm, un) };
                }
            }
        } catch (e) {}
        return { name: '', unit: '', client_uid: getOrCreateClientUid() };
    }

    function saveParticipant(name, unit) {
        const nm = String(name || '').trim();
        const un = String(unit || '').trim();
        const clean = { name: nm, unit: un, client_uid: computeParticipantUid(nm, un) };
        try { localStorage.setItem(LS_PART_KEY, JSON.stringify(clean)); } catch (e) {}
        return clean;
    }

    class PortalBackend {
        constructor(meta) {
            this.meta = meta || {};
            this.mode = 'local_storage';
            this.appsScriptUrl = '';
            this.syncToken = '';
        }

        isLocalHost() {
            const h = (global.location && global.location.hostname || '').toLowerCase();
            return h === 'localhost' || h === '127.0.0.1';
        }

        setSyncCredentials(appsScriptUrl, syncToken) {
            if (typeof appsScriptUrl === 'string' && appsScriptUrl.trim() !== '') {
                this.appsScriptUrl = appsScriptUrl.trim();
            }
            if (typeof syncToken === 'string' && syncToken.trim() !== '') {
                this.syncToken = syncToken.trim();
            }
            if (!this.isLocalHost() && this.appsScriptUrl) {
                this.mode = 'apps_script';
            }
        }

        saveCustomAppsScriptUrl(url) {
            const clean = String(url || '').trim();
            try {
                if (clean) {
                    localStorage.setItem(LS_APPS_URL_KEY, clean);
                } else {
                    localStorage.removeItem(LS_APPS_URL_KEY);
                }
            } catch (e) {}
            this.appsScriptUrl = clean;
            if (!this.isLocalHost()) {
                this.mode = clean ? 'apps_script' : 'local_storage';
            }
        }

        getEffectiveAppsScriptUrl() {
            let stored = '';
            try { stored = localStorage.getItem(LS_APPS_URL_KEY) || ''; } catch (e) {}
            return (stored || this.appsScriptUrl || (this.meta && this.meta.apps_script_url) || '').trim();
        }

        detect() {
            const appsUrl = this.getEffectiveAppsScriptUrl();
            if (this.isLocalHost()) {
                return fetch('./local_api.php?action=ping&_t=' + Date.now(), { cache: 'no-store' })
                    .then((r) => r.ok ? r.json() : null)
                    .then((res) => {
                        if (res && res.ok) {
                            this.mode = 'local_php';
                            return this.mode;
                        }
                        this.mode = appsUrl ? 'apps_script' : 'local_storage';
                        return this.mode;
                    })
                    .catch(() => {
                        this.mode = appsUrl ? 'apps_script' : 'local_storage';
                        return this.mode;
                    });
            }
            if (appsUrl) {
                this.appsScriptUrl = appsUrl;
                this.mode = 'apps_script';
                return Promise.resolve(this.mode);
            }
            this.mode = 'local_storage';
            return Promise.resolve(this.mode);
        }

        getModeLabel() {
            if (this.mode === 'local_php') return 'Database Lokal (db_sandbox — Sinkron 2 Arah dengan DevHub)';
            if (this.mode === 'apps_script') return 'Cloud Google Sheet Apps Script (Sinkron Lintas Perangkat Aktif)';
            return 'Penyimpanan Browser Lokal (Perangkat Ini — Pasang Apps Script untuk Lintas Perangkat)';
        }

        // ---- Highlight & Catatan Sync ----
        listHighlights(fallbackList) {
            if (this.mode === 'local_php') {
                return fetch('./local_api.php?action=hl_list&_t=' + Date.now(), { cache: 'no-store' })
                    .then((r) => r.json())
                    .then((res) => (res && res.ok && Array.isArray(res.highlights)) ? res.highlights : (fallbackList || []))
                    .catch(() => fallbackList || []);
            }
            if (this.mode === 'apps_script') {
                const url = this.getEffectiveAppsScriptUrl();
                return fetch(url + (url.includes('?') ? '&' : '?') + 'action=hl_list&_t=' + Date.now(), { cache: 'no-store' })
                    .then((r) => r.json())
                    .then((res) => {
                        if (res && res.ok && Array.isArray(res.highlights) && res.highlights.length > 0) {
                            return res.highlights;
                        }
                        return fallbackList || [];
                    })
                    .catch(() => fallbackList || []);
            }
            try {
                const raw = localStorage.getItem(LS_HL_KEY);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed)) return Promise.resolve(parsed);
                }
            } catch (e) {}
            return Promise.resolve(fallbackList || []);
        }

        _lsGetHighlights(seed) {
            try {
                const raw = localStorage.getItem(LS_HL_KEY);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed)) return parsed;
                }
            } catch (e) {}
            return Array.isArray(seed) ? seed.slice() : [];
        }

        _lsSaveHighlights(arr) {
            try { localStorage.setItem(LS_HL_KEY, JSON.stringify(arr)); } catch (e) {}
        }

        createHighlighterAdapter(seedHighlightsRef) {
            const self = this;
            return {
                save(payload) {
                    if (self.mode === 'local_php') {
                        return fetch('./local_api.php?action=hl_save', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(Object.assign({ action: 'hl_save' }, payload))
                        }).then((r) => r.json());
                    }
                    if (self.mode === 'apps_script') {
                        return fetch(self.getEffectiveAppsScriptUrl(), {
                            method: 'POST',
                            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                            body: JSON.stringify(Object.assign({ action: 'hl_save', token: self.syncToken }, payload))
                        }).then((r) => r.json());
                    }
                    const list = self._lsGetHighlights(seedHighlightsRef());
                    const newId = 'LS_' + Date.now() + '_' + Math.floor(Math.random() * 900 + 100);
                    list.push(Object.assign({ id_highlight: newId }, payload, { note_text: payload.note_text || null }));
                    self._lsSaveHighlights(list);
                    return Promise.resolve({ status: 'success', id_highlight: newId, note_text: payload.note_text || null });
                },
                update(payload) {
                    if (self.mode === 'local_php') {
                        return fetch('./local_api.php?action=hl_save', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(Object.assign({ action: 'hl_save' }, payload))
                        }).then((r) => r.json());
                    }
                    if (self.mode === 'apps_script') {
                        return fetch(self.getEffectiveAppsScriptUrl(), {
                            method: 'POST',
                            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                            body: JSON.stringify(Object.assign({ action: 'hl_save', token: self.syncToken }, payload))
                        }).then((r) => r.json());
                    }
                    const list = self._lsGetHighlights(seedHighlightsRef());
                    const found = list.find((h) => String(h.id_highlight) === String(payload.id_highlight));
                    if (found) {
                        if (payload.color !== undefined) found.color = payload.color;
                        if (payload.note_text !== undefined) found.note_text = payload.note_text || null;
                    }
                    self._lsSaveHighlights(list);
                    return Promise.resolve({ status: 'success', id_highlight: payload.id_highlight, note_text: payload.note_text || null });
                },
                remove(idHighlight, moduleKey) {
                    if (self.mode === 'local_php') {
                        return fetch('./local_api.php?action=hl_delete', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ action: 'hl_delete', id_highlight: idHighlight, module_key: moduleKey })
                        }).then((r) => r.json());
                    }
                    if (self.mode === 'apps_script') {
                        return fetch(self.getEffectiveAppsScriptUrl(), {
                            method: 'POST',
                            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                            body: JSON.stringify({ action: 'hl_delete', token: self.syncToken, id_highlight: idHighlight, module_key: moduleKey })
                        }).then((r) => r.json());
                    }
                    const list = self._lsGetHighlights(seedHighlightsRef())
                        .filter((h) => String(h.id_highlight) !== String(idHighlight));
                    self._lsSaveHighlights(list);
                    return Promise.resolve({ status: 'success' });
                },
                clear(moduleKey, scopes) {
                    if (self.mode === 'local_php') {
                        return fetch('./local_api.php?action=hl_clear', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ action: 'hl_clear', module_key: moduleKey, scopes: scopes })
                        }).then((r) => r.json());
                    }
                    if (self.mode === 'apps_script') {
                        return fetch(self.getEffectiveAppsScriptUrl(), {
                            method: 'POST',
                            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                            body: JSON.stringify({ action: 'hl_clear', token: self.syncToken, module_key: moduleKey, scopes: scopes })
                        }).then((r) => r.json());
                    }
                    const scSet = new Set((scopes || []).map(String));
                    const list = self._lsGetHighlights(seedHighlightsRef())
                        .filter((h) => !(String(h.module_key) === String(moduleKey) && scSet.has(String(h.scope_code))));
                    self._lsSaveHighlights(list);
                    return Promise.resolve({ status: 'success' });
                }
            };
        }

        // ---- Share Registry & Encrypted Package Storage ----
        _todayWibYmd() {
            try {
                const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
                if (/^\d{4}-\d{2}-\d{2}$/.test(parts)) return parts;
            } catch (e) {}
            const d = new Date();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return d.getFullYear() + '-' + m + '-' + day;
        }

        getNextSharePin(menuCode) {
            const mc = parseInt(menuCode, 10) || 1;
            const dateStr = this._todayWibYmd();
            if (this.mode === 'local_php') {
                return fetch('./local_api.php?action=share_next_pin&menu_code=' + mc + '&share_date=' + encodeURIComponent(dateStr) + '&_t=' + Date.now(), { cache: 'no-store' })
                    .then((r) => r.json());
            }
            if (this.mode === 'apps_script') {
                const u = this.getEffectiveAppsScriptUrl();
                return fetch(u + (u.includes('?') ? '&' : '?') + 'action=share_next_pin&menu_code=' + mc + '&share_date=' + encodeURIComponent(dateStr), { cache: 'no-store' })
                    .then((r) => r.json());
            }
            let shares = [];
            try { shares = JSON.parse(localStorage.getItem(LS_SHARES_KEY) || '[]'); } catch (e) {}
            let maxSeq = 0;
            let maxMenuSeq = 0;
            let menuCount = 0;
            shares.forEach((s) => {
                if (Number(s.menu_code) === mc) {
                    menuCount++;
                    const mSeq = Number(s.menu_seq_no || 0);
                    if (mSeq > maxMenuSeq) maxMenuSeq = mSeq;
                    if (s.share_date === dateStr && Number(s.seq_no) > maxSeq) {
                        maxSeq = Number(s.seq_no);
                    }
                }
            });
            const nextSeq = maxSeq + 1;
            const nextMenuSeq = Math.max(maxMenuSeq, menuCount) + 1;
            if (nextSeq > 10) return Promise.resolve({ ok: false, error: 'Kuota 10 share/menu/hari penuh.' });
            const mmdd = dateStr.slice(5, 7) + dateStr.slice(8, 10);
            const last = nextSeq === 10 ? '0' : String(nextSeq);
            const pin = String(mc) + mmdd + last;
            const prefix = menuSlugPrefix(mc);
            const seqStr = String(nextMenuSeq).padStart(3, '0');
            let rndHex = '';
            try {
                const buf = new Uint8Array(5);
                global.crypto.getRandomValues(buf);
                rndHex = Array.from(buf).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
            } catch (e) {
                rndHex = (Date.now().toString(16) + Math.floor(Math.random() * 0xfffff).toString(16)).slice(-10).toUpperCase();
            }
            const opaqueSid = 'SH-' + (rndHex.indexOf(pin) === -1 ? rndHex : rndHex.split('').reverse().join(''));
            return Promise.resolve({
                ok: true,
                pin: pin,
                share_id: opaqueSid,
                menu_code: mc,
                share_date: dateStr,
                seq_no: nextSeq,
                menu_seq_no: nextMenuSeq,
                menu_seq_str: seqStr,
                menu_prefix: prefix,
                default_alias: 'rsj-' + prefix + seqStr
            });
        }

        createShare(payload) {
            if (this.mode === 'local_php') {
                return fetch('./local_api.php?action=share_create', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(Object.assign({ action: 'share_create' }, payload))
                }).then((r) => r.json());
            }
            if (this.mode === 'apps_script') {
                return fetch(this.getEffectiveAppsScriptUrl(), {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify(Object.assign({ action: 'share_create', token: this.syncToken }, payload))
                }).then((r) => r.json());
            }
            let shares = [];
            try { shares = JSON.parse(localStorage.getItem(LS_SHARES_KEY) || '[]'); } catch (e) {}
            const nowStr = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Jakarta' });
            const rec = Object.assign({}, payload, { status: 'aktif', created_at: nowStr });
            shares.unshift(rec);
            try { localStorage.setItem(LS_SHARES_KEY, JSON.stringify(shares)); } catch (e) {}
            return Promise.resolve({ ok: true, share_id: rec.share_id, share_pin: rec.share_pin, created_at: nowStr });
        }

        listShares() {
            if (this.mode === 'local_php') {
                return fetch('./local_api.php?action=share_list&_t=' + Date.now(), { cache: 'no-store' }).then((r) => r.json());
            }
            if (this.mode === 'apps_script') {
                const u = this.getEffectiveAppsScriptUrl();
                return fetch(u + (u.includes('?') ? '&' : '?') + 'action=share_list&token=' + encodeURIComponent(this.syncToken) + '&_t=' + Date.now(), { cache: 'no-store' })
                    .then((r) => r.json());
            }
            let shares = [];
            try { shares = JSON.parse(localStorage.getItem(LS_SHARES_KEY) || '[]'); } catch (e) {}
            return Promise.resolve({ ok: true, shares: shares });
        }

        _fetchStaticShareVault(shareId) {
            const sid = String(shareId || '').trim().toUpperCase();
            if (!/^SH-[A-Z0-9_-]{4,24}$/.test(sid)) {
                return Promise.resolve({ ok: false, error: 'Kode paket share tidak valid.' });
            }
            return fetch('./data/shares/' + encodeURIComponent(sid) + '.enc?_t=' + Date.now(), { cache: 'no-store' })
                .then((r) => {
                    if (!r.ok) return null;
                    return r.json().catch(() => null);
                })
                .then((data) => {
                    if (!data || !data.encrypted_envelope) return null;
                    if (data.status && data.status !== 'aktif') {
                        return { ok: false, revoked: true, error: 'Tautan share ini telah dicabut oleh pemilik portal.' };
                    }
                    return { ok: true, share: data, source: 'static_vault' };
                })
                .catch(() => null);
        }

        getShareByIdOrPin(shareId, pin) {
            if (this.mode === 'local_php') {
                const q = shareId ? ('share_id=' + encodeURIComponent(shareId)) : ('pin=' + encodeURIComponent(pin || ''));
                return fetch('./local_api.php?action=share_get&' + q + '&_t=' + Date.now(), { cache: 'no-store' }).then((r) => r.json());
            }
            if (this.mode === 'apps_script') {
                const u = this.getEffectiveAppsScriptUrl();
                const q = shareId ? ('share_id=' + encodeURIComponent(shareId)) : ('pin=' + encodeURIComponent(pin || ''));
                return fetch(u + (u.includes('?') ? '&' : '?') + 'action=share_get&' + q + '&_t=' + Date.now(), { cache: 'no-store' })
                    .then((r) => r.json())
                    .then((res) => {
                        if (res && res.ok) return res;
                        if (shareId) {
                            return this._fetchStaticShareVault(shareId).then((st) => st || res);
                        }
                        return res;
                    })
                    .catch(() => shareId ? this._fetchStaticShareVault(shareId).then((st) => st || { ok: false, error: 'Paket share tidak ditemukan.' }) : { ok: false, error: 'Gagal menghubungi Apps Script.' });
            }
            let shares = [];
            try { shares = JSON.parse(localStorage.getItem(LS_SHARES_KEY) || '[]'); } catch (e) {}
            const found = shares.find((s) =>
                (shareId && String(s.share_id).toUpperCase() === String(shareId).toUpperCase()) ||
                (pin && String(s.share_pin) === String(pin))
            );
            if (found) {
                if (found.status !== 'aktif') return Promise.resolve({ ok: false, revoked: true, error: 'Tautan share ini telah dicabut.' });
                return Promise.resolve({ ok: true, share: found });
            }
            if (shareId) {
                return this._fetchStaticShareVault(shareId).then((stRes) => stRes || {
                    ok: false,
                    error: 'Paket share tidak ditemukan di server statis atau belum dipush ke GitHub Pages.'
                });
            }
            return Promise.resolve({ ok: false, error: 'Paket share tidak ditemukan. Gunakan tautan #share=... lengkap atau pasang Google Apps Script.' });
        }

        setShareStatus(shareId, revoke) {
            const action = revoke ? 'share_revoke' : 'share_reactivate';
            if (this.mode === 'local_php') {
                return fetch('./local_api.php?action=' + action, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: action, share_id: shareId })
                }).then((r) => r.json());
            }
            if (this.mode === 'apps_script') {
                return fetch(this.getEffectiveAppsScriptUrl(), {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify({ action: action, token: this.syncToken, share_id: shareId })
                }).then((r) => r.json());
            }
            let shares = [];
            try { shares = JSON.parse(localStorage.getItem(LS_SHARES_KEY) || '[]'); } catch (e) {}
            const found = shares.find((s) => s.share_id === shareId);
            if (found) found.status = revoke ? 'dicabut' : 'aktif';
            try { localStorage.setItem(LS_SHARES_KEY, JSON.stringify(shares)); } catch (e) {}
            return Promise.resolve({ ok: true, status: revoke ? 'dicabut' : 'aktif' });
        }

        updateShareShortUrl(shareId, shortUrl, customSlug) {
            const slug = sanitizeCustomAlias(customSlug || '');
            if (this.mode === 'local_php') {
                return fetch('./local_api.php?action=share_update_short_url', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'share_update_short_url', share_id: shareId, short_url: shortUrl, custom_slug: slug })
                }).then((r) => r.json()).catch(() => ({ ok: false }));
            }
            if (this.mode === 'apps_script') {
                return fetch(this.getEffectiveAppsScriptUrl(), {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify({ action: 'share_update_short_url', token: this.syncToken, share_id: shareId, short_url: shortUrl, custom_slug: slug })
                }).then((r) => r.json()).catch(() => ({ ok: false }));
            }
            let shares = [];
            try { shares = JSON.parse(localStorage.getItem(LS_SHARES_KEY) || '[]'); } catch (e) {}
            shares.forEach((s) => {
                if (String(s.share_id) === String(shareId)) {
                    s.short_url = shortUrl;
                    if (slug) s.custom_slug = slug;
                }
            });
            try { localStorage.setItem(LS_SHARES_KEY, JSON.stringify(shares)); } catch (e) {}
            return Promise.resolve({ ok: true });
        }

        // ---- Participant Meeting Annotations (Highlights + Notes + Comments) ----
        listShareAnnotations(shareId, isOwner) {
            const sid = String(shareId || '').toUpperCase();
            if (!sid) return Promise.resolve([]);
            const isSelfPkg = sid.indexOf('PKG-') === 0;
            if (!isSelfPkg && this.mode === 'local_php') {
                return fetch('./local_api.php?action=ann_list&share_id=' + encodeURIComponent(sid) + (isOwner ? '&owner=1' : '') + '&_t=' + Date.now(), { cache: 'no-store' })
                    .then((r) => r.json())
                    .then((res) => (res && res.ok && Array.isArray(res.annotations)) ? res.annotations : [])
                    .catch(() => []);
            }
            if (!isSelfPkg && this.mode === 'apps_script') {
                const u = this.getEffectiveAppsScriptUrl();
                return fetch(u + (u.includes('?') ? '&' : '?') + 'action=ann_list&share_id=' + encodeURIComponent(sid) + (isOwner ? '&owner=1' : '') + '&_t=' + Date.now(), { cache: 'no-store' })
                    .then((r) => r.json())
                    .then((res) => (res && res.ok && Array.isArray(res.annotations)) ? res.annotations : [])
                    .catch(() => []);
            }
            try {
                const all = JSON.parse(localStorage.getItem(LS_ANN_KEY) || '[]');
                return Promise.resolve(all.filter((a) => String(a.share_id).toUpperCase() === sid));
            } catch (e) {
                return Promise.resolve([]);
            }
        }

        saveShareAnnotation(payload) {
            const isSelfPkg = String((payload && payload.share_id) || '').toUpperCase().indexOf('PKG-') === 0;
            if (!isSelfPkg && this.mode === 'local_php') {
                return fetch('./local_api.php?action=ann_save', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(Object.assign({ action: 'ann_save' }, payload))
                }).then((r) => r.json());
            }
            if (!isSelfPkg && this.mode === 'apps_script') {
                return fetch(this.getEffectiveAppsScriptUrl(), {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify(Object.assign({ action: 'ann_save' }, payload))
                }).then((r) => r.json());
            }
            let all = [];
            try { all = JSON.parse(localStorage.getItem(LS_ANN_KEY) || '[]'); } catch (e) {}
            const nowStr = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Jakarta' });
            const annUid = payload.id_highlight || payload.ann_uid;
            if (annUid) {
                const found = all.find((a) => String(a.ann_uid) === String(annUid));
                if (found) {
                    if (payload.color !== undefined) found.color = payload.color;
                    if (payload.note_text !== undefined) found.note_text = payload.note_text || null;
                    found.updated_at = nowStr;
                    try { localStorage.setItem(LS_ANN_KEY, JSON.stringify(all)); } catch (e) {}
                    return Promise.resolve({ status: 'success', id_highlight: annUid, note_text: found.note_text });
                }
            }
            const newUid = 'ANN_LS_' + Date.now() + '_' + Math.floor(Math.random() * 900 + 100);
            const authorLabel = (payload.participant_name || '') + ' (' + (payload.participant_unit || '') + ')';
            all.push(Object.assign({}, payload, {
                ann_uid: newUid,
                id_highlight: newUid,
                author_label: authorLabel,
                created_at: nowStr,
                updated_at: nowStr
            }));
            try { localStorage.setItem(LS_ANN_KEY, JSON.stringify(all)); } catch (e) {}
            return Promise.resolve({ status: 'success', id_highlight: newUid, note_text: payload.note_text || null, author_label: authorLabel, created_at: nowStr });
        }

        deleteShareAnnotation(shareId, annUid, clientUid, isOwner, participant) {
            const part = participant || (!isOwner ? getSavedParticipant() : { name: '', unit: '' });
            const pName = String(part.name || '').trim();
            const pUnit = String(part.unit || '').trim();
            const isSelfPkg = String(shareId || '').toUpperCase().indexOf('PKG-') === 0;
            if (!isSelfPkg && this.mode === 'local_php') {
                return fetch('./local_api.php?action=ann_delete', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        action: 'ann_delete',
                        share_id: shareId,
                        id_highlight: annUid,
                        client_uid: clientUid,
                        participant_name: pName,
                        participant_unit: pUnit,
                        owner: isOwner ? '1' : '0'
                    })
                }).then((r) => r.json());
            }
            if (!isSelfPkg && this.mode === 'apps_script') {
                return fetch(this.getEffectiveAppsScriptUrl(), {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify({
                        action: 'ann_delete',
                        share_id: shareId,
                        id_highlight: annUid,
                        client_uid: clientUid,
                        participant_name: pName,
                        participant_unit: pUnit,
                        owner: isOwner ? '1' : '0',
                        token: isOwner ? this.syncToken : ''
                    })
                }).then((r) => r.json());
            }
            let all = [];
            try { all = JSON.parse(localStorage.getItem(LS_ANN_KEY) || '[]'); } catch (e) {}
            all = all.filter((a) => String(a.ann_uid) !== String(annUid));
            try { localStorage.setItem(LS_ANN_KEY, JSON.stringify(all)); } catch (e) {}
            return Promise.resolve({ status: 'success' });
        }

        clearShareAnnotations(shareId, scopes, clientUid, participant) {
            const part = participant || getSavedParticipant();
            const pName = String(part.name || '').trim();
            const pUnit = String(part.unit || '').trim();
            const isSelfPkg = String(shareId || '').toUpperCase().indexOf('PKG-') === 0;
            if (!isSelfPkg && this.mode === 'local_php') {
                return fetch('./local_api.php?action=ann_clear', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        action: 'ann_clear',
                        share_id: shareId,
                        scopes: scopes,
                        client_uid: clientUid,
                        participant_name: pName,
                        participant_unit: pUnit
                    })
                }).then((r) => r.json());
            }
            if (!isSelfPkg && this.mode === 'apps_script') {
                return fetch(this.getEffectiveAppsScriptUrl(), {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify({
                        action: 'ann_clear',
                        share_id: shareId,
                        scopes: scopes,
                        client_uid: clientUid,
                        participant_name: pName,
                        participant_unit: pUnit
                    })
                }).then((r) => r.json());
            }
            const scSet = new Set((scopes || []).map(String));
            let all = [];
            try { all = JSON.parse(localStorage.getItem(LS_ANN_KEY) || '[]'); } catch (e) {}
            all = all.filter((a) => !(String(a.share_id) === String(shareId) && isSameParticipant(a, { name: pName, unit: pUnit, client_uid: clientUid }) && a.ann_type !== 'comment' && scSet.has(String(a.scope_code))));
            try { localStorage.setItem(LS_ANN_KEY, JSON.stringify(all)); } catch (e) {}
            return Promise.resolve({ status: 'success' });
        }

        createShareHighlighterAdapter(shareId, participant) {
            const self = this;
            const part = participant || getSavedParticipant();
            return {
                save(payload) {
                    return self.saveShareAnnotation(Object.assign({}, payload, {
                        share_id: shareId,
                        ann_type: 'highlight',
                        participant_name: part.name,
                        participant_unit: part.unit,
                        client_uid: part.client_uid
                    }));
                },
                update(payload) {
                    return self.saveShareAnnotation(Object.assign({}, payload, {
                        share_id: shareId,
                        participant_name: part.name,
                        participant_unit: part.unit,
                        client_uid: part.client_uid
                    }));
                },
                remove(idHighlight) {
                    return self.deleteShareAnnotation(shareId, idHighlight, part.client_uid, false, part);
                },
                clear(moduleKey, scopes) {
                    return self.clearShareAnnotations(shareId, scopes, part.client_uid, part);
                }
            };
        }

        // ---- Free 3-Layer URL Shortener + Custom Alias + WA Share ----
        shortenUrl(longUrl, customAlias) {
            const u = String(longUrl || '').trim();
            if (!/^https?:\/\//i.test(u)) {
                return Promise.resolve({ ok: false, error: 'URL harus diawali http:// atau https://' });
            }
            const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(u);
            if (isLocal) {
                return Promise.resolve({
                    ok: false,
                    is_local: true,
                    error: 'URL localhost bersifat lokal di komputer ini dan tidak bisa dipendekkan layanan internet. Aktifkan opsi URL Target GitHub Pages untuk menguji/menghasilkan link pendek publik.'
                });
            }

            const rawAlias = String(customAlias || '').trim();
            const cleanAlias = rawAlias ? sanitizeCustomAlias(rawAlias) : '';
            if (rawAlias && !cleanAlias) {
                return Promise.resolve({
                    ok: false,
                    error: 'Alias kustom tidak valid. Gunakan huruf, angka, dan tanda hubung (-), minimal 5 karakter.'
                });
            }
            if (cleanAlias && cleanAlias.length < 5) {
                return Promise.resolve({
                    ok: false,
                    error: 'Alias kustom minimal 5 karakter (contoh: rsj-audit001).'
                });
            }

            const tryDirectDagD = (aliasOpt) => {
                if (aliasOpt && aliasOpt.length > 10) {
                    return Promise.resolve(null);
                }
                const dagdUrl = 'https://da.gd/s?url=' + encodeURIComponent(u) + (aliasOpt ? ('&shorturl=' + encodeURIComponent(aliasOpt)) : '');
                return fetch(dagdUrl)
                    .then((r) => r.text().then((txt) => ({ status: r.status, ok: r.ok, txt: String(txt || '').trim() })))
                    .then((res) => {
                        if (res.ok && /^https?:\/\/\S+$/i.test(res.txt)) {
                            return { ok: true, short_url: res.txt, provider: 'da.gd', alias_used: aliasOpt || '' };
                        }
                        if (aliasOpt) {
                            return { ok: false, alias_taken: true, error: 'Alias "' + aliasOpt + '" sudah terpakai atau ditolak da.gd. Silakan pilih Saran Cepat atau ubah alias.' };
                        }
                        return null;
                    }).catch(() => null);
            };

            const tryDirectClck = () => fetch('https://clck.ru/--?url=' + encodeURIComponent(u))
                .then((r) => r.ok ? r.text() : '')
                .then((txt) => {
                    const clean = String(txt || '').trim();
                    if (/^https?:\/\/\S+$/i.test(clean)) return { ok: true, short_url: clean, provider: 'clck.ru' };
                    return null;
                }).catch(() => null);

            const viaBackend = () => {
                const aliasParam = cleanAlias ? ('&alias=' + encodeURIComponent(cleanAlias)) : '';
                if (this.mode === 'local_php') {
                    return fetch('./local_api.php?action=shorten&url=' + encodeURIComponent(u) + aliasParam).then((r) => r.json()).catch(() => null);
                }
                if (this.mode === 'apps_script') {
                    const ep = this.getEffectiveAppsScriptUrl();
                    return fetch(ep + (ep.includes('?') ? '&' : '?') + 'action=shorten&url=' + encodeURIComponent(u) + aliasParam).then((r) => r.json()).catch(() => null);
                }
                return Promise.resolve(null);
            };

            return viaBackend().then((res) => {
                if (res && res.ok && res.short_url) return res;
                if (cleanAlias && res && res.alias_taken) return res;
                if (cleanAlias) {
                    return tryDirectDagD(cleanAlias).then((d1) => {
                        if (d1) return d1;
                        return {
                            ok: false,
                            alias_taken: Boolean(res && res.alias_taken),
                            error: (res && res.error) || 'Alias "' + cleanAlias + '" belum tersedia (TinyURL membutuhkan mode Server Lokal atau Cloud Sync Apps Script untuk alias >10 karakter). Coba gunakan tombol "Perpendek Acak" atau aktifkan Cloud Sync.'
                        };
                    });
                }
                return tryDirectDagD('').then((d1) => {
                    if (d1 && d1.ok) return d1;
                    return tryDirectClck().then((d2) => {
                        if (d2) return d2;
                        return { ok: false, error: 'Layanan penyingkat URL sedang sibuk; gunakan tautan lengkap.' };
                    });
                });
            });
        }

        // ---- SATUSEHAT 1-URL PIN & Policy Management ----
        pushSharesToGitHub() {
            if (this.mode !== 'local_php') {
                return Promise.resolve({ ok: false, error: 'Push statis hanya tersedia dari portal lokal Apache.' });
            }
            return fetch('./local_api.php?action=share_push_static', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'share_push_static', token: this.syncToken || '' })
            }).then((r) => r.json());
        }

        getSatusehatPolicy() {
            if (this.mode === 'local_php') {
                return fetch('./local_api.php?action=satusehat_policy&_t=' + Date.now(), { cache: 'no-store' })
                    .then((r) => r.json())
                    .catch(() => ({ ok: false, access_mode: 'open', require_pin: false }));
            }
            const ep = this.getEffectiveAppsScriptUrl();
            if (this.mode === 'apps_script' && ep) {
                return fetch(ep + (ep.includes('?') ? '&' : '?') + 'action=satusehat_policy&_t=' + Date.now(), { cache: 'no-store' })
                    .then((r) => r.json())
                    .catch(() => ({ ok: false, access_mode: 'open', require_pin: false }));
            }
            return fetch('../simrs-satusehat/data/portal_policy.json?_t=' + Date.now(), { cache: 'no-store' })
                .then((r) => (r.ok ? r.json() : null))
                .then((p) => p ? {
                    ok: true,
                    access_mode: p.access_mode === 'pin' ? 'pin' : 'open',
                    require_pin: Boolean(p.require_pin || p.access_mode === 'pin'),
                    has_plain_json: !(p.require_pin || p.access_mode === 'pin'),
                    has_enc_vault: true,
                    updated_at: p.updated_at || '',
                    source: 'static_policy'
                } : { ok: false, access_mode: 'open', require_pin: false })
                .catch(() => ({ ok: false, access_mode: 'open', require_pin: false }));
        }

        setSatusehatPolicy(opts) {
            const payload = {
                action: 'satusehat_set_policy',
                token: this.syncToken || '',
                access_mode: opts && opts.access_mode === 'pin' ? 'pin' : 'open',
                satusehat_pin: (opts && opts.satusehat_pin) ? String(opts.satusehat_pin).trim() : '',
                do_push: Boolean(opts && opts.do_push)
            };
            if (this.mode === 'local_php') {
                return fetch('./local_api.php?action=satusehat_set_policy', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                }).then((r) => r.json());
            }
            const ep = this.getEffectiveAppsScriptUrl();
            if (this.mode === 'apps_script' && ep) {
                return fetch(ep, {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify({
                        action: 'satusehat_set_policy',
                        token: this.syncToken || '',
                        access_mode: payload.access_mode,
                        updated_by: (opts && opts.updated_by) || 'Owner Portal'
                    })
                }).then((r) => r.json());
            }
            return Promise.resolve({
                ok: false,
                error: 'Perubahan mode PIN & enkripsi 1-URL hanya bisa dieksekusi dari Lokal PHP (http://localhost/test_simrs_rdg/) atau Google Apps Script yang terhubung.'
            });
        }
    }

    const MENU_SLUG_MAP = {
        1: 'konfirmasi',
        2: 'temuan',
        3: 'keputusan',
        4: 'audit',
        5: 'sak',
        6: 'uat',
        7: 'paket'
    };

    function menuSlugPrefix(menuCode) {
        const mc = parseInt(menuCode, 10) || 1;
        return MENU_SLUG_MAP[mc] || 'paket';
    }

    function sanitizeCustomAlias(raw) {
        let s = String(raw || '').trim().toLowerCase();
        if (!s) return '';
        s = s.replace(/_/g, '-');
        s = s.replace(/[^a-z0-9-]+/g, '-');
        s = s.replace(/-+/g, '-').replace(/^-+|-+$/g, '');
        if (s.length > 30) {
            s = s.slice(0, 30).replace(/-+$/g, '');
        }
        return s;
    }

    function buildWhatsAppShareUrl(opts) {
        const lines = [
            '*PORTAL SIMRS RSJD PROVINSI LAMPUNG*',
            'Topik/Menu: *' + (opts.menuLabel || '-') + '*',
        ];
        if (opts.recipient) {
            lines.push('Kepada/Catatan: ' + opts.recipient);
        }
        if (Array.isArray(opts.itemLabels) && opts.itemLabels.length > 0) {
            const preview = opts.itemLabels.slice(0, 5).map((x) => '• ' + x).join('\n');
            lines.push('Materi Terpilih (' + opts.itemLabels.length + ' item):\n' + preview + (opts.itemLabels.length > 5 ? '\n• ...' : ''));
        }
        lines.push('');
        lines.push('Tautan Buka: ' + (opts.shortUrl || opts.longUrl || ''));
        if (opts.pin) {
            lines.push((opts.pinLabel || 'PIN Akses (6 Digit)') + ': *' + opts.pin + '*');
        }
        const msg = lines.join('\n');
        return {
            message: msg,
            waUrl: 'https://wa.me/?text=' + encodeURIComponent(msg)
        };
    }

    global.PortalBackend = PortalBackend;
    global.buildWhatsAppShareUrl = buildWhatsAppShareUrl;
    global.PortalSlugHelper = {
        menuSlugPrefix: menuSlugPrefix,
        sanitizeCustomAlias: sanitizeCustomAlias
    };
    global.PortalIdentity = {
        getOrCreateClientUid: getOrCreateClientUid,
        getSavedParticipant: getSavedParticipant,
        saveParticipant: saveParticipant,
        normalizeIdentityPart: normalizeIdentityPart,
        computeParticipantUid: computeParticipantUid,
        isSameParticipant: isSameParticipant
    };
})(window);
