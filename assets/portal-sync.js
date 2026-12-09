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

    function getSavedParticipant() {
        try {
            const raw = localStorage.getItem(LS_PART_KEY);
            if (raw) {
                const p = JSON.parse(raw);
                if (p && typeof p === 'object') {
                    return { name: String(p.name || ''), unit: String(p.unit || ''), client_uid: getOrCreateClientUid() };
                }
            }
        } catch (e) {}
        return { name: '', unit: '', client_uid: getOrCreateClientUid() };
    }

    function saveParticipant(name, unit) {
        const clean = { name: String(name || '').trim(), unit: String(unit || '').trim(), client_uid: getOrCreateClientUid() };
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
            shares.forEach((s) => {
                if (s.share_date === dateStr && Number(s.menu_code) === mc && Number(s.seq_no) > maxSeq) {
                    maxSeq = Number(s.seq_no);
                }
            });
            const nextSeq = maxSeq + 1;
            if (nextSeq > 10) return Promise.resolve({ ok: false, error: 'Kuota 10 share/menu/hari penuh.' });
            const mmdd = dateStr.slice(5, 7) + dateStr.slice(8, 10);
            const last = nextSeq === 10 ? '0' : String(nextSeq);
            const pin = String(mc) + mmdd + last;
            return Promise.resolve({ ok: true, pin: pin, share_id: 'SH-' + pin, menu_code: mc, share_date: dateStr, seq_no: nextSeq });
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

        getShareByIdOrPin(shareId, pin) {
            if (this.mode === 'local_php') {
                const q = shareId ? ('share_id=' + encodeURIComponent(shareId)) : ('pin=' + encodeURIComponent(pin || ''));
                return fetch('./local_api.php?action=share_get&' + q + '&_t=' + Date.now(), { cache: 'no-store' }).then((r) => r.json());
            }
            if (this.mode === 'apps_script') {
                const u = this.getEffectiveAppsScriptUrl();
                const q = shareId ? ('share_id=' + encodeURIComponent(shareId)) : ('pin=' + encodeURIComponent(pin || ''));
                return fetch(u + (u.includes('?') ? '&' : '?') + 'action=share_get&' + q + '&_t=' + Date.now(), { cache: 'no-store' }).then((r) => r.json());
            }
            let shares = [];
            try { shares = JSON.parse(localStorage.getItem(LS_SHARES_KEY) || '[]'); } catch (e) {}
            const found = shares.find((s) =>
                (shareId && String(s.share_id).toUpperCase() === String(shareId).toUpperCase()) ||
                (pin && String(s.share_pin) === String(pin))
            );
            if (!found) return Promise.resolve({ ok: false, error: 'Paket share tidak ditemukan.' });
            if (found.status !== 'aktif') return Promise.resolve({ ok: false, revoked: true, error: 'Tautan share ini telah dicabut.' });
            return Promise.resolve({ ok: true, share: found });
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

        updateShareShortUrl(shareId, shortUrl) {
            if (this.mode === 'local_php') {
                return fetch('./local_api.php?action=share_update_short_url', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'share_update_short_url', share_id: shareId, short_url: shortUrl })
                }).then((r) => r.json()).catch(() => ({ ok: false }));
            }
            return Promise.resolve({ ok: true });
        }

        // ---- Participant Meeting Annotations (Highlights + Notes + Comments) ----
        listShareAnnotations(shareId, isOwner) {
            const sid = String(shareId || '').toUpperCase();
            if (!sid) return Promise.resolve([]);
            if (this.mode === 'local_php') {
                return fetch('./local_api.php?action=ann_list&share_id=' + encodeURIComponent(sid) + (isOwner ? '&owner=1' : '') + '&_t=' + Date.now(), { cache: 'no-store' })
                    .then((r) => r.json())
                    .then((res) => (res && res.ok && Array.isArray(res.annotations)) ? res.annotations : [])
                    .catch(() => []);
            }
            if (this.mode === 'apps_script') {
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
            if (this.mode === 'local_php') {
                return fetch('./local_api.php?action=ann_save', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(Object.assign({ action: 'ann_save' }, payload))
                }).then((r) => r.json());
            }
            if (this.mode === 'apps_script') {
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

        deleteShareAnnotation(shareId, annUid, clientUid, isOwner) {
            if (this.mode === 'local_php') {
                return fetch('./local_api.php?action=ann_delete', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'ann_delete', share_id: shareId, id_highlight: annUid, client_uid: clientUid, owner: isOwner ? '1' : '0' })
                }).then((r) => r.json());
            }
            if (this.mode === 'apps_script') {
                return fetch(this.getEffectiveAppsScriptUrl(), {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify({ action: 'ann_delete', share_id: shareId, id_highlight: annUid, client_uid: clientUid, owner: isOwner ? '1' : '0', token: isOwner ? this.syncToken : '' })
                }).then((r) => r.json());
            }
            let all = [];
            try { all = JSON.parse(localStorage.getItem(LS_ANN_KEY) || '[]'); } catch (e) {}
            all = all.filter((a) => String(a.ann_uid) !== String(annUid));
            try { localStorage.setItem(LS_ANN_KEY, JSON.stringify(all)); } catch (e) {}
            return Promise.resolve({ status: 'success' });
        }

        clearShareAnnotations(shareId, scopes, clientUid) {
            if (this.mode === 'local_php') {
                return fetch('./local_api.php?action=ann_clear', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'ann_clear', share_id: shareId, scopes: scopes, client_uid: clientUid })
                }).then((r) => r.json());
            }
            if (this.mode === 'apps_script') {
                return fetch(this.getEffectiveAppsScriptUrl(), {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify({ action: 'ann_clear', share_id: shareId, scopes: scopes, client_uid: clientUid })
                }).then((r) => r.json());
            }
            const scSet = new Set((scopes || []).map(String));
            let all = [];
            try { all = JSON.parse(localStorage.getItem(LS_ANN_KEY) || '[]'); } catch (e) {}
            all = all.filter((a) => !(String(a.share_id) === String(shareId) && String(a.client_uid) === String(clientUid) && a.ann_type !== 'comment' && scSet.has(String(a.scope_code))));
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
                        client_uid: part.client_uid
                    }));
                },
                remove(idHighlight) {
                    return self.deleteShareAnnotation(shareId, idHighlight, part.client_uid, false);
                },
                clear(moduleKey, scopes) {
                    return self.clearShareAnnotations(shareId, scopes, part.client_uid);
                }
            };
        }

        // ---- Free 3-Layer URL Shortener + WA Share ----
        shortenUrl(longUrl) {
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

            const tryDirectDagD = () => fetch('https://da.gd/s?url=' + encodeURIComponent(u))
                .then((r) => r.ok ? r.text() : '')
                .then((txt) => {
                    const clean = String(txt || '').trim();
                    if (/^https?:\/\/\S+$/i.test(clean)) return { ok: true, short_url: clean, provider: 'da.gd' };
                    return null;
                }).catch(() => null);

            const tryDirectClck = () => fetch('https://clck.ru/--?url=' + encodeURIComponent(u))
                .then((r) => r.ok ? r.text() : '')
                .then((txt) => {
                    const clean = String(txt || '').trim();
                    if (/^https?:\/\/\S+$/i.test(clean)) return { ok: true, short_url: clean, provider: 'clck.ru' };
                    return null;
                }).catch(() => null);

            const viaBackend = () => {
                if (this.mode === 'local_php') {
                    return fetch('./local_api.php?action=shorten&url=' + encodeURIComponent(u)).then((r) => r.json()).catch(() => null);
                }
                if (this.mode === 'apps_script') {
                    const ep = this.getEffectiveAppsScriptUrl();
                    return fetch(ep + (ep.includes('?') ? '&' : '?') + 'action=shorten&url=' + encodeURIComponent(u)).then((r) => r.json()).catch(() => null);
                }
                return Promise.resolve(null);
            };

            return viaBackend().then((res) => {
                if (res && res.ok && res.short_url) return res;
                return tryDirectDagD().then((d1) => {
                    if (d1) return d1;
                    return tryDirectClck().then((d2) => {
                        if (d2) return d2;
                        return { ok: false, error: 'Layanan penyingkat URL sedang sibuk; gunakan tautan lengkap.' };
                    });
                });
            });
        }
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
            lines.push('PIN Akses (6 Digit): *' + opts.pin + '*');
        }
        const msg = lines.join('\n');
        return {
            message: msg,
            waUrl: 'https://wa.me/?text=' + encodeURIComponent(msg)
        };
    }

    global.PortalBackend = PortalBackend;
    global.buildWhatsAppShareUrl = buildWhatsAppShareUrl;
    global.PortalIdentity = {
        getOrCreateClientUid: getOrCreateClientUid,
        getSavedParticipant: getSavedParticipant,
        saveParticipant: saveParticipant
    };
})(window);
