/**
 * Portal Terpadu `test_simrs_rdg` — Engine SPA Client-Side (0 PII, AES-256-GCM, 7 Menu + Share Builder)
 */
(function (global) {
    'use strict';

    const MENU_DEFS = {
        1: { code: 1, key: 'konfirmasi_rs', label: 'Daftar Konfirmasi RS', badge: '1' },
        2: { code: 2, key: 'temuan',        label: 'Temuan Permasalahan DevHub', badge: '2' },
        3: { code: 3, key: 'keputusan',     label: 'Log Keputusan Perubahan (WHY/ADR)', badge: '3' },
        4: { code: 4, key: 'laporan',       label: 'Pusat Laporan Audit & Pengujian', badge: '4' },
        5: { code: 5, key: 'sak_3s',        label: 'Website SAK 3S PPNI', badge: '5' },
        6: { code: 6, key: 'uat',           label: 'Pusat Uji Coba UAT', badge: '6' },
        7: { code: 7, key: 'multi',         label: 'Paket Campuran Multi-Menu', badge: '7' }
    };

    const STATE = {
        meta: null,
        backend: null,
        role: null, // 'owner' | 'recipient'
        pin: '',
        master: null,
        mediaVault: null,
        mediaPromise: null,
        highlights: [],
        sharePkg: null,
        shareRow: null,
        shareAnnotations: [],
        participant: { name: '', unit: '', client_uid: '' },
        activeMenu: 'dashboard',
        highlighter: null,
        showHl: true,
        showNotes: true,
        showOtherHl: true,
        showSs: true,
        konfLampiran: 'ringkas', // 'off' | 'ringkas' | 'lengkap'
        selectedForShare: {
            konfirmasi_rs: new Set(),
            temuan: new Set(),
            keputusan: new Set(),
            laporan: new Set(),
            uat: new Set()
        },
        filters: {
            globalQuery: '',
            konfSearch: '',
            konfStatus: '',
            temuanSearch: '',
            temuanStatus: '',
            kepSearch: '',
            lapSearch: '',
            lapCat: ''
        },
        activeReportPreview: null,
        activeUatId: 'cppt-perawat',
        sharesList: []
    };

    const $ = (id) => document.getElementById(id);

    function esc(s) {
        if (s === null || s === undefined) return '';
        return String(s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function parseShareHashOrQuery() {
        const hash = String(global.location.hash || '');
        const mHash = hash.match(/share=([A-Za-z0-9_-]+)/i);
        if (mHash) return mHash[1].toUpperCase();
        try {
            const u = new URL(global.location.href);
            const q = u.searchParams.get('share');
            if (q) return q.trim().toUpperCase();
        } catch (e) {}
        return '';
    }

    function showGateAlert(msg, isInfo) {
        const el = $('gateAlert');
        if (!el) return;
        el.className = isInfo ? 'alert-info' : 'alert-err';
        el.textContent = msg;
        el.classList.remove('hidden');
    }

    function hideGateAlert() {
        const el = $('gateAlert');
        if (el) el.classList.add('hidden');
    }

    function destroyHighlighter() {
        if (STATE.highlighter && typeof STATE.highlighter.destroy === 'function') {
            STATE.highlighter.destroy();
        }
        STATE.highlighter = null;
    }

    function isLocalEnv() {
        const h = (global.location.hostname || '').toLowerCase();
        return h === 'localhost' || h === '127.0.0.1';
    }

    function pickBestUrl(item) {
        if (!item) return '';
        return isLocalEnv() ? (item.local_url || item.online_url) : (item.online_url || item.local_url);
    }

    function getPortalBaseUrl(forceOnline) {
        if (forceOnline && STATE.meta && STATE.meta.github_pages_url) {
            return String(STATE.meta.github_pages_url).replace(/\/+$/, '') + '/';
        }
        if (isLocalEnv()) {
            return global.location.origin + global.location.pathname;
        }
        return (STATE.meta && STATE.meta.github_pages_url) ? STATE.meta.github_pages_url : (global.location.origin + global.location.pathname);
    }

    // ---- Media Vault Lazy Decrypt ----
    function ensureMediaVault() {
        if (STATE.role === 'recipient' && STATE.sharePkg) {
            return Promise.resolve({ items: STATE.sharePkg.media_items || {} });
        }
        if (STATE.mediaVault) return Promise.resolve(STATE.mediaVault);
        if (STATE.mediaPromise) return STATE.mediaPromise;
        STATE.mediaPromise = global.TestPortalCrypto.decryptEncFile('data/media_vault.enc', STATE.pin)
            .then((v) => {
                STATE.mediaVault = v;
                return v;
            })
            .catch(() => ({ items: {} }));
        return STATE.mediaPromise;
    }

    // ---- Unlock & Routing ----
    function boot() {
        STATE.participant = global.PortalIdentity ? global.PortalIdentity.getSavedParticipant() : { name: '', unit: '', client_uid: '' };
        if ($('participantNameInput')) $('participantNameInput').value = STATE.participant.name || '';
        if ($('participantUnitInput')) $('participantUnitInput').value = STATE.participant.unit || '';

        const showParticipantGateFields = (show) => {
            const box = $('gateParticipantFields');
            const lbl = $('pinFieldLabel');
            const nInp = $('participantNameInput');
            const uInp = $('participantUnitInput');
            if (!box) return;
            box.classList.toggle('hidden', !show);
            if (lbl) lbl.classList.toggle('hidden', !show);
            if (nInp) nInp.required = Boolean(show);
            if (uInp) uInp.required = Boolean(show);
        };

        fetch('data/portal_meta.json?_t=' + Date.now(), { cache: 'no-store' })
            .then((r) => r.ok ? r.json() : null)
            .catch(() => null)
            .then((meta) => {
                STATE.meta = meta || {};
                STATE.backend = new global.PortalBackend(STATE.meta);
                if (STATE.meta.version) {
                    $('gateMetaVersion').textContent = STATE.meta.version + ' • ' + (STATE.meta.generated_at || '');
                }
                return STATE.backend.detect();
            })
            .then(() => {
                $('gateBackendStatus').textContent = 'Backend: ' + STATE.backend.mode;
                const shareId = parseShareHashOrQuery();
                if (shareId) {
                    $('gateBadge').textContent = 'Paket Share Rapat (' + shareId + ')';
                    $('gateTitle').textContent = 'Portal Kolaborasi & Konfirmasi SIMRS RSJD';
                    $('gateSubtitle').textContent = 'Masukkan Nama, Bagian/Unit Kerja, serta PIN 6 digit untuk membaca, menandai stabilo, dan menulis catatan rapat.';
                    $('gateSwitchBack').classList.remove('hidden');
                    showParticipantGateFields(true);
                }
            });

        $('gateForm').addEventListener('submit', (e) => {
            e.preventDefault();
            hideGateAlert();
            const pin = String($('pinInput').value || '').trim();
            if (!pin) return;

            const shareId = parseShareHashOrQuery();
            const partBoxVisible = $('gateParticipantFields') && !$('gateParticipantFields').classList.contains('hidden');
            const pName = String($('participantNameInput') ? $('participantNameInput').value : '').trim();
            const pUnit = String($('participantUnitInput') ? $('participantUnitInput').value : '').trim();

            if (shareId) {
                if (!pName || !pUnit) {
                    showGateAlert('Mohon lengkapi Nama dan Bagian/Unit Kerja Anda terlebih dahulu.');
                    return;
                }
                STATE.participant = global.PortalIdentity.saveParticipant(pName, pUnit);
            }

            const btn = $('gateSubmitBtn');
            btn.disabled = true;
            btn.textContent = 'Membuka enkripsi...';

            if (shareId) {
                unlockRecipientShare(shareId, null, pin).finally(() => {
                    btn.disabled = false;
                    btn.textContent = 'Buka Portal / Paket';
                });
                return;
            }

            // Coba dekripsi Master Vault dulu (Pemilik tidak wajib isi Nama/Unit)
            global.TestPortalCrypto.decryptEncFile('data/master_vault.enc', pin)
                .then((masterObj) => enterOwnerMode(pin, masterObj))
                .catch(() => {
                    if (/^\d{6}$/.test(pin)) {
                        if (!partBoxVisible || !pName || !pUnit) {
                            showParticipantGateFields(true);
                            showGateAlert('PIN Share terdeteksi. Lengkapi Nama & Bagian/Unit Kerja Anda lalu klik "Buka Portal / Paket".', true);
                            return;
                        }
                        STATE.participant = global.PortalIdentity.saveParticipant(pName, pUnit);
                        return unlockRecipientShare(null, pin, pin);
                    }
                    showGateAlert('PIN salah atau berkas vault gagal didekripsi.');
                })
                .finally(() => {
                    btn.disabled = false;
                    btn.textContent = 'Buka Portal / Paket';
                });
        });

        $('btnLockPortal').addEventListener('click', lockPortal);
        $('btnTopLock').addEventListener('click', lockPortal);
        $('btnOpenShareBuilder').addEventListener('click', () => openShareBuilderModal());
        $('btnCloseShareModal').addEventListener('click', closeShareModal);
        $('shareModal').addEventListener('click', (e) => {
            if (e.target === $('shareModal')) closeShareModal();
        });
    }

    function enterOwnerMode(pin, masterObj) {
        STATE.role = 'owner';
        STATE.pin = pin;
        STATE.master = masterObj;
        STATE.mediaVault = null;
        STATE.mediaPromise = null;

        if (masterObj.meta) {
            STATE.backend.setSyncCredentials(masterObj.meta.apps_script_url || '', masterObj.meta.sync_token || '');
        }
        return STATE.backend.detect()
            .then(() => STATE.backend.listHighlights(masterObj.initial_highlights || []))
            .then((hls) => {
                STATE.highlights = Array.isArray(hls) ? hls : [];
                $('gateView').classList.add('hidden');
                $('appShell').classList.remove('hidden');
                $('appSidebar').classList.remove('hidden');
                $('btnOpenShareBuilder').classList.remove('hidden');
                $('btnTopLock').classList.add('hidden');
                $('sbModeSubtitle').textContent = 'Mode Pemilik • Semua Menu';
                $('sbBackendBadge').textContent = STATE.backend.getModeLabel();
                $('topSyncPill').textContent = 'Mode: ' + STATE.backend.mode;
                renderSidebar();
                navigate('dashboard');
            });
    }

    function unlockRecipientShare(shareId, pinLookup, pinDecrypt) {
        return STATE.backend.getShareByIdOrPin(shareId, pinLookup)
            .then((res) => {
                if (!res || !res.ok || !res.share) {
                    showGateAlert((res && res.error) ? res.error : 'PIN salah atau paket share tidak ditemukan.');
                    return;
                }
                const env = typeof res.share.encrypted_envelope === 'string'
                    ? JSON.parse(res.share.encrypted_envelope)
                    : res.share.encrypted_envelope;
                return global.TestPortalCrypto.decryptEnvelopeObj(env, pinDecrypt)
                    .then((pkg) => enterRecipientMode(pinDecrypt, res.share, pkg))
                    .catch(() => {
                        showGateAlert('PIN 6 digit tidak cocok dengan paket share ini.');
                    });
            })
            .catch(() => {
                showGateAlert('Gagal memuat paket share dari server.');
            });
    }

    function enterRecipientMode(pin, shareRow, pkg) {
        STATE.role = 'recipient';
        STATE.pin = pin;
        STATE.shareRow = shareRow;
        STATE.sharePkg = pkg;
        STATE.konfLampiran = (pkg.options && pkg.options.lampiran) ? pkg.options.lampiran : 'off';
        STATE.showHl = !(pkg.options && pkg.options.include_highlights === false);
        STATE.showNotes = STATE.showHl;
        STATE.showOtherHl = true;
        STATE.showSs = !(pkg.options && pkg.options.include_ss === false);
        document.body.classList.toggle('sb-hl-hidden', !STATE.showHl);
        document.body.classList.toggle('sb-notes-hidden', !STATE.showNotes);
        document.body.classList.toggle('sb-other-hl-hidden', !STATE.showOtherHl);
        document.body.classList.toggle('sb-ss-hidden', !STATE.showSs);

        $('gateView').classList.add('hidden');
        $('appShell').classList.remove('hidden');
        $('appSidebar').classList.add('hidden');
        $('btnOpenShareBuilder').classList.add('hidden');
        $('btnTopLock').classList.remove('hidden');
        $('topSyncPill').textContent = 'Peserta: ' + (STATE.participant.name || '-') + ' (' + (STATE.participant.unit || '-') + ') • ' + esc(shareRow.share_id || '');

        return loadAndRenderRecipient(shareRow, pkg);
    }

    function loadAndRenderRecipient(shareRow, pkg) {
        return STATE.backend.listShareAnnotations(shareRow.share_id, false).then((anns) => {
            STATE.shareAnnotations = Array.isArray(anns) ? anns : [];
            const myUid = (STATE.participant && STATE.participant.client_uid) || '';
            const ownerSeeds = (pkg.highlights || []).map((h) => Object.assign({}, h, {
                is_locked: true,
                is_owner_seed: true,
                author_label: 'Tim Pengembang / Pemilik'
            }));
            const partHls = STATE.shareAnnotations
                .filter((a) => a.ann_type !== 'comment')
                .map((a) => {
                    const isMine = (a.client_uid && a.client_uid === myUid);
                    return Object.assign({}, a, {
                        id_highlight: a.ann_uid || a.id_highlight,
                        is_locked: !isMine,
                        is_other_participant: !isMine,
                        author_label: a.author_label || (String(a.participant_name || '') + ' (' + String(a.participant_unit || '') + ')')
                    });
                });
            STATE.highlights = ownerSeeds.concat(partHls);
            renderRecipientView(shareRow, pkg);
        });
    }

    function lockPortal() {
        destroyHighlighter();
        STATE.role = null;
        STATE.pin = '';
        STATE.master = null;
        STATE.mediaVault = null;
        STATE.mediaPromise = null;
        STATE.sharePkg = null;
        $('pinInput').value = '';
        $('appShell').classList.add('hidden');
        $('gateView').classList.remove('hidden');
    }

    // ---- Sidebar & Navigation ----
    function renderSidebar() {
        if (STATE.role !== 'owner' || !STATE.master) return;
        const c = (STATE.master.meta && STATE.master.meta.counts) || {};
        const items = [
            { section: 'Utama' },
            { id: 'dashboard', label: 'Dashboard & Cari', badge: '' },
            { section: 'Dokumen Audit & DevHub' },
            { id: 'konfirmasi_rs', label: '1. Daftar Konfirmasi RS', badge: c.konfirmasi || 0 },
            { id: 'temuan',        label: '2. Temuan DevHub', badge: c.temuan || 0 },
            { id: 'keputusan',     label: '3. Log Keputusan ADR', badge: c.keputusan || 0 },
            { id: 'laporan',       label: '4. Pusat Laporan Audit', badge: c.laporan || 0 },
            { section: 'Portal Klinis & Uji Coba' },
            { id: 'sak_3s',        label: '5. Website SAK 3S PPNI', badge: '149' },
            { id: 'uat',           label: '6. Pusat Uji Coba UAT', badge: c.uat || 0 },
            { section: 'Distribusi & Cloud' },
            { id: 'log_share',     label: 'Riwayat & Log Share', badge: '' },
            { id: 'settings',      label: 'Pengaturan Cloud Sync', badge: '' }
        ];
        const nav = $('sbNav');
        nav.innerHTML = items.map((it) => {
            if (it.section) return '<div class="sb-section-lbl">' + esc(it.section) + '</div>';
            const act = (STATE.activeMenu === it.id) ? ' active' : '';
            const bdg = it.badge !== '' ? '<span class="nav-badge">' + esc(it.badge) + '</span>' : '';
            return '<button type="button" class="nav-item' + act + '" data-nav="' + esc(it.id) + '"><span>' + esc(it.label) + '</span>' + bdg + '</button>';
        }).join('');

        nav.querySelectorAll('button[data-nav]').forEach((btn) => {
            btn.addEventListener('click', () => navigate(btn.getAttribute('data-nav')));
        });
    }

    function navigate(menuId) {
        STATE.activeMenu = menuId;
        STATE.activeReportPreview = null;
        renderSidebar();
        destroyHighlighter();
        document.body.classList.toggle('sb-hl-hidden', !STATE.showHl);
        document.body.classList.toggle('sb-notes-hidden', !STATE.showNotes);
        document.body.classList.toggle('sb-ss-hidden', !STATE.showSs);

        const titles = {
            dashboard: ['Dashboard & Pencarian Global', 'Ringkasan seluruh data SIMRS RSJD Lampung (terenkripsi AES-256-GCM)'],
            konfirmasi_rs: ['1. Daftar Konfirmasi RS & Lampiran KRS-09', 'Stabilo + Catatan aktif • Dukung cetak 1 item / halaman'],
            temuan: ['2. Temuan Permasalahan DevHub', 'Audit bug, temuan lintas unit, rencana & status eksekusi'],
            keputusan: ['3. Log Keputusan & Alasan Perubahan (WHY / ADR)', 'Catatan arsitektur & dampak keputusan'],
            laporan: ['4. Pusat Laporan Audit & Pengujian', 'Laporan HTML terenkripsi per berkas (0 PII)'],
            sak_3s: ['5. Website Standar Asuhan Keperawatan (SAK 3S PPNI)', 'Katalog 149 Diagnosis SDKI, SLKI, & SIKI'],
            uat: ['6. Pusat Uji Coba UAT (Extensible)', 'CPPT Perawat + Modul Uji Coba Lintas Unit'],
            log_share: ['Riwayat & Log Distribusi Share', 'Audit trail lengkap: waktu, menu, item terpilih, penerima, link & PIN 6 digit'],
            settings: ['Pengaturan Sinkronisasi Cloud & Stabilo', 'Konfigurasi Google Apps Script untuk Stabilo + Share Lintas Perangkat']
        };
        const t = titles[menuId] || ['Portal', ''];
        $('pageTitle').textContent = t[0];
        $('pageSubtitle').textContent = t[1];

        const area = $('contentArea');
        if (menuId === 'dashboard') renderDashboard(area);
        else if (menuId === 'konfirmasi_rs') renderKonfirmasiMenu(area);
        else if (menuId === 'temuan') renderTemuanMenu(area);
        else if (menuId === 'keputusan') renderKeputusanMenu(area);
        else if (menuId === 'laporan') renderLaporanMenu(area);
        else if (menuId === 'sak_3s') renderSakMenu(area);
        else if (menuId === 'uat') renderUatMenu(area);
        else if (menuId === 'log_share') renderLogShareMenu(area);
        else if (menuId === 'settings') renderSettingsMenu(area);
    }

    // ---- Helper Init Highlighter ----
    function initHighlighterFor(moduleKey, readOnlyMode, allHighlightsFlag, extraCfg) {
        destroyHighlighter();
        if (typeof global.SimrsPrintHighlighter !== 'function') return;
        const modHls = allHighlightsFlag
            ? STATE.highlights.slice()
            : STATE.highlights.filter((h) => String(h.module_key) === String(moduleKey));
        const ext = extraCfg || {};
        const adapter = readOnlyMode ? null : (ext.storageAdapter || STATE.backend.createHighlighterAdapter(() => STATE.highlights));
        const cfg = Object.assign({
            moduleKey: moduleKey,
            containerSelector: '.print-sheet',
            cardSelector: '.portal-doc-card',
            syncUrlParams: false,
            initialHighlights: modHls,
            initiallyVisible: STATE.showHl,
            initiallyNotesVisible: STATE.showNotes,
            initiallyOthersVisible: STATE.showOtherHl,
            storageAdapter: adapter
        }, ext);
        if (adapter) {
            cfg.storageAdapter = adapter;
            const origSave = adapter.save.bind(adapter);
            const origUpd = adapter.update.bind(adapter);
            const origRem = adapter.remove.bind(adapter);
            const origClr = adapter.clear.bind(adapter);
            cfg.storageAdapter.save = (p) => origSave(p).then((res) => {
                if (res && res.status === 'success' && res.id_highlight) {
                    const rec = Object.assign({}, p, {
                        id_highlight: res.id_highlight,
                        ann_uid: res.id_highlight,
                        note_text: res.note_text || null,
                        author_label: res.author_label || (cfg.authorName ? (cfg.authorName + (cfg.authorUnit ? ' (' + cfg.authorUnit + ')' : '')) : ''),
                        is_locked: false
                    });
                    STATE.highlights.push(rec);
                    if (STATE.role === 'recipient') STATE.shareAnnotations.push(Object.assign({}, rec, { client_uid: STATE.participant.client_uid, ann_type: 'highlight' }));
                }
                return res;
            });
            cfg.storageAdapter.update = (p) => origUpd(p).then((res) => {
                if (res && res.status === 'success') {
                    const f = STATE.highlights.find((h) => String(h.id_highlight) === String(p.id_highlight));
                    if (f) {
                        if (p.color !== undefined) f.color = p.color;
                        if (p.note_text !== undefined) f.note_text = p.note_text || null;
                    }
                    const fa = STATE.shareAnnotations.find((a) => String(a.ann_uid || a.id_highlight) === String(p.id_highlight));
                    if (fa) {
                        if (p.color !== undefined) fa.color = p.color;
                        if (p.note_text !== undefined) fa.note_text = p.note_text || null;
                    }
                }
                return res;
            });
            cfg.storageAdapter.remove = (id, mk) => origRem(id, mk).then((res) => {
                STATE.highlights = STATE.highlights.filter((h) => String(h.id_highlight) !== String(id));
                STATE.shareAnnotations = STATE.shareAnnotations.filter((a) => String(a.ann_uid || a.id_highlight) !== String(id));
                return res;
            });
            cfg.storageAdapter.clear = (mk, sc) => origClr(mk, sc).then((res) => {
                const s = new Set((sc || []).map(String));
                STATE.highlights = STATE.highlights.filter((h) => !(!h.is_locked && s.has(String(h.scope_code))));
                if (STATE.role === 'recipient') {
                    const myUid = STATE.participant.client_uid;
                    STATE.shareAnnotations = STATE.shareAnnotations.filter((a) => !(String(a.client_uid) === myUid && a.ann_type !== 'comment' && s.has(String(a.scope_code))));
                }
                return res;
            });
        }
        STATE.highlighter = new global.SimrsPrintHighlighter(cfg);
    }

    function bindSelectionCheckboxes(container, categoryKey, onUpdateBtn) {
        const set = STATE.selectedForShare[categoryKey];
        container.querySelectorAll('input.share-chk[data-share-id]').forEach((cb) => {
            cb.addEventListener('change', () => {
                const id = cb.getAttribute('data-share-id');
                if (cb.checked) set.add(id);
                else set.delete(id);
                const card = cb.closest('.portal-doc-card, tr');
                if (card && card.classList.contains('portal-doc-card')) {
                    card.classList.toggle('selected-share', cb.checked);
                }
                if (onUpdateBtn) onUpdateBtn();
            });
        });
    }

    // ---- MENU: Dashboard & Pencarian Global ----
    function renderDashboard(area) {
        const c = (STATE.master.meta && STATE.master.meta.counts) || {};
        const q = STATE.filters.globalQuery.trim().toLowerCase();
        let searchHtml = '';
        if (q.length >= 2) {
            const hits = [];
            (STATE.master.konfirmasi_rs || []).forEach((k) => {
                const hay = (k.kode_konfirmasi + ' ' + k.judul_pertanyaan + ' ' + k.unit_tujuan + ' ' + k.pertanyaan_inti).toLowerCase();
                if (hay.includes(q)) hits.push({ menu: 'konfirmasi_rs', badge: 'Konfirmasi', code: k.kode_konfirmasi, title: k.judul_pertanyaan });
            });
            (STATE.master.temuan || []).forEach((t) => {
                const hay = (t.nama_temuan + ' ' + t.modul_terkait + ' ' + (t.detail_masalah || '')).toLowerCase();
                if (hay.includes(q)) hits.push({ menu: 'temuan', badge: 'Temuan', code: '#' + t.id_temuan, title: t.nama_temuan });
            });
            (STATE.master.keputusan || []).forEach((a) => {
                const hay = (a.kode_keputusan + ' ' + a.judul_keputusan + ' ' + a.modul_terkait).toLowerCase();
                if (hay.includes(q)) hits.push({ menu: 'keputusan', badge: 'ADR', code: a.kode_keputusan, title: a.judul_keputusan });
            });
            (STATE.master.laporan_index || []).forEach((r) => {
                const hay = (r.judul + ' ' + r.kategori + ' ' + r.bundle).toLowerCase();
                if (hay.includes(q)) hits.push({ menu: 'laporan', badge: 'Laporan', code: r.id_laporan, title: r.judul });
            });
            searchHtml = '<div class="panel-card"><h3 style="margin:0 0 10px;">Hasil Pencarian Global ("' + esc(STATE.filters.globalQuery) + '"): ' + hits.length + ' item</h3>';
            if (!hits.length) {
                searchHtml += '<p style="color:#64748b; margin:0;">Tidak ada kecocokan.</p>';
            } else {
                searchHtml += '<div class="checklist-scroll" style="max-height:280px;">' + hits.slice(0, 40).map((h) =>
                    '<div class="chk-row"><span class="badge badge-info">' + esc(h.badge) + '</span> <b>' + esc(h.code) + '</b> <a href="#" data-jump-menu="' + esc(h.menu) + '">' + esc(h.title) + '</a></div>'
                ).join('') + '</div>';
            }
            searchHtml += '</div>';
        }

        area.innerHTML =
            '<div class="kpi-grid">' +
                '<div class="kpi-card" data-jump-menu="konfirmasi_rs"><div class="kpi-num">' + esc(c.konfirmasi || 0) + '</div><div class="kpi-lbl">1. Konfirmasi RS</div><div class="kpi-sub">Termasuk Lampiran KRS-09 &amp; ' + esc(c.media_ss || 0) + ' SS</div></div>' +
                '<div class="kpi-card" data-jump-menu="temuan"><div class="kpi-num">' + esc(c.temuan || 0) + '</div><div class="kpi-lbl">2. Temuan DevHub</div><div class="kpi-sub">Semua temuan &amp; status perbaikan</div></div>' +
                '<div class="kpi-card" data-jump-menu="keputusan"><div class="kpi-num">' + esc(c.keputusan || 0) + '</div><div class="kpi-lbl">3. Keputusan WHY/ADR</div><div class="kpi-sub">Riwayat keputusan arsitektur</div></div>' +
                '<div class="kpi-card" data-jump-menu="laporan"><div class="kpi-num">' + esc(c.laporan || 0) + '</div><div class="kpi-lbl">4. Laporan Audit (0 PII)</div><div class="kpi-sub">Terenkripsi per berkas</div></div>' +
                '<div class="kpi-card" data-jump-menu="sak_3s"><div class="kpi-num">149</div><div class="kpi-lbl">5. Website SAK 3S</div><div class="kpi-sub">SDKI (41 Jiwa + 108 Fisik)</div></div>' +
                '<div class="kpi-card" data-jump-menu="uat"><div class="kpi-num">' + esc(c.uat || 0) + '</div><div class="kpi-lbl">6. Pusat Uji Coba UAT</div><div class="kpi-sub">CPPT Perawat + Lab + SSO</div></div>' +
            '</div>' +
            '<div class="panel-card">' +
                '<div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">' +
                    '<input type="search" id="dashGlobalSearch" class="form-ctrl search-grow" placeholder="Cari cepat lintas Konfirmasi RS, Temuan, Keputusan ADR, & Laporan..." value="' + esc(STATE.filters.globalQuery) + '">' +
                    '<button type="button" id="btnDashShare" class="btn btn-primary">Buat Paket Share PIN 6 Digit</button>' +
                '</div>' +
                '<div style="margin-top:10px; font-size:12px; color:#475569;">' +
                    'Data mutakhir sinkronisasi: <b>' + esc((STATE.master.meta && STATE.master.meta.generated_at) || '-') + '</b> &bull; Total Stabilo &amp; Catatan Aktif: <b>' + esc(STATE.highlights.length) + '</b>' +
                '</div>' +
            '</div>' +
            searchHtml;

        const inp = $('dashGlobalSearch');
        inp.addEventListener('input', () => {
            STATE.filters.globalQuery = inp.value;
            renderDashboard(area);
            const refreshed = $('dashGlobalSearch');
            if (refreshed) {
                refreshed.focus();
                refreshed.setSelectionRange(refreshed.value.length, refreshed.value.length);
            }
        });
        $('btnDashShare').addEventListener('click', () => openShareBuilderModal(1));
        area.querySelectorAll('[data-jump-menu]').forEach((el) => {
            el.addEventListener('click', (e) => {
                e.preventDefault();
                navigate(el.getAttribute('data-jump-menu'));
            });
        });
    }

    // ---- MENU 1: Konfirmasi RS ----
    function buildKonfirmasiCardHtml(it, idx, total, mediaMap, allowCheck, readOnly) {
        const sc = String(it.kode_konfirmasi || '').toUpperCase();
        const isChecked = STATE.selectedForShare.konfirmasi_rs.has(sc);
        const prio = String(it.prioritas || 'Sedang');
        const prioCls = prio.toLowerCase() === 'tinggi' ? 'badge-tinggi' : (prio.toLowerCase() === 'rendah' ? 'badge-rendah' : 'badge-sedang');
        const mediaList = (mediaMap && mediaMap[sc]) ? mediaMap[sc] : [];
        const hasSs = mediaList.length > 0;

        let ssHtml = '';
        if (hasSs) {
            ssHtml = '<div class="ss-gallery"><div style="font-weight:700; margin-bottom:5px; font-size:9.5pt;">Gambar Pendukung (0 PII — ' + mediaList.length + ' Tangkapan Layar):</div>';
            mediaList.forEach((m) => {
                const src = m.data_uri || '';
                ssHtml += '<div style="margin-bottom:8px;">'
                    + (src ? '<img class="ss-img" src="' + src + '" alt="' + esc(m.judul_gambar) + '">' : '<div class="alert-info">Memuat gambar SS terenkripsi...</div>')
                    + '<div class="ss-caption"><b>' + esc(m.judul_gambar) + '</b> &mdash; ' + esc(m.keterangan_gambar) + '</div></div>';
            });
            ssHtml += '</div>';
        }

        return '<div class="portal-doc-card' + (idx < total - 1 ? ' page-after' : '') + (isChecked ? ' selected-share' : '') + '">' +
            '<div class="card-head">' +
                '<div class="card-title-wrap">' +
                    (allowCheck ? '<input type="checkbox" class="share-chk no-print" data-share-id="' + esc(sc) + '"' + (isChecked ? ' checked' : '') + ' title="Pilih untuk Share">' : '') +
                    '<div><span class="kode-pill krs">' + (idx + 1) + '. ' + esc(sc) + '</span> ' + esc(it.judul_pertanyaan) + '</div>' +
                '</div>' +
                '<div style="display:flex; gap:5px; flex-wrap:wrap;">' +
                    '<span class="badge ' + prioCls + '">' + esc(prio) + '</span>' +
                    '<span class="badge badge-info">' + esc(it.status_konfirmasi) + '</span>' +
                '</div>' +
            '</div>' +
            '<table class="detail-grid">' +
                '<tr><td class="detail-lbl">Unit / Pihak Tujuan:</td><td><b>' + esc(it.unit_tujuan || '-') + '</b> (<i>' + esc(it.kategori_topik || '-') + '</i>)</td></tr>' +
                '<tr><td class="detail-lbl">Latar Belakang:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="latar_belakang">' + (it.latar_belakang_html || '') + '</td></tr>' +
                '<tr><td class="detail-lbl">Penjelasan Teknis:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="penjelasan">' + (it.penjelasan_html || '') + '</td></tr>' +
            '</table>' +
            '<div class="pertanyaan-box" data-hl-scope="' + esc(sc) + '" data-hl-section="pertanyaan"><b>Pertanyaan Inti untuk Pihak RS:</b>' + (it.pertanyaan_html || '') + '</div>' +
            (it.bukti_html ? '<div class="bukti-box" data-hl-scope="' + esc(sc) + '" data-hl-section="bukti"><b>Bukti Data &amp; Referensi (0 PII):</b>' + it.bukti_html + '</div>' : '') +
            ssHtml +
            (it.jawaban_html
                ? '<div class="jawaban-box"><b>Jawaban Pihak RS:</b> ' + it.jawaban_html + '</div>'
                : '<div class="jawaban-kosong"><b>Catatan Hasil Rapat / Jawaban Pihak RS:</b> (Menunggu konfirmasi)</div>') +
            (readOnly ? '<div class="comments-slot" data-comments-scope="' + esc(sc) + '" data-comments-module="konfirmasi_rs"></div>' : '') +
        '</div>';
    }

    function buildLampiranKrs09Html(lamp, detailMode) {
        if (!lamp || detailMode === 'off') return '';
        let html = '<div class="page-before"><div class="lampiran-banner">' +
            '<h2 style="margin:0 0 4px;">' + esc(lamp.judul) + '</h2>' +
            '<div style="font-size:12px; color:#475569;">Mode Lampiran: <b>' + (detailMode === 'lengkap' ? 'Lengkap + Lembar Kerja 0 PII' : 'Ringkas / Manajemen') + '</b></div>' +
            '</div>';
        (lamp.categories || []).forEach((cat) => {
            const cls = cat.risiko_cls === 'tinggi' ? 'badge-tinggi' : (cat.risiko_cls === 'rendah' ? 'badge-rendah' : 'badge-sedang');
            html += '<div class="pmt-card">' +
                '<div style="display:flex; justify-content:space-between; margin-bottom:6px; border-bottom:1px solid #e2e8f0; padding-bottom:4px;">' +
                '<b>[' + esc(cat.id) + '] ' + esc(cat.nama) + '</b><span class="badge ' + cls + '">Risiko ' + esc(cat.risiko) + '</span></div>' +
                '<table class="detail-grid">' +
                '<tr><td class="detail-lbl">Unit Terkait:</td><td>' + esc(cat.unit_terkait) + '</td></tr>' +
                '<tr><td class="detail-lbl">Volume &amp; Bukti:</td><td>' + esc(cat.volume_ringkas) + '</td></tr>' +
                '<tr><td class="detail-lbl">Dasar Audit:</td><td>' + esc(cat.dasar_regulasi) + '</td></tr>' +
                '<tr><td class="detail-lbl">Opsi Tindak Lanjut:</td><td><b>' + esc(cat.opsi_pemutihan) + '</b></td></tr>' +
                '</table></div>';
        });
        if (detailMode === 'lengkap' && Array.isArray(lamp.worksheets)) {
            html += '<div class="page-before"><h3>Sub-Lampiran B &mdash; Lembar Kerja Rincian Kode Transaksi Audit Unit (0 PII)</h3>';
            lamp.worksheets.forEach((ws) => {
                html += '<div style="margin-bottom:16px;"><h4 style="margin:0 0 4px;">' + esc(ws.judul) + '</h4>' +
                    '<p style="margin:0 0 6px; font-size:12px; color:#475569;">' + esc(ws.catatan) + '</p>' +
                    '<table class="data-table"><thead><tr>' + ws.columns.map((c) => '<th>' + esc(c) + '</th>').join('') + '</tr></thead><tbody>' +
                    ws.rows.map((r) => '<tr>' + r.map((cell) => '<td>' + esc(cell) + '</td>').join('') + '</tr>').join('') +
                    '</tbody></table></div>';
            });
            html += '</div>';
        }
        html += '</div>';
        return html;
    }

    function renderKonfirmasiMenu(area) {
        const allItems = STATE.master.konfirmasi_rs || [];
        const q = STATE.filters.konfSearch.trim().toLowerCase();
        const st = STATE.filters.konfStatus;
        const filtered = allItems.filter((it) => {
            if (st && it.status_konfirmasi !== st) return false;
            if (q && !(it.kode_konfirmasi + ' ' + it.judul_pertanyaan + ' ' + it.unit_tujuan + ' ' + it.pertanyaan_inti).toLowerCase().includes(q)) return false;
            return true;
        });

        const buildMediaMap = (vault) => {
            const byScope = {};
            const meta = STATE.master.media_meta || {};
            const itemsMap = (vault && vault.items) || {};
            Object.keys(meta).forEach((sc) => {
                byScope[sc] = meta[sc].map((m) => Object.assign({}, m, itemsMap[m.id_media] || {}));
            });
            return byScope;
        };

        const renderInner = (mediaMap) => {
            const selCount = STATE.selectedForShare.konfirmasi_rs.size;
            const hasKrs09 = filtered.some((x) => String(x.kode_konfirmasi).toUpperCase() === 'KRS-09');
            const toolbar =
                '<div class="toolbar-box no-print">' +
                    '<div class="toolbar-row">' +
                        '<b>Konfirmasi RS (' + filtered.length + ' item)</b>' +
                        '<button type="button" class="btn btn-sm btn-dark' + (STATE.konfLampiran === 'ringkas' ? ' active' : '') + '" data-lamp="ringkas">Lampiran: Ringkas</button>' +
                        '<button type="button" class="btn btn-sm btn-dark' + (STATE.konfLampiran === 'lengkap' ? ' active' : '') + '" data-lamp="lengkap">Lampiran: Lengkap (0 PII)</button>' +
                        '<button type="button" class="btn btn-sm btn-dark' + (STATE.konfLampiran === 'off' ? ' active' : '') + '" data-lamp="off">Tanpa Lampiran</button>' +
                        '<button type="button" id="btnPrintSheet" class="btn btn-sm btn-success">Cetak / Simpan PDF</button>' +
                        '<button type="button" id="btnShareSelectedKonf" class="btn btn-sm btn-primary">Bagikan Terpilih (' + selCount + ')</button>' +
                    '</div>' +
                    '<div class="toolbar-sub">' +
                        '<button type="button" id="btnToggleShowHl" class="btn btn-sm btn-dark' + (STATE.showHl ? ' active' : '') + '">' + (STATE.showHl ? 'Highlight: Tampil' : 'Highlight: Sembunyi') + '</button>' +
                        '<button type="button" id="btnToggleShowNotes" class="btn btn-sm btn-dark' + (STATE.showNotes ? ' active' : '') + '">' + (STATE.showNotes ? 'Catatan: Tampil' : 'Catatan: Sembunyi') + '</button>' +
                        '<button type="button" id="btnToggleShowSs" class="btn btn-sm btn-dark' + (STATE.showSs ? ' active' : '') + '">' + (STATE.showSs ? 'Gambar SS: Tampil' : 'Gambar SS: Sembunyi') + '</button>' +
                        '<button type="button" id="btnToggleStabiloMode" class="btn btn-sm btn-warn">Mode Stabilo: OFF</button>' +
                        '<span id="hlStatusBadge" class="status-pill" style="background:#0f172a; color:#86efac; border-color:#475569;">Memuat...</span>' +
                        '<button type="button" id="btnClearAllHl" class="btn btn-sm btn-danger">Hapus Semua Highlight</button>' +
                    '</div>' +
                '</div>' +
                '<div class="filter-bar no-print">' +
                    '<input type="search" id="konfSearch" class="form-ctrl search-grow" placeholder="Cari kode KRS / judul / unit tujuan..." value="' + esc(STATE.filters.konfSearch) + '">' +
                    '<select id="konfStatusFilter" class="form-ctrl"><option value="">Semua Status</option>' +
                        ['Butuh Konfirmasi RS', 'Sudah Ditanyakan', 'Terjawab / Diputuskan', 'Selesai Diterapkan'].map((s) =>
                            '<option value="' + esc(s) + '"' + (st === s ? ' selected' : '') + '>' + esc(s) + '</option>'
                        ).join('') +
                    '</select>' +
                    '<button type="button" id="btnSelectAllKonf" class="btn btn-sm btn-outline">Pilih Semua</button>' +
                    '<button type="button" id="btnClearSelKonf" class="btn btn-sm btn-outline">Reset Pilihan</button>' +
                '</div>';

            const cardsHtml = filtered.map((it, i) => buildKonfirmasiCardHtml(it, i, filtered.length, mediaMap, true, false)).join('');
            const lampHtml = hasKrs09 ? buildLampiranKrs09Html(STATE.master.lampiran_krs09, STATE.konfLampiran) : '';

            area.innerHTML = toolbar +
                '<div class="print-sheet">' +
                    '<div class="doc-header"><h2>Daftar Pertanyaan &amp; Konfirmasi Kebijakan RS</h2>' +
                    '<div class="meta-line">Cakupan: <b>' + filtered.length + ' Item</b> &bull; Versi ' + esc(STATE.meta.version || 'v1.0') + ' &bull; Data: ' + esc(STATE.master.meta.data_updated_at || '-') + '</div></div>' +
                    (filtered.length ? cardsHtml + lampHtml : '<p>Tidak ada item yang sesuai filter.</p>') +
                '</div>';

            area.querySelectorAll('[data-lamp]').forEach((b) => {
                b.addEventListener('click', () => {
                    STATE.konfLampiran = b.getAttribute('data-lamp');
                    renderKonfirmasiMenu(area);
                });
            });
            $('btnPrintSheet').addEventListener('click', () => global.print());
            $('btnShareSelectedKonf').addEventListener('click', () => openShareBuilderModal(1));
            $('btnToggleShowSs').addEventListener('click', () => {
                STATE.showSs = !STATE.showSs;
                document.body.classList.toggle('sb-ss-hidden', !STATE.showSs);
                $('btnToggleShowSs').classList.toggle('active', STATE.showSs);
                $('btnToggleShowSs').textContent = STATE.showSs ? 'Gambar SS: Tampil' : 'Gambar SS: Sembunyi';
            });
            $('btnToggleShowHl').addEventListener('click', () => { STATE.showHl = !STATE.showHl; });
            $('btnToggleShowNotes').addEventListener('click', () => { STATE.showNotes = !STATE.showNotes; });

            const sInp = $('konfSearch');
            sInp.addEventListener('input', () => { STATE.filters.konfSearch = sInp.value; renderKonfirmasiMenu(area); const r = $('konfSearch'); if (r) { r.focus(); r.setSelectionRange(r.value.length, r.value.length); } });
            $('konfStatusFilter').addEventListener('change', (e) => { STATE.filters.konfStatus = e.target.value; renderKonfirmasiMenu(area); });
            $('btnSelectAllKonf').addEventListener('click', () => {
                filtered.forEach((it) => STATE.selectedForShare.konfirmasi_rs.add(String(it.kode_konfirmasi).toUpperCase()));
                renderKonfirmasiMenu(area);
            });
            $('btnClearSelKonf').addEventListener('click', () => {
                STATE.selectedForShare.konfirmasi_rs.clear();
                renderKonfirmasiMenu(area);
            });

            bindSelectionCheckboxes(area, 'konfirmasi_rs', () => {
                const btn = $('btnShareSelectedKonf');
                if (btn) btn.textContent = 'Bagikan Terpilih (' + STATE.selectedForShare.konfirmasi_rs.size + ')';
            });
            initHighlighterFor('konfirmasi_rs', false);
        };

        renderInner(buildMediaMap(STATE.mediaVault));
        if (!STATE.mediaVault && STATE.showSs) {
            ensureMediaVault().then((v) => {
                if (STATE.activeMenu === 'konfirmasi_rs') {
                    renderInner(buildMediaMap(v));
                }
            });
        }
    }

    // ---- MENU 2: Temuan DevHub ----
    function buildTemuanCardHtml(it, idx, total, allowCheck) {
        const sc = 'TEM-' + it.id_temuan;
        const isChecked = STATE.selectedForShare.temuan.has(String(it.id_temuan));
        const st = String(it.status_perbaikan || 'Belum');
        const stCls = st === 'Selesai' ? 'badge-ok' : (st === 'Sebagian' ? 'badge-sedang' : 'badge-tinggi');
        return '<div class="portal-doc-card' + (idx < total - 1 ? ' page-after' : '') + (isChecked ? ' selected-share' : '') + '">' +
            '<div class="card-head">' +
                '<div class="card-title-wrap">' +
                    (allowCheck ? '<input type="checkbox" class="share-chk no-print" data-share-id="' + esc(it.id_temuan) + '"' + (isChecked ? ' checked' : '') + '>' : '') +
                    '<div><span class="kode-pill tem">#' + esc(it.id_temuan) + '</span> ' + esc(it.nama_temuan) + '</div>' +
                '</div>' +
                '<div style="display:flex; gap:5px; flex-wrap:wrap;">' +
                    '<span class="badge badge-muted">' + esc(it.asal_bug || '-') + '</span>' +
                    '<span class="badge ' + stCls + '">' + esc(st) + '</span>' +
                '</div>' +
            '</div>' +
            '<table class="detail-grid">' +
                '<tr><td class="detail-lbl">Tanggal &amp; Modul:</td><td>' + esc(it.tanggal_temuan || '-') + ' &bull; <b>' + esc(it.modul_terkait || '-') + '</b> (Prosedur: ' + esc(it.nama_prosedur || '-') + ')</td></tr>' +
                '<tr><td class="detail-lbl">Detail Masalah:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="masalah">' + (it.masalah_html || '') + '</td></tr>' +
                (it.penyebab_html ? '<tr><td class="detail-lbl">Akar Penyebab:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="penyebab">' + it.penyebab_html + '</td></tr>' : '') +
                (it.rencana_html ? '<tr><td class="detail-lbl">Rencana Perbaikan:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="rencana">' + it.rencana_html + '</td></tr>' : '') +
                (it.eksekusi_html ? '<tr><td class="detail-lbl">Hasil Eksekusi:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="eksekusi">' + it.eksekusi_html + '</td></tr>' : '') +
            '</table>' +
            (STATE.role === 'recipient' ? '<div class="comments-slot" data-comments-scope="' + esc(sc) + '" data-comments-module="temuan_permasalahan"></div>' : '') +
        '</div>';
    }

    function renderTemuanMenu(area) {
        const all = STATE.master.temuan || [];
        const q = STATE.filters.temuanSearch.trim().toLowerCase();
        const st = STATE.filters.temuanStatus;
        const filtered = all.filter((it) => {
            if (st && it.status_perbaikan !== st) return false;
            if (q && !(it.id_temuan + ' ' + it.nama_temuan + ' ' + it.modul_terkait + ' ' + (it.detail_masalah || '')).toLowerCase().includes(q)) return false;
            return true;
        });

        area.innerHTML =
            '<div class="toolbar-box no-print">' +
                '<div class="toolbar-row">' +
                    '<b>Temuan DevHub (' + filtered.length + ' dari ' + all.length + ')</b>' +
                    '<button type="button" id="btnPrintSheet" class="btn btn-sm btn-success">Cetak / Simpan PDF</button>' +
                    '<button type="button" id="btnShareSelectedTem" class="btn btn-sm btn-primary">Bagikan Terpilih (' + STATE.selectedForShare.temuan.size + ')</button>' +
                '</div>' +
                '<div class="toolbar-sub">' +
                    '<button type="button" id="btnToggleShowHl" class="btn btn-sm btn-dark' + (STATE.showHl ? ' active' : '') + '">' + (STATE.showHl ? 'Highlight: Tampil' : 'Highlight: Sembunyi') + '</button>' +
                    '<button type="button" id="btnToggleShowNotes" class="btn btn-sm btn-dark' + (STATE.showNotes ? ' active' : '') + '">' + (STATE.showNotes ? 'Catatan: Tampil' : 'Catatan: Sembunyi') + '</button>' +
                    '<button type="button" id="btnToggleStabiloMode" class="btn btn-sm btn-warn">Mode Stabilo: OFF</button>' +
                    '<span id="hlStatusBadge" class="status-pill" style="background:#0f172a; color:#86efac; border-color:#475569;">Memuat...</span>' +
                    '<button type="button" id="btnClearAllHl" class="btn btn-sm btn-danger">Hapus Semua Highlight</button>' +
                '</div>' +
            '</div>' +
            '<div class="filter-bar no-print">' +
                '<input type="search" id="temSearch" class="form-ctrl search-grow" placeholder="Cari ID temuan, judul, modul terkait..." value="' + esc(STATE.filters.temuanSearch) + '">' +
                '<select id="temStatusFilter" class="form-ctrl"><option value="">Semua Status</option>' +
                    ['Belum', 'Sebagian', 'Selesai'].map((s) => '<option value="' + s + '"' + (st === s ? ' selected' : '') + '>' + s + '</option>').join('') +
                '</select>' +
            '</div>' +
            '<div class="print-sheet">' +
                '<div class="doc-header"><h2>Daftar Temuan Permasalahan SIMRS (DevHub)</h2><div class="meta-line">Menampilkan ' + filtered.length + ' item</div></div>' +
                filtered.map((it, i) => buildTemuanCardHtml(it, i, filtered.length, true)).join('') +
            '</div>';

        $('btnPrintSheet').addEventListener('click', () => global.print());
        $('btnShareSelectedTem').addEventListener('click', () => openShareBuilderModal(2));
        $('btnToggleShowHl').addEventListener('click', () => { STATE.showHl = !STATE.showHl; });
        $('btnToggleShowNotes').addEventListener('click', () => { STATE.showNotes = !STATE.showNotes; });
        const inp = $('temSearch');
        inp.addEventListener('input', () => { STATE.filters.temuanSearch = inp.value; renderTemuanMenu(area); const r = $('temSearch'); if (r) { r.focus(); r.setSelectionRange(r.value.length, r.value.length); } });
        $('temStatusFilter').addEventListener('change', (e) => { STATE.filters.temuanStatus = e.target.value; renderTemuanMenu(area); });
        bindSelectionCheckboxes(area, 'temuan', () => {
            $('btnShareSelectedTem').textContent = 'Bagikan Terpilih (' + STATE.selectedForShare.temuan.size + ')';
        });
        initHighlighterFor('temuan_permasalahan', false);
    }

    // ---- MENU 3: Keputusan Perubahan / ADR ----
    function buildKeputusanCardHtml(it, idx, total, allowCheck) {
        const sc = String(it.kode_keputusan || '').toUpperCase();
        const isChecked = STATE.selectedForShare.keputusan.has(sc);
        return '<div class="portal-doc-card' + (idx < total - 1 ? ' page-after' : '') + (isChecked ? ' selected-share' : '') + '">' +
            '<div class="card-head">' +
                '<div class="card-title-wrap">' +
                    (allowCheck ? '<input type="checkbox" class="share-chk no-print" data-share-id="' + esc(sc) + '"' + (isChecked ? ' checked' : '') + '>' : '') +
                    '<div><span class="kode-pill">' + (idx + 1) + '. ' + esc(sc) + '</span> ' + esc(it.judul_keputusan) + '</div>' +
                '</div>' +
                '<div style="display:flex; gap:5px;">' +
                    '<span class="badge badge-info">' + esc(it.jenis_perubahan) + '</span>' +
                    '<span class="badge badge-ok">' + esc(it.status_keputusan) + '</span>' +
                '</div>' +
            '</div>' +
            '<table class="detail-grid">' +
                '<tr><td class="detail-lbl">Tanggal &amp; PIC:</td><td>' + esc(it.tanggal_keputusan) + ' &mdash; <b>' + esc(it.diputuskan_oleh || '-') + '</b> (Modul: ' + esc(it.modul_terkait) + ')</td></tr>' +
                '<tr><td class="detail-lbl">Alasan (WHY):</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="why">' + (it.why_html || '') + '</td></tr>' +
                '<tr><td class="detail-lbl">Tujuan &amp; Dampak:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="tujuan">' + (it.tujuan_html || '') + '</td></tr>' +
                (it.opsi_html ? '<tr><td class="detail-lbl">Opsi Dipertimbangkan:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="opsi">' + it.opsi_html + '</td></tr>' : '') +
            '</table>' +
            (it.bukti_html ? '<div class="bukti-box" data-hl-scope="' + esc(sc) + '" data-hl-section="bukti"><b>Bukti &amp; Referensi:</b>' + it.bukti_html + '</div>' : '') +
            (STATE.role === 'recipient' ? '<div class="comments-slot" data-comments-scope="' + esc(sc) + '" data-comments-module="keputusan_perubahan"></div>' : '') +
        '</div>';
    }

    function renderKeputusanMenu(area) {
        const all = STATE.master.keputusan || [];
        const q = STATE.filters.kepSearch.trim().toLowerCase();
        const filtered = all.filter((it) => !q || (it.kode_keputusan + ' ' + it.judul_keputusan + ' ' + it.modul_terkait).toLowerCase().includes(q));

        area.innerHTML =
            '<div class="toolbar-box no-print">' +
                '<div class="toolbar-row">' +
                    '<b>Log Keputusan ADR (' + filtered.length + ' item)</b>' +
                    '<button type="button" id="btnPrintSheet" class="btn btn-sm btn-success">Cetak / Simpan PDF</button>' +
                    '<button type="button" id="btnShareSelectedKep" class="btn btn-sm btn-primary">Bagikan Terpilih (' + STATE.selectedForShare.keputusan.size + ')</button>' +
                '</div>' +
                '<div class="toolbar-sub">' +
                    '<button type="button" id="btnToggleShowHl" class="btn btn-sm btn-dark' + (STATE.showHl ? ' active' : '') + '">' + (STATE.showHl ? 'Highlight: Tampil' : 'Highlight: Sembunyi') + '</button>' +
                    '<button type="button" id="btnToggleShowNotes" class="btn btn-sm btn-dark' + (STATE.showNotes ? ' active' : '') + '">' + (STATE.showNotes ? 'Catatan: Tampil' : 'Catatan: Sembunyi') + '</button>' +
                    '<button type="button" id="btnToggleStabiloMode" class="btn btn-sm btn-warn">Mode Stabilo: OFF</button>' +
                    '<span id="hlStatusBadge" class="status-pill" style="background:#0f172a; color:#86efac; border-color:#475569;">Memuat...</span>' +
                    '<button type="button" id="btnClearAllHl" class="btn btn-sm btn-danger">Hapus Semua Highlight</button>' +
                '</div>' +
            '</div>' +
            '<div class="filter-bar no-print"><input type="search" id="kepSearch" class="form-ctrl search-grow" placeholder="Cari kode ADR / judul / modul..." value="' + esc(STATE.filters.kepSearch) + '"></div>' +
            '<div class="print-sheet">' +
                '<div class="doc-header"><h2>Log Keputusan &amp; Alasan Perubahan Sistem (WHY / ADR)</h2></div>' +
                filtered.map((it, i) => buildKeputusanCardHtml(it, i, filtered.length, true)).join('') +
            '</div>';

        $('btnPrintSheet').addEventListener('click', () => global.print());
        $('btnShareSelectedKep').addEventListener('click', () => openShareBuilderModal(3));
        $('btnToggleShowHl').addEventListener('click', () => { STATE.showHl = !STATE.showHl; });
        $('btnToggleShowNotes').addEventListener('click', () => { STATE.showNotes = !STATE.showNotes; });
        const inp = $('kepSearch');
        inp.addEventListener('input', () => { STATE.filters.kepSearch = inp.value; renderKeputusanMenu(area); const r = $('kepSearch'); if (r) { r.focus(); r.setSelectionRange(r.value.length, r.value.length); } });
        bindSelectionCheckboxes(area, 'keputusan', () => {
            $('btnShareSelectedKep').textContent = 'Bagikan Terpilih (' + STATE.selectedForShare.keputusan.size + ')';
        });
        initHighlighterFor('keputusan_perubahan', false);
    }

    // ---- MENU 4: Pusat Laporan Audit & Pengujian ----
    function renderLaporanMenu(area) {
        const list = STATE.master.laporan_index || [];
        if (STATE.activeReportPreview) {
            const p = STATE.activeReportPreview;
            area.innerHTML =
                '<div class="panel-card no-print" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">' +
                    '<div><span class="badge badge-info">' + esc(p.id_laporan) + '</span> <b>' + esc(p.judul) + '</b></div>' +
                    '<div style="display:flex; gap:6px;">' +
                        '<button type="button" id="btnPrintIframeRpt" class="btn btn-sm btn-success">Cetak Laporan Ini</button>' +
                        '<button type="button" id="btnBackRptList" class="btn btn-sm btn-outline">Kembali ke Daftar Laporan</button>' +
                    '</div>' +
                '</div>' +
                '<div class="embed-frame-wrap"><iframe id="rptPreviewFrame" class="embed-frame"></iframe></div>';
            $('rptPreviewFrame').srcdoc = p.html;
            $('btnBackRptList').addEventListener('click', () => { STATE.activeReportPreview = null; renderLaporanMenu(area); });
            $('btnPrintIframeRpt').addEventListener('click', () => {
                const fr = $('rptPreviewFrame');
                if (fr && fr.contentWindow) fr.contentWindow.print();
            });
            return;
        }

        const cats = Array.from(new Set(list.map((x) => x.kategori)));
        const q = STATE.filters.lapSearch.trim().toLowerCase();
        const cat = STATE.filters.lapCat;
        const filtered = list.filter((r) => (!cat || r.kategori === cat) && (!q || (r.judul + ' ' + r.kategori + ' ' + r.bundle).toLowerCase().includes(q)));

        area.innerHTML =
            '<div class="toolbar-box no-print"><div class="toolbar-row">' +
                '<b>Pusat Laporan Resmi Audit &amp; Pengujian (' + filtered.length + ' / ' + list.length + ' laporan terenkripsi)</b>' +
                '<button type="button" id="btnShareSelectedLap" class="btn btn-sm btn-primary">Bagikan Terpilih (' + STATE.selectedForShare.laporan.size + ')</button>' +
            '</div></div>' +
            '<div class="filter-bar no-print">' +
                '<input type="search" id="lapSearch" class="form-ctrl search-grow" placeholder="Cari judul laporan / modul..." value="' + esc(STATE.filters.lapSearch) + '">' +
                '<select id="lapCatFilter" class="form-ctrl"><option value="">Semua Kategori (' + cats.length + ')</option>' +
                    cats.map((c) => '<option value="' + esc(c) + '"' + (cat === c ? ' selected' : '') + '>' + esc(c) + '</option>').join('') +
                '</select>' +
            '</div>' +
            '<div class="panel-card"><table class="data-table"><thead><tr>' +
                '<th style="width:32px;">Pilih</th><th style="width:76px;">Kode</th><th>Judul Laporan</th><th>Kategori</th><th style="width:92px;">Tanggal</th><th style="width:70px;">Ukuran</th><th style="width:120px;">Aksi</th>' +
            '</tr></thead><tbody>' +
                filtered.map((r) => {
                    const checked = STATE.selectedForShare.laporan.has(r.id_laporan);
                    return '<tr>' +
                        '<td style="text-align:center;"><input type="checkbox" class="share-chk" data-share-id="' + esc(r.id_laporan) + '"' + (checked ? ' checked' : '') + '></td>' +
                        '<td><b>' + esc(r.id_laporan) + '</b></td>' +
                        '<td>' + esc(r.judul) + '<div style="font-size:11px; color:#64748b;">' + esc(r.nama_file) + '</div></td>' +
                        '<td><span class="badge badge-info">' + esc(r.kategori) + '</span></td>' +
                        '<td>' + esc(r.tanggal || '-') + '</td>' +
                        '<td>' + esc(r.size_kb) + ' KB</td>' +
                        '<td><button type="button" class="btn btn-sm btn-primary" data-open-rpt="' + esc(r.id_laporan) + '">Buka Pratinjau</button></td>' +
                    '</tr>';
                }).join('') +
            '</tbody></table></div>';

        const inp = $('lapSearch');
        inp.addEventListener('input', () => { STATE.filters.lapSearch = inp.value; renderLaporanMenu(area); const r = $('lapSearch'); if (r) { r.focus(); r.setSelectionRange(r.value.length, r.value.length); } });
        $('lapCatFilter').addEventListener('change', (e) => { STATE.filters.lapCat = e.target.value; renderLaporanMenu(area); });
        $('btnShareSelectedLap').addEventListener('click', () => openShareBuilderModal(4));
        bindSelectionCheckboxes(area, 'laporan', () => {
            $('btnShareSelectedLap').textContent = 'Bagikan Terpilih (' + STATE.selectedForShare.laporan.size + ')';
        });
        area.querySelectorAll('[data-open-rpt]').forEach((b) => {
            b.addEventListener('click', () => {
                const rid = b.getAttribute('data-open-rpt');
                const meta = list.find((x) => x.id_laporan === rid);
                if (!meta) return;
                b.disabled = true;
                b.textContent = 'Mendekripsi...';
                global.TestPortalCrypto.decryptEncFile(meta.enc_path, STATE.pin)
                    .then((dec) => {
                        STATE.activeReportPreview = { id_laporan: meta.id_laporan, judul: meta.judul, html: dec.html || '' };
                        renderLaporanMenu(area);
                    })
                    .catch((err) => {
                        b.disabled = false;
                        b.textContent = 'Buka Pratinjau';
                        alert('Gagal mendekripsi laporan: ' + err.message);
                    });
            });
        });
    }

    // ---- MENU 5: Website SAK 3S PPNI ----
    function renderSakMenu(area, sakObj, readOnly) {
        const sak = sakObj || (STATE.master && STATE.master.sak_3s) || {};
        const url = pickBestUrl(sak);
        area.innerHTML =
            '<div class="panel-card no-print" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">' +
                '<div><b>' + esc(sak.title || 'Website SAK 3S PPNI') + '</b><div style="font-size:12px; color:#475569;">' + esc(sak.subtitle || '') + '</div></div>' +
                '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
                    '<a href="' + esc(url) + '" target="_blank" rel="noopener" class="btn btn-sm btn-outline">Buka Layar Penuh</a>' +
                    (!readOnly ? '<button type="button" id="btnShareSak" class="btn btn-sm btn-primary">Bagikan SAK 3S (PIN Kode 5)</button>' : '') +
                '</div>' +
            '</div>' +
            '<div class="embed-frame-wrap"><iframe class="embed-frame" src="' + esc(url) + '" title="SAK 3S PPNI"></iframe></div>';

        const btn = $('btnShareSak');
        if (btn) btn.addEventListener('click', () => openShareBuilderModal(5));
    }

    // ---- MENU 6: Pusat Uji Coba UAT (Extensible) ----
    function renderUatMenu(area, uatListOverride, readOnly) {
        const mods = uatListOverride || (STATE.master && STATE.master.uat_modules) || [];
        const activeMod = mods.find((m) => m.id === STATE.activeUatId) || mods[0] || null;
        const activeUrl = activeMod ? pickBestUrl(activeMod) : '';

        let cardsHtml = '<div class="kpi-grid" style="grid-template-columns:repeat(auto-fill, minmax(280px, 1fr));">';
        mods.forEach((m) => {
            const checked = !readOnly && STATE.selectedForShare.uat.has(m.id);
            const isAct = activeMod && activeMod.id === m.id;
            cardsHtml += '<div class="panel-card" style="margin-bottom:0; border-color:' + (isAct ? '#2563eb' : '#cbd5e1') + '; border-width:' + (isAct ? '2px' : '1px') + ';">' +
                '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">' +
                    '<div style="display:flex; gap:7px; align-items:flex-start;">' +
                        (!readOnly ? '<input type="checkbox" class="share-chk" data-share-id="' + esc(m.id) + '"' + (checked ? ' checked' : '') + '>' : '') +
                        '<div><b>' + esc(m.title) + '</b><div style="font-size:11px; color:#64748b;">' + esc(m.unit) + '</div></div>' +
                    '</div>' +
                    '<span class="badge ' + (m.featured ? 'badge-ok' : 'badge-info') + '">' + esc(m.badge) + '</span>' +
                '</div>' +
                '<p style="font-size:12px; color:#334155; margin:8px 0 10px;">' + esc(m.summary) + '</p>' +
                '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
                    '<button type="button" class="btn btn-sm ' + (isAct ? 'btn-primary' : 'btn-outline') + '" data-open-uat="' + esc(m.id) + '">' + (isAct ? 'Sedang Dibuka' : 'Buka di Sini') + '</button>' +
                    '<a href="' + esc(pickBestUrl(m)) + '" target="_blank" rel="noopener" class="btn btn-sm btn-outline">Tab Baru</a>' +
                '</div></div>';
        });
        cardsHtml += '</div>';

        area.innerHTML =
            (!readOnly ? '<div class="toolbar-box no-print"><div class="toolbar-row">' +
                '<b>Pusat Uji Coba UAT (' + mods.length + ' modul aktif &mdash; Siap Ditambah Modul Baru)</b>' +
                '<button type="button" id="btnShareSelectedUat" class="btn btn-sm btn-primary">Bagikan Terpilih (' + STATE.selectedForShare.uat.size + ') (PIN Kode 6)</button>' +
            '</div></div>' : '') +
            cardsHtml +
            (activeMod
                ? '<div class="panel-card" style="margin-top:14px; padding:10px 14px; display:flex; justify-content:space-between; align-items:center;">' +
                    '<span><b>Tampilan Aktif:</b> ' + esc(activeMod.title) + '</span>' +
                    '<a href="' + esc(activeUrl) + '" target="_blank" rel="noopener" class="btn btn-sm btn-outline">Buka Layar Penuh</a></div>' +
                  '<div class="embed-frame-wrap"><iframe class="embed-frame" src="' + esc(activeUrl) + '" title="' + esc(activeMod.title) + '"></iframe></div>'
                : '');

        area.querySelectorAll('[data-open-uat]').forEach((b) => {
            b.addEventListener('click', () => {
                STATE.activeUatId = b.getAttribute('data-open-uat');
                renderUatMenu(area, uatListOverride, readOnly);
            });
        });
        if (!readOnly) {
            $('btnShareSelectedUat').addEventListener('click', () => openShareBuilderModal(6));
            bindSelectionCheckboxes(area, 'uat', () => {
                $('btnShareSelectedUat').textContent = 'Bagikan Terpilih (' + STATE.selectedForShare.uat.size + ') (PIN Kode 6)';
            });
        }
    }

    // ---- MENU 8: Riwayat & Log Share ----
    function renderLogShareMenu(area) {
        area.innerHTML = '<div class="panel-card">Memuat riwayat distribusi &amp; PIN share...</div>';
        STATE.backend.listShares().then((res) => {
            const shares = (res && res.ok && Array.isArray(res.shares)) ? res.shares : [];
            STATE.sharesList = shares;
            if (!shares.length) {
                area.innerHTML = '<div class="panel-card"><b>Belum ada riwayat share tercatat.</b><p style="color:#475569;">Klik tombol <b>Perpendek &amp; Bagikan WA</b> di kanan atas untuk membuat paket share ber-PIN 6 digit pertama.</p></div>';
                return;
            }
            area.innerHTML =
                '<div class="panel-card"><div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">' +
                    '<b>Total ' + shares.length + ' Paket Share Tercatat</b>' +
                    '<button type="button" id="btnNewShareFromLog" class="btn btn-sm btn-primary">+ Buat Share Baru</button>' +
                '</div><div style="overflow-x:auto;"><table class="data-table"><thead><tr>' +
                    '<th>Waktu</th><th>PIN 6 Digit</th><th>Menu</th><th>Item Terpilih</th><th>Penerima</th><th>Kolaborasi Rapat</th><th>Tautan</th><th>Status</th><th>Aksi</th>' +
                '</tr></thead><tbody>' +
                shares.map((s) => {
                    const pinStr = String(s.share_pin || '------');
                    const pinBreakdown = 'Menu ' + pinStr[0] + ' | ' + pinStr.slice(1, 5) + ' | #' + pinStr[5];
                    const itemsPreview = Array.isArray(s.selected_items)
                        ? s.selected_items.map((x) => (typeof x === 'string' ? x : (x.code || x.id || x.label))).join(', ')
                        : '-';
                    const stCls = s.status === 'aktif' ? 'badge-ok' : 'badge-tinggi';
                    const pCnt = Number(s.participant_count || 0);
                    const aCnt = Number(s.ann_count || 0);
                    return '<tr>' +
                        '<td style="white-space:nowrap;">' + esc(s.created_at || '-') + '</td>' +
                        '<td><b style="font-size:15px; letter-spacing:1.5px;">' + esc(pinStr) + '</b><div style="font-size:10.5px; color:#64748b;">' + esc(pinBreakdown) + '</div></td>' +
                        '<td><span class="badge badge-info">' + esc(s.menu_label) + '</span></td>' +
                        '<td><b>' + esc(s.item_count) + ' item:</b><div style="font-size:11.5px; color:#334155;">' + esc(itemsPreview) + '</div></td>' +
                        '<td>' + esc(s.recipient_label || '-') + '</td>' +
                        '<td style="white-space:nowrap;"><span class="badge ' + (aCnt > 0 ? 'badge-ok' : 'badge-muted') + '">' + pCnt + ' Peserta &bull; ' + aCnt + ' Catatan</span>' +
                            '<div style="margin-top:4px;"><button type="button" class="btn btn-sm btn-primary" data-log-recap="' + esc(s.share_id) + '">Rekap Rapat</button></div></td>' +
                        '<td style="max-width:200px; word-break:break-all; font-size:11px;">' +
                            (s.short_url ? '<b>Pendek:</b> <a href="' + esc(s.short_url) + '" target="_blank">' + esc(s.short_url) + '</a><br>' : '') +
                            '<span style="color:#64748b;">' + esc(s.target_url) + '</span></td>' +
                        '<td><span class="badge ' + stCls + '">' + esc(s.status) + '</span></td>' +
                        '<td style="white-space:nowrap;">' +
                            '<button type="button" class="btn btn-sm btn-success" data-log-wa="' + esc(s.share_id) + '">WA</button> ' +
                            '<a href="' + esc(getPortalBaseUrl(false) + '#share=' + s.share_id) + '" target="_blank" class="btn btn-sm btn-outline">Uji Buka</a> ' +
                            '<button type="button" class="btn btn-sm ' + (s.status === 'aktif' ? 'btn-danger' : 'btn-outline') + '" data-log-toggle="' + esc(s.share_id) + '" data-cur="' + esc(s.status) + '">' + (s.status === 'aktif' ? 'Cabut' : 'Aktifkan') + '</button>' +
                        '</td></tr>';
                }).join('') +
                '</tbody></table></div></div>';

            $('btnNewShareFromLog').addEventListener('click', () => openShareBuilderModal(1));
            area.querySelectorAll('[data-log-recap]').forEach((b) => {
                b.addEventListener('click', () => {
                    const s = STATE.sharesList.find((x) => x.share_id === b.getAttribute('data-log-recap'));
                    if (!s) return;
                    b.disabled = true;
                    b.textContent = 'Memuat...';
                    STATE.backend.listShareAnnotations(s.share_id, true).then((anns) => {
                        renderShareRecapView(area, s, anns || []);
                    });
                });
            });
            area.querySelectorAll('[data-log-wa]').forEach((b) => {
                b.addEventListener('click', () => {
                    const s = STATE.sharesList.find((x) => x.share_id === b.getAttribute('data-log-wa'));
                    if (!s) return;
                    const labels = (s.selected_items || []).map((x) => (typeof x === 'string' ? x : ((x.code ? x.code + ' - ' : '') + (x.label || x.id))));
                    const wa = global.buildWhatsAppShareUrl({
                        menuLabel: s.menu_label,
                        recipient: s.recipient_label,
                        itemLabels: labels,
                        longUrl: s.target_url,
                        shortUrl: s.short_url,
                        pin: s.share_pin
                    });
                    global.open(wa.waUrl, '_blank');
                });
            });
            area.querySelectorAll('[data-log-toggle]').forEach((b) => {
                b.addEventListener('click', () => {
                    const sid = b.getAttribute('data-log-toggle');
                    const cur = b.getAttribute('data-cur');
                    STATE.backend.setShareStatus(sid, cur === 'aktif').then(() => renderLogShareMenu(area));
                });
            });
        });
    }

    // ---- MENU 9: Pengaturan Cloud Sync ----
    function renderSettingsMenu(area) {
        const curUrl = STATE.backend.getEffectiveAppsScriptUrl();
        area.innerHTML =
            '<div class="panel-card">' +
                '<h3 style="margin-top:0;">Mode Backend Saat Ini</h3>' +
                '<div class="alert-info"><b>' + esc(STATE.backend.getModeLabel()) + '</b></div>' +
                '<label style="display:block; font-weight:700; margin-bottom:5px;">URL Web App Google Apps Script (Untuk Stabilo, Catatan, &amp; Share Lintas Perangkat di GitHub Pages):</label>' +
                '<input type="url" id="appsScriptUrlInput" class="form-ctrl" style="width:100%; margin-bottom:10px;" placeholder="https://script.google.com/macros/s/.../exec" value="' + esc(curUrl) + '">' +
                '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
                    '<button type="button" id="btnSaveAppsUrl" class="btn btn-primary">Simpan URL Apps Script</button>' +
                    '<button type="button" id="btnTestShortenLive" class="btn btn-outline">Uji Layanan Penyingkat URL (Public GitHub Target)</button>' +
                '</div>' +
                '<div id="settingsTestOut" style="margin-top:12px;"></div>' +
                '<hr style="margin:18px 0; border:none; border-top:1px solid #e2e8f0;">' +
                '<h4>Cara Pembaruan Data Portal (0% AI)</h4>' +
                '<p style="font-size:13px; color:#334155;">Setiap kali ada pertanyaan baru, temuan DevHub, keputusan ADR, laporan audit, atau modul UAT baru di <code>test_simrs_rdg_uat_registry.json</code>, jalankan perintah ini di terminal:</p>' +
                '<pre style="background:#0f172a; color:#e2e8f0; padding:10px 12px; border-radius:6px; font-size:12px; overflow-x:auto;">C:\\xampp\\php\\php.exe C:\\xampp\\htdocs\\sim-rsj-new\\ai_simrs\\tools\\sync_test_simrs_rdg.php --no-push</pre>' +
            '</div>';

        $('btnSaveAppsUrl').addEventListener('click', () => {
            const val = $('appsScriptUrlInput').value.trim();
            STATE.backend.saveCustomAppsScriptUrl(val);
            $('settingsTestOut').innerHTML = '<div class="alert-info">URL Apps Script disimpan ke browser ini. Untuk permanen lintas semua perangkat, tempel juga ke <code>ai_simrs/tools/.test_simrs_rdg_secret.json</code> lalu jalankan sync.</div>';
        });
        $('btnTestShortenLive').addEventListener('click', () => {
            const out = $('settingsTestOut');
            out.innerHTML = 'Menguji penyingkat URL publik...';
            const testTarget = (STATE.meta && STATE.meta.github_pages_url) || 'https://rakhmatdedigaiasistenngoding-crypto.github.io/test_simrs_rdg/';
            STATE.backend.shortenUrl(testTarget).then((res) => {
                if (res && res.ok) {
                    out.innerHTML = '<div class="alert-info"><b>BERHASIL!</b> Provider: <b>' + esc(res.provider) + '</b> &rarr; <a href="' + esc(res.short_url) + '" target="_blank">' + esc(res.short_url) + '</a></div>';
                } else {
                    out.innerHTML = '<div class="alert-err">Gagal menguji shortener: ' + esc((res && res.error) || '-') + '</div>';
                }
            });
        });
    }

    // ---- MODAL SHARE BUILDER (PIN 6 DIGIT + SELECTIVE ENVELOPE + SHORTENER + WA) ----
    function openShareBuilderModal(defaultMenuCode) {
        const modal = $('shareModal');
        const body = $('shareModalBody');
        const foot = $('shareModalFoot');
        modal.classList.remove('hidden');

        const mapCurMenu = { konfirmasi_rs: 1, temuan: 2, keputusan: 3, laporan: 4, sak_3s: 5, uat: 6 };
        let curMenuCode = defaultMenuCode || mapCurMenu[STATE.activeMenu] || 1;
        let nextPinCache = null;

        const getAvailableItemsForCode = (code) => {
            if (code === 1) {
                return (STATE.master.konfirmasi_rs || []).map((k) => ({
                    cat: 'konfirmasi_rs', id: k.kode_konfirmasi, code: k.kode_konfirmasi,
                    label: k.judul_pertanyaan
                }));
            }
            if (code === 2) {
                return (STATE.master.temuan || []).map((t) => ({
                    cat: 'temuan', id: String(t.id_temuan), code: '#' + t.id_temuan,
                    label: t.nama_temuan
                }));
            }
            if (code === 3) {
                return (STATE.master.keputusan || []).map((a) => ({
                    cat: 'keputusan', id: a.kode_keputusan, code: a.kode_keputusan,
                    label: a.judul_keputusan
                }));
            }
            if (code === 4) {
                return (STATE.master.laporan_index || []).map((r) => ({
                    cat: 'laporan', id: r.id_laporan, code: r.id_laporan,
                    label: r.judul
                }));
            }
            if (code === 5) {
                return [{ cat: 'sak_3s', id: 'sak-3s', code: 'SAK-3S', label: 'Website SAK 3S PPNI (149 Diagnosis SDKI, SLKI, SIKI)' }];
            }
            if (code === 6) {
                return (STATE.master.uat_modules || []).map((u) => ({
                    cat: 'uat', id: u.id, code: u.id, label: u.title
                }));
            }
            // code 7: multi-menu (ambil item yang sudah dicentang atau ringkasan dari tiap kategori)
            const combo = [];
            [1, 2, 3, 4, 6].forEach((mc) => {
                getAvailableItemsForCode(mc).forEach((x) => {
                    combo.push(Object.assign({}, x, { label: '[' + MENU_DEFS[mc].label + '] ' + x.label }));
                });
            });
            return combo;
        };

        const renderStep1 = () => {
            const list = getAvailableItemsForCode(curMenuCode);
            const preChecked = new Set();
            list.forEach((x) => {
                if (x.cat === 'sak_3s') preChecked.add(x.id);
                else if (STATE.selectedForShare[x.cat] && STATE.selectedForShare[x.cat].has(x.id)) preChecked.add(x.id);
            });
            if (preChecked.size === 0 && list.length > 0 && curMenuCode === 6) {
                preChecked.add(list[0].id); // Default CPPT Perawat
            }

            body.innerHTML =
                '<div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:12px;">' +
                    '<div><label style="display:block; font-weight:700; margin-bottom:4px;">1. Pilih Menu yang Dibagikan (Digit 1 PIN):</label>' +
                        '<select id="sbMenuCodeSel" class="form-ctrl" style="width:100%;">' +
                            Object.keys(MENU_DEFS).map((c) => '<option value="' + c + '"' + (Number(c) === curMenuCode ? ' selected' : '') + '>' + c + ' — ' + esc(MENU_DEFS[c].label) + '</option>').join('') +
                        '</select></div>' +
                    '<div><label style="display:block; font-weight:700; margin-bottom:4px;">Pratinjau PIN Otomatis (6 Digit):</label>' +
                        '<div id="sbPinPreview" class="status-pill" style="height:36px; width:100%; justify-content:center; font-size:15px; font-weight:800; letter-spacing:2px;">Menghitung...</div></div>' +
                '</div>' +
                '<div style="margin-bottom:12px;"><label style="display:block; font-weight:700; margin-bottom:4px;">2. Keterangan Penerima / Keperluan Rapat (Opsional):</label>' +
                    '<input type="text" id="sbRecipientInp" class="form-ctrl" style="width:100%;" placeholder="Mis. Ibu Kabid Keperawatan / Instalasi Lab / Penguji CPPT"></div>' +
                '<div style="margin-bottom:12px;">' +
                    '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">' +
                        '<label style="font-weight:700;">3. Pilih Item yang Disertakan (<span id="sbSelCount">0</span> / ' + list.length + '):</label>' +
                        '<div style="display:flex; gap:6px;">' +
                            '<button type="button" id="sbBtnChkAll" class="btn btn-sm btn-outline">Pilih Semua</button>' +
                            '<button type="button" id="sbBtnUnchkAll" class="btn btn-sm btn-outline">Kosongkan</button>' +
                        '</div>' +
                    '</div>' +
                    '<div class="checklist-scroll" id="sbItemChecklist">' +
                        list.map((it) => {
                            const ck = preChecked.has(it.id) ? ' checked' : '';
                            return '<label class="chk-row" style="cursor:pointer;">' +
                                '<input type="checkbox" class="sb-modal-chk" data-cat="' + esc(it.cat) + '" data-id="' + esc(it.id) + '" data-code="' + esc(it.code) + '" data-lbl="' + esc(it.label) + '"' + ck + '> ' +
                                '<span><b>' + esc(it.code) + '</b> &mdash; ' + esc(it.label) + '</span></label>';
                        }).join('') +
                    '</div>' +
                '</div>' +
                (curMenuCode === 1 || curMenuCode === 7
                    ? '<div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:10px; font-size:12.5px; display:flex; flex-direction:column; gap:6px;">' +
                        '<div><b>Opsi Konfirmasi RS:</b> &nbsp; ' +
                        'Lampiran KRS-09: <select id="sbOptLamp" class="form-ctrl" style="padding:3px 6px;"><option value="ringkas">Ringkas</option><option value="lengkap">Lengkap (0 PII)</option><option value="off">Tanpa Lampiran</option></select> &nbsp; ' +
                        '<label><input type="checkbox" id="sbOptSs" checked> Sertakan Gambar SS</label> &nbsp; ' +
                        '<label><input type="checkbox" id="sbOptHl" checked> Sertakan Stabilo &amp; Catatan Pemilik</label></div>' +
                        '<div><label style="font-weight:700; color:#0f766e;"><input type="checkbox" id="sbOptAllowAnn" checked> Izinkan Peserta Rapat Menstabilo &amp; Menambah Catatan / Komentar (Wajib Nama &amp; Unit Kerja)</label></div></div>'
                    : '<div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:10px; font-size:12.5px; display:flex; flex-direction:column; gap:6px;">' +
                        '<div><label><input type="checkbox" id="sbOptHl" checked> Sertakan Stabilo &amp; Catatan Pemilik</label></div>' +
                        '<div><label style="font-weight:700; color:#0f766e;"><input type="checkbox" id="sbOptAllowAnn" checked> Izinkan Peserta Rapat Menstabilo &amp; Menambah Catatan / Komentar (Wajib Nama &amp; Unit Kerja)</label></div></div>');

            foot.innerHTML =
                '<button type="button" id="sbCancelBtn" class="btn btn-outline">Batal</button>' +
                '<button type="button" id="sbGenerateBtn" class="btn btn-primary">Generate PIN 6 Digit &amp; Enkripsi Paket Share</button>';

            const updateCount = () => {
                $('sbSelCount').textContent = body.querySelectorAll('.sb-modal-chk:checked').length;
            };
            updateCount();
            body.querySelectorAll('.sb-modal-chk').forEach((c) => c.addEventListener('change', updateCount));
            $('sbBtnChkAll').addEventListener('click', () => { body.querySelectorAll('.sb-modal-chk').forEach((c) => { c.checked = true; }); updateCount(); });
            $('sbBtnUnchkAll').addEventListener('click', () => { body.querySelectorAll('.sb-modal-chk').forEach((c) => { c.checked = false; }); updateCount(); });
            $('sbMenuCodeSel').addEventListener('change', (e) => { curMenuCode = parseInt(e.target.value, 10); renderStep1(); });
            $('sbCancelBtn').addEventListener('click', closeShareModal);

            STATE.backend.getNextSharePin(curMenuCode).then((pinRes) => {
                nextPinCache = pinRes;
                const el = $('sbPinPreview');
                if (!el) return;
                if (pinRes && pinRes.ok) {
                    el.textContent = pinRes.pin + ' (Menu ' + curMenuCode + ' • Urut #' + pinRes.seq_no + ')';
                } else {
                    el.textContent = (pinRes && pinRes.error) ? pinRes.error : 'Gagal hitung PIN';
                }
            });

            $('sbGenerateBtn').addEventListener('click', () => generateEncryptedShare(curMenuCode, nextPinCache));
        };

        renderStep1();
    }

    function generateEncryptedShare(menuCode, pinInfoCached) {
        const body = $('shareModalBody');
        const foot = $('shareModalFoot');
        const checked = Array.from(body.querySelectorAll('.sb-modal-chk:checked'));
        if (!checked.length) {
            alert('Pilih minimal 1 item untuk dibagikan.');
            return;
        }
        const genBtn = $('sbGenerateBtn');
        genBtn.disabled = true;
        genBtn.textContent = 'Mengenkripsi & Mencatat...';

        const recipient = ($('sbRecipientInp') && $('sbRecipientInp').value.trim()) || '';
        const optLamp = $('sbOptLamp') ? $('sbOptLamp').value : 'off';
        const optSs = $('sbOptSs') ? $('sbOptSs').checked : false;
        const optHl = $('sbOptHl') ? $('sbOptHl').checked : true;
        const optAllowAnn = $('sbOptAllowAnn') ? $('sbOptAllowAnn').checked : true;

        const chosen = checked.map((cb) => ({
            cat: cb.getAttribute('data-cat'),
            id: cb.getAttribute('data-id'),
            code: cb.getAttribute('data-code'),
            label: cb.getAttribute('data-lbl')
        }));

        const buildPayloadPromise = (pinInfo) => {
            const pkg = {
                v: 1,
                menu_code: menuCode,
                menu_key: MENU_DEFS[menuCode].key,
                menu_label: MENU_DEFS[menuCode].label,
                created_at_wib: new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB',
                recipient_label: recipient,
                options: {
                    lampiran: optLamp,
                    include_ss: optSs,
                    include_highlights: optHl,
                    allow_participant_annotations: optAllowAnn
                },
                konfirmasi_rs: [],
                lampiran_krs09: null,
                media_items: {},
                temuan: [],
                keputusan: [],
                reports: [],
                sak_3s: null,
                uat_modules: [],
                highlights: []
            };

            const scopeSet = new Set();
            const konfIds = new Set(chosen.filter((x) => x.cat === 'konfirmasi_rs').map((x) => x.id));
            if (konfIds.size) {
                pkg.konfirmasi_rs = (STATE.master.konfirmasi_rs || []).filter((k) => konfIds.has(k.kode_konfirmasi));
                konfIds.forEach((sc) => scopeSet.add(sc));
                if (konfIds.has('KRS-09') && optLamp !== 'off') {
                    pkg.lampiran_krs09 = STATE.master.lampiran_krs09;
                }
            }
            const temIds = new Set(chosen.filter((x) => x.cat === 'temuan').map((x) => x.id));
            if (temIds.size) {
                pkg.temuan = (STATE.master.temuan || []).filter((t) => temIds.has(String(t.id_temuan)));
                temIds.forEach((id) => scopeSet.add('TEM-' + id));
            }
            const kepIds = new Set(chosen.filter((x) => x.cat === 'keputusan').map((x) => x.id));
            if (kepIds.size) {
                pkg.keputusan = (STATE.master.keputusan || []).filter((a) => kepIds.has(a.kode_keputusan));
                kepIds.forEach((sc) => scopeSet.add(sc));
            }
            const rptIds = new Set(chosen.filter((x) => x.cat === 'laporan').map((x) => x.id));
            const uatIds = new Set(chosen.filter((x) => x.cat === 'uat').map((x) => x.id));
            if (uatIds.size) {
                pkg.uat_modules = (STATE.master.uat_modules || []).filter((u) => uatIds.has(u.id));
            }
            if (chosen.some((x) => x.cat === 'sak_3s')) {
                pkg.sak_3s = STATE.master.sak_3s;
            }
            if (optHl) {
                pkg.highlights = STATE.highlights.filter((h) => scopeSet.has(String(h.scope_code)));
            }

            const tasks = [];
            if (optSs && konfIds.size) {
                tasks.push(ensureMediaVault().then((mv) => {
                    const meta = STATE.master.media_meta || {};
                    konfIds.forEach((sc) => {
                        (meta[sc] || []).forEach((m) => {
                            if (mv.items && mv.items[m.id_media]) {
                                pkg.media_items[m.id_media] = mv.items[m.id_media];
                            }
                        });
                    });
                }));
            }
            if (rptIds.size) {
                const metas = (STATE.master.laporan_index || []).filter((r) => rptIds.has(r.id_laporan));
                metas.forEach((rm) => {
                    tasks.push(global.TestPortalCrypto.decryptEncFile(rm.enc_path, STATE.pin).then((dec) => {
                        pkg.reports.push({ id_laporan: rm.id_laporan, judul: rm.judul, kategori: rm.kategori, tanggal: rm.tanggal, html: dec.html || '' });
                    }));
                });
            }

            return Promise.all(tasks).then(() => pkg);
        };

        STATE.backend.getNextSharePin(menuCode).then((pinInfo) => {
            if (!pinInfo || !pinInfo.ok) {
                throw new Error((pinInfo && pinInfo.error) || 'Gagal menghasilkan PIN 6 digit.');
            }
            return buildPayloadPromise(pinInfo).then((pkg) => {
                return global.TestPortalCrypto.encryptJsonToEnvelope(pkg, pinInfo.pin, {
                    share_id: pinInfo.share_id,
                    menu_code: menuCode
                }).then((env) => {
                    const localTargetUrl = getPortalBaseUrl(false) + '#share=' + pinInfo.share_id;
                    const onlineTargetUrl = getPortalBaseUrl(true) + '#share=' + pinInfo.share_id;
                    const saveReq = {
                        share_id: pinInfo.share_id,
                        share_pin: pinInfo.pin,
                        menu_code: menuCode,
                        menu_key: MENU_DEFS[menuCode].key,
                        menu_label: MENU_DEFS[menuCode].label,
                        share_date: pinInfo.share_date,
                        seq_no: pinInfo.seq_no,
                        recipient_label: recipient,
                        selected_items: chosen,
                        item_count: chosen.length,
                        share_options: pkg.options,
                        target_url: localTargetUrl,
                        short_url: '',
                        encrypted_envelope: JSON.stringify(env)
                    };
                    return STATE.backend.createShare(saveReq).then((saveRes) => {
                        if (!saveRes || !saveRes.ok) {
                            throw new Error((saveRes && saveRes.error) || 'Gagal menyimpan paket share.');
                        }
                        renderShareResultStep(pinInfo, saveReq, localTargetUrl, onlineTargetUrl, chosen);
                    });
                });
            });
        }).catch((err) => {
            genBtn.disabled = false;
            genBtn.textContent = 'Generate PIN 6 Digit & Enkripsi Paket Share';
            alert(err.message || String(err));
        });
    }

    function renderShareResultStep(pinInfo, saveReq, localTargetUrl, onlineTargetUrl, chosen) {
        const body = $('shareModalBody');
        const foot = $('shareModalFoot');
        let useOnlineForShare = !isLocalEnv();
        let currentShortUrl = '';

        const draw = () => {
            const activeUrl = useOnlineForShare ? onlineTargetUrl : localTargetUrl;
            const labels = chosen.map((x) => (x.code ? x.code + ' - ' : '') + x.label);
            const waObj = global.buildWhatsAppShareUrl({
                menuLabel: saveReq.menu_label,
                recipient: saveReq.recipient_label,
                itemLabels: labels,
                longUrl: activeUrl,
                shortUrl: currentShortUrl,
                pin: pinInfo.pin
            });

            body.innerHTML =
                '<div style="text-align:center; padding:10px 0 14px;">' +
                    '<div style="font-size:12px; color:#166534; font-weight:700;">PAKET SHARE TERENKRIPSI &amp; TERCATAT DI LOG</div>' +
                    '<div class="pin-hero">' + esc(pinInfo.pin) + '</div>' +
                    '<div style="font-size:12px; color:#475569;">Digit 1: Menu ' + esc(pinInfo.menu_code) + ' &bull; Digit 2-5: ' + esc(pinInfo.pin.slice(1, 5)) + ' &bull; Digit 6: Urutan #' + esc(pinInfo.seq_no) + '</div>' +
                '</div>' +
                '<div class="panel-card" style="background:#f8fafc; margin-bottom:12px;">' +
                    '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">' +
                        '<b>Tautan Paket Share:</b>' +
                        '<label style="font-size:12px; cursor:pointer;"><input type="checkbox" id="chkUseOnlineUrl"' + (useOnlineForShare ? ' checked' : '') + '> Gunakan URL GitHub Pages (untuk uji Penyingkat URL / Share Publik)</label>' +
                    '</div>' +
                    '<input type="text" id="srTargetUrl" class="form-ctrl" style="width:100%; font-size:12px; margin-bottom:8px;" readonly value="' + esc(activeUrl) + '">' +
                    '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
                        '<button type="button" id="btnRunShortener" class="btn btn-sm btn-primary">Perpendek URL (TinyURL / da.gd)</button>' +
                        '<span id="srShortStatus" style="font-size:12px; color:#475569;">' + (currentShortUrl ? ('Link Pendek: <b>' + esc(currentShortUrl) + '</b>') : 'Belum dipendekkan') + '</span>' +
                    '</div>' +
                '</div>' +
                '<label style="display:block; font-weight:700; margin-bottom:4px;">Pratinjau Pesan WhatsApp:</label>' +
                '<textarea id="srWaPreview" class="form-ctrl" rows="6" style="width:100%; font-size:12px;" readonly>' + esc(waObj.message) + '</textarea>';

            foot.innerHTML =
                '<a href="' + esc(localTargetUrl) + '" target="_blank" class="btn btn-outline">Uji Buka Paket</a>' +
                '<button type="button" id="btnCopyWaMsg" class="btn btn-outline">Salin Pesan + PIN</button>' +
                '<a href="' + esc(waObj.waUrl) + '" target="_blank" rel="noopener" class="btn btn-success">Bagikan ke WhatsApp</a>' +
                '<button type="button" id="btnDoneShare" class="btn btn-primary">Selesai</button>';

            $('chkUseOnlineUrl').addEventListener('change', (e) => {
                useOnlineForShare = e.target.checked;
                currentShortUrl = '';
                draw();
            });
            $('btnRunShortener').addEventListener('click', () => {
                const st = $('srShortStatus');
                st.textContent = 'Memendekkan URL...';
                STATE.backend.shortenUrl(activeUrl).then((r) => {
                    if (r && r.ok && r.short_url) {
                        currentShortUrl = r.short_url;
                        STATE.backend.updateShareShortUrl(pinInfo.share_id, r.short_url);
                        draw();
                    } else {
                        st.innerHTML = '<span style="color:#b91c1c;">' + esc((r && r.error) || 'Gagal memendekkan URL') + '</span>';
                    }
                });
            });
            $('btnCopyWaMsg').addEventListener('click', () => {
                navigator.clipboard.writeText(waObj.message).then(() => {
                    $('btnCopyWaMsg').textContent = 'Tersalin!';
                });
            });
            $('btnDoneShare').addEventListener('click', closeShareModal);
        };
        draw();
    }

    function closeShareModal() {
        $('shareModal').classList.add('hidden');
        if (STATE.activeMenu === 'log_share') {
            renderLogShareMenu($('contentArea'));
        }
    }

    // ---- REKAP HASIL RAPAT PESERTA SHARE (OWNER VIEW) ----
    function renderShareRecapView(area, shareObj, anns) {
        destroyHighlighter();
        $('pageTitle').textContent = 'Rekap Catatan Rapat — ' + shareObj.share_id;
        $('pageSubtitle').textContent = shareObj.menu_label + ' • PIN ' + shareObj.share_pin + ' • Dibagikan ' + (shareObj.created_at || '-');

        const participants = new Map();
        const byScope = new Map();
        const textLines = [
            'REKAP CATATAN RAPAT — ' + shareObj.share_id + ' (' + shareObj.menu_label + ')',
            'Waktu Share: ' + (shareObj.created_at || '-') + (shareObj.recipient_label ? ' | Penerima: ' + shareObj.recipient_label : ''),
            ''
        ];

        (anns || []).forEach((a) => {
            const pKey = (a.participant_name || '-') + ' (' + (a.participant_unit || '-') + ')';
            if (!participants.has(pKey)) participants.set(pKey, { hl: 0, note: 0, comment: 0 });
            const stat = participants.get(pKey);
            if (a.ann_type === 'comment') {
                stat.comment++;
            } else {
                stat.hl++;
                if (a.note_text) stat.note++;
            }
            const sc = String(a.scope_code || 'UMUM');
            if (!byScope.has(sc)) byScope.set(sc, []);
            byScope.get(sc).push(a);
        });

        let partRowsHtml = '';
        participants.forEach((st, pKey) => {
            partRowsHtml += '<tr><td><b>' + esc(pKey) + '</b></td><td>' + st.hl + '</td><td>' + st.note + '</td><td>' + st.comment + '</td></tr>';
        });

        let scopeHtml = '';
        byScope.forEach((list, sc) => {
            textLines.push('[' + sc + ']');
            scopeHtml += '<div class="portal-doc-card"><div class="card-head"><div><span class="kode-pill krs">' + esc(sc) + '</span> <b>' + list.length + ' Catatan / Stabilo</b></div></div>';
            list.forEach((a) => {
                const who = (a.participant_name || '-') + ' (' + (a.participant_unit || '-') + ')';
                const kind = a.ann_type === 'comment' ? 'Komentar' : ('Stabilo ' + (a.color || 'yellow'));
                const excerpt = a.exact_text ? ('"' + a.exact_text + '"') : '';
                const bodyTxt = a.note_text ? a.note_text : '(Tanpa teks catatan tambahan)';
                textLines.push('- [' + who + ' | ' + kind + '] ' + (excerpt ? excerpt + ' -> ' : '') + bodyTxt);
                scopeHtml += '<div class="comment-item">' +
                    '<div class="comment-meta"><span><span class="comment-author-pill">' + esc(who) + '</span> &bull; <span class="badge badge-info">' + esc(kind) + '</span></span>' +
                    '<span>' + esc(a.created_at || '') + '</span></div>' +
                    (excerpt ? '<div style="font-size:12px; font-style:italic; color:#475569; margin-bottom:3px;">Teks diblok: ' + esc(excerpt) + '</div>' : '') +
                    '<div class="comment-body">' + esc(bodyTxt) + '</div></div>';
            });
            textLines.push('');
            scopeHtml += '</div>';
        });

        const plainSummary = textLines.join('\n');
        area.innerHTML =
            '<div class="toolbar-box no-print"><div class="toolbar-row">' +
                '<b>Rekap Masukan &amp; Catatan Rapat (' + (anns ? anns.length : 0) + ' entri dari ' + participants.size + ' peserta)</b>' +
                '<button type="button" id="btnRecapCopyTxt" class="btn btn-sm btn-outline">Salin Ringkasan Teks</button>' +
                '<button type="button" id="btnRecapPrint" class="btn btn-sm btn-success">Cetak Rekap PDF</button>' +
                '<button type="button" id="btnRecapBack" class="btn btn-sm btn-warn">Kembali ke Log Share</button>' +
            '</div></div>' +
            '<div class="print-sheet">' +
                '<div class="doc-header"><h2>Rekap Catatan &amp; Stabilo Peserta Rapat &mdash; ' + esc(shareObj.share_id) + '</h2>' +
                '<div class="meta-line">Menu: <b>' + esc(shareObj.menu_label) + '</b> &bull; PIN: <b>' + esc(shareObj.share_pin) + '</b> &bull; Keterangan: ' + esc(shareObj.recipient_label || '-') + '</div></div>' +
                (participants.size > 0
                    ? '<h3>Partisipasi Peserta (' + participants.size + ')</h3><table class="data-table" style="margin-bottom:16px;"><thead><tr><th>Nama &amp; Unit Kerja</th><th>Stabilo</th><th>Catatan Stabilo</th><th>Komentar</th></tr></thead><tbody>' + partRowsHtml + '</tbody></table>' + scopeHtml
                    : '<p>Belum ada stabilo maupun komentar yang ditambahkan oleh peserta pada paket share ini.</p>') +
            '</div>';

        $('btnRecapBack').addEventListener('click', () => renderLogShareMenu(area));
        $('btnRecapPrint').addEventListener('click', () => global.print());
        $('btnRecapCopyTxt').addEventListener('click', () => {
            navigator.clipboard.writeText(plainSummary).then(() => {
                $('btnRecapCopyTxt').textContent = 'Ringkasan Tersalin!';
            });
        });
    }

    // ---- VIEW PENERIMA TERBATAS KOLABORATIF (RECIPIENT MODE) ----
    function renderCommentSlots(area, shareId, allowAnn) {
        const myUid = (STATE.participant && STATE.participant.client_uid) || '';
        const comments = (STATE.shareAnnotations || []).filter((a) => a.ann_type === 'comment');

        area.querySelectorAll('.comments-slot[data-comments-scope]').forEach((slot) => {
            const sc = slot.getAttribute('data-comments-scope');
            const modKey = slot.getAttribute('data-comments-module') || 'konfirmasi_rs';
            const list = comments.filter((c) => String(c.scope_code) === String(sc));

            let html = '<div class="comments-panel">' +
                '<div class="comments-title">Komentar &amp; Masukan Rapat (' + list.length + ')</div>';
            if (!list.length) {
                html += '<div style="font-size:12px; color:#64748b; margin-bottom:4px;">Belum ada komentar peserta pada item ini.</div>';
            } else {
                list.forEach((c) => {
                    const who = c.author_label || ((c.participant_name || '-') + ' (' + (c.participant_unit || '-') + ')');
                    const isMine = (c.client_uid && c.client_uid === myUid);
                    html += '<div class="comment-item">' +
                        '<div class="comment-meta">' +
                            '<span><span class="comment-author-pill">' + esc(who) + '</span> &bull; ' + esc(c.created_at || '') + '</span>' +
                            (isMine ? '<button type="button" class="btn btn-sm btn-outline comment-del-btn no-print" data-del-comment="' + esc(c.ann_uid || c.id_highlight) + '" style="padding:2px 7px; font-size:11px;">Hapus</button>' : '') +
                        '</div>' +
                        '<div class="comment-body">' + esc(c.note_text || '') + '</div>' +
                    '</div>';
                });
            }
            if (allowAnn) {
                html += '<div class="comment-form no-print">' +
                    '<textarea rows="2" maxlength="2000" class="comment-input" placeholder="Tulis komentar, tanggapan, atau keputusan unit Anda (' + esc(STATE.participant.name) + ' - ' + esc(STATE.participant.unit) + ')..."></textarea>' +
                    '<button type="button" class="btn btn-sm btn-primary btn-send-comment">Kirim</button>' +
                '</div>';
            }
            html += '</div>';
            slot.innerHTML = html;

            const btnSend = slot.querySelector('.btn-send-comment');
            const txtInp = slot.querySelector('.comment-input');
            if (btnSend && txtInp) {
                btnSend.addEventListener('click', () => {
                    const val = txtInp.value.trim();
                    if (!val) return;
                    btnSend.disabled = true;
                    btnSend.textContent = 'Menyimpan...';
                    STATE.backend.saveShareAnnotation({
                        share_id: shareId,
                        ann_type: 'comment',
                        module_key: modKey,
                        scope_code: sc,
                        section_key: 'comment',
                        exact_text: '',
                        note_text: val,
                        participant_name: STATE.participant.name,
                        participant_unit: STATE.participant.unit,
                        client_uid: STATE.participant.client_uid
                    }).then((res) => {
                        if (res && res.status === 'success') {
                            STATE.shareAnnotations.push({
                                ann_uid: res.id_highlight,
                                id_highlight: res.id_highlight,
                                share_id: shareId,
                                ann_type: 'comment',
                                module_key: modKey,
                                scope_code: sc,
                                participant_name: STATE.participant.name,
                                participant_unit: STATE.participant.unit,
                                author_label: res.author_label || (STATE.participant.name + ' (' + STATE.participant.unit + ')'),
                                client_uid: STATE.participant.client_uid,
                                note_text: val,
                                created_at: res.created_at || 'Baru saja'
                            });
                            renderCommentSlots(area, shareId, allowAnn);
                        } else {
                            btnSend.disabled = false;
                            btnSend.textContent = 'Kirim';
                            alert((res && res.message) || 'Gagal menyimpan komentar.');
                        }
                    }).catch(() => {
                        btnSend.disabled = false;
                        btnSend.textContent = 'Kirim';
                        alert('Koneksi gagal saat menyimpan komentar.');
                    });
                });
            }

            slot.querySelectorAll('[data-del-comment]').forEach((db) => {
                db.addEventListener('click', () => {
                    const uid = db.getAttribute('data-del-comment');
                    if (!confirm('Hapus komentar Anda ini?')) return;
                    STATE.backend.deleteShareAnnotation(shareId, uid, STATE.participant.client_uid, false).then((res) => {
                        if (res && res.status === 'success') {
                            STATE.shareAnnotations = STATE.shareAnnotations.filter((a) => String(a.ann_uid || a.id_highlight) !== String(uid));
                            renderCommentSlots(area, shareId, allowAnn);
                        }
                    });
                });
            });
        });
    }

    function openIdentitySwitchPrompt() {
        const modal = $('shareModal');
        const body = $('shareModalBody');
        const foot = $('shareModalFoot');
        modal.classList.remove('hidden');
        body.innerHTML =
            '<div style="margin-bottom:10px;"><label style="display:block; font-weight:700; margin-bottom:4px;">Nama Lengkap / Panggilan:</label>' +
            '<input type="text" id="swPartName" class="form-ctrl" style="width:100%;" value="' + esc(STATE.participant.name) + '"></div>' +
            '<div><label style="display:block; font-weight:700; margin-bottom:4px;">Bagian / Unit Kerja:</label>' +
            '<input type="text" id="swPartUnit" class="form-ctrl" style="width:100%;" list="unitSuggestions" value="' + esc(STATE.participant.unit) + '"></div>';
        foot.innerHTML =
            '<button type="button" id="swCancel" class="btn btn-outline">Batal</button>' +
            '<button type="button" id="swSave" class="btn btn-primary">Simpan Identitas</button>';
        $('swCancel').addEventListener('click', closeShareModal);
        $('swSave').addEventListener('click', () => {
            const nm = $('swPartName').value.trim();
            const un = $('swPartUnit').value.trim();
            if (!nm || !un) { alert('Nama dan Bagian/Unit Kerja wajib diisi.'); return; }
            STATE.participant = global.PortalIdentity.saveParticipant(nm, un);
            $('topSyncPill').textContent = 'Peserta: ' + nm + ' (' + un + ') • ' + esc(STATE.shareRow.share_id || '');
            closeShareModal();
            loadAndRenderRecipient(STATE.shareRow, STATE.sharePkg);
        });
    }

    function renderRecipientView(shareRow, pkg) {
        destroyHighlighter();
        const area = $('contentArea');
        const mc = Number(pkg.menu_code || 1);
        const allowAnn = !(pkg.options && pkg.options.allow_participant_annotations === false);
        $('pageTitle').textContent = pkg.menu_label || 'Dokumen Terbagi';
        $('pageSubtitle').textContent = 'Paket Rapat (' + esc(shareRow.share_id) + ') • Dibuat: ' + esc(pkg.created_at_wib || shareRow.created_at || '-');

        if (mc === 5 && pkg.sak_3s) {
            renderSakMenu(area, pkg.sak_3s, true);
            const panel = document.createElement('div');
            panel.innerHTML = '<div class="comments-slot" data-comments-scope="SAK-3S" data-comments-module="sak_3s"></div>';
            area.insertBefore(panel, area.firstChild);
            renderCommentSlots(area, shareRow.share_id, allowAnn);
            return;
        }
        if (mc === 6 && pkg.uat_modules && pkg.uat_modules.length) {
            STATE.activeUatId = (pkg.uat_modules[0] && pkg.uat_modules[0].id) || '';
            renderUatMenu(area, pkg.uat_modules, true);
            const panel = document.createElement('div');
            panel.innerHTML = '<div class="comments-slot" data-comments-scope="' + esc(STATE.activeUatId || 'UAT') + '" data-comments-module="uat"></div>';
            area.appendChild(panel);
            renderCommentSlots(area, shareRow.share_id, allowAnn);
            return;
        }

        const hasPrintDocs = (pkg.konfirmasi_rs && pkg.konfirmasi_rs.length) || (pkg.temuan && pkg.temuan.length) || (pkg.keputusan && pkg.keputusan.length);
        let html = '<div class="toolbar-box no-print">' +
            '<div class="toolbar-row" style="justify-content:space-between;">' +
                '<div><b>Peserta Rapat: ' + esc(STATE.participant.name) + ' (' + esc(STATE.participant.unit) + ')</b>' +
                (pkg.recipient_label ? ' <span style="color:#cbd5e1;">&bull; Tujuan: ' + esc(pkg.recipient_label) + '</span>' : '') + '</div>' +
                '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
                    '<button type="button" id="btnSwitchIdentity" class="btn btn-sm btn-outline">Ganti Identitas</button>' +
                    '<button type="button" id="btnRefreshRecNotes" class="btn btn-sm btn-outline">Muat Ulang Catatan</button>' +
                    '<button type="button" id="btnRecPrint" class="btn btn-sm btn-success">Cetak / Simpan PDF</button>' +
                '</div>' +
            '</div>';

        if (hasPrintDocs) {
            html += '<div class="toolbar-sub">' +
                '<button type="button" id="btnToggleShowHl" class="btn btn-sm btn-dark' + (STATE.showHl ? ' active' : '') + '">' + (STATE.showHl ? 'Highlight: Tampil' : 'Highlight: Sembunyi') + '</button>' +
                '<button type="button" id="btnToggleShowNotes" class="btn btn-sm btn-dark' + (STATE.showNotes ? ' active' : '') + '">' + (STATE.showNotes ? 'Catatan: Tampil' : 'Catatan: Sembunyi') + '</button>' +
                '<button type="button" id="btnToggleOtherHl" class="btn btn-sm btn-dark' + (STATE.showOtherHl ? ' active' : '') + '">' + (STATE.showOtherHl ? 'Peserta Lain: Tampil' : 'Peserta Lain: Sembunyi') + '</button>' +
                (allowAnn
                    ? '<button type="button" id="btnToggleStabiloMode" class="btn btn-sm btn-warn">Mode Stabilo: OFF</button>' +
                      '<span id="hlStatusBadge" class="status-pill" style="background:#0f172a; color:#86efac; border-color:#475569;">Siap</span>' +
                      '<button type="button" id="btnClearAllHl" class="btn btn-sm btn-danger">Hapus Stabilo Saya</button>'
                    : '<span class="status-pill">Mode Baca Saja</span>') +
            '</div>';
        }
        html += '</div>';

        if (hasPrintDocs) {
            const mediaByScope = {};
            Object.values(pkg.media_items || {}).forEach((m) => {
                if (!mediaByScope[m.scope_code]) mediaByScope[m.scope_code] = [];
                mediaByScope[m.scope_code].push(m);
            });
            html += '<div class="print-sheet"><div class="doc-header"><h2>' + esc(pkg.menu_label) + '</h2>' +
                '<div class="meta-line">ID Paket: <b>' + esc(shareRow.share_id) + '</b> &bull; Dibuat: ' + esc(pkg.created_at_wib || '-') +
                ' &bull; Dibuka oleh: <b>' + esc(STATE.participant.name + ' (' + STATE.participant.unit + ')') + '</b></div></div>';
            if (pkg.konfirmasi_rs && pkg.konfirmasi_rs.length) {
                html += pkg.konfirmasi_rs.map((it, i) => buildKonfirmasiCardHtml(it, i, pkg.konfirmasi_rs.length, mediaByScope, false, true)).join('');
                if (pkg.lampiran_krs09) {
                    html += buildLampiranKrs09Html(pkg.lampiran_krs09, (pkg.options && pkg.options.lampiran) || 'ringkas');
                }
            }
            if (pkg.temuan && pkg.temuan.length) {
                html += pkg.temuan.map((it, i) => buildTemuanCardHtml(it, i, pkg.temuan.length, false)).join('');
            }
            if (pkg.keputusan && pkg.keputusan.length) {
                html += pkg.keputusan.map((it, i) => buildKeputusanCardHtml(it, i, pkg.keputusan.length, false)).join('');
            }
            html += '</div>';
        }

        if (pkg.reports && pkg.reports.length) {
            html += '<div class="panel-card no-print"><h3>Laporan Audit Terlampir (' + pkg.reports.length + ')</h3><div style="display:flex; gap:6px; flex-wrap:wrap;">' +
                pkg.reports.map((r, idx) => '<button type="button" class="btn btn-sm btn-primary" data-rec-rpt="' + idx + '">' + esc(r.id_laporan + ': ' + r.judul) + '</button>').join('') +
                '</div></div><div class="embed-frame-wrap"><iframe id="recRptFrame" class="embed-frame"></iframe></div>' +
                '<div class="comments-slot" data-comments-scope="' + esc(pkg.reports[0].id_laporan) + '" data-comments-module="laporan"></div>';
        }
        if (pkg.sak_3s && mc === 7) {
            html += '<div class="panel-card"><b>Referensi Website SAK 3S:</b> <a href="' + esc(pickBestUrl(pkg.sak_3s)) + '" target="_blank">' + esc(pickBestUrl(pkg.sak_3s)) + '</a></div>';
        }
        if (pkg.uat_modules && pkg.uat_modules.length && mc === 7) {
            html += '<div class="panel-card"><b>Modul Uji Coba UAT:</b><ul>' +
                pkg.uat_modules.map((u) => '<li><b>' + esc(u.title) + ':</b> <a href="' + esc(pickBestUrl(u)) + '" target="_blank">' + esc(pickBestUrl(u)) + '</a></li>').join('') + '</ul></div>';
        }

        area.innerHTML = html;

        $('btnRecPrint').addEventListener('click', () => global.print());
        $('btnSwitchIdentity').addEventListener('click', openIdentitySwitchPrompt);
        $('btnRefreshRecNotes').addEventListener('click', () => loadAndRenderRecipient(shareRow, pkg));

        if (pkg.reports && pkg.reports.length) {
            $('recRptFrame').srcdoc = pkg.reports[0].html || '';
            area.querySelectorAll('[data-rec-rpt]').forEach((b) => {
                b.addEventListener('click', () => {
                    const idx = parseInt(b.getAttribute('data-rec-rpt'), 10);
                    const r = pkg.reports[idx];
                    if (r) {
                        $('recRptFrame').srcdoc = r.html || '';
                        const cs = area.querySelector('.comments-slot[data-comments-module="laporan"]');
                        if (cs) {
                            cs.setAttribute('data-comments-scope', r.id_laporan);
                            renderCommentSlots(area, shareRow.share_id, allowAnn);
                        }
                    }
                });
            });
        }

        renderCommentSlots(area, shareRow.share_id, allowAnn);

        if (hasPrintDocs) {
            const modKey = (pkg.konfirmasi_rs && pkg.konfirmasi_rs.length) ? 'konfirmasi_rs' : ((pkg.temuan && pkg.temuan.length) ? 'temuan_permasalahan' : 'keputusan_perubahan');
            if ($('btnToggleShowHl')) $('btnToggleShowHl').addEventListener('click', () => { STATE.showHl = !STATE.showHl; });
            if ($('btnToggleShowNotes')) $('btnToggleShowNotes').addEventListener('click', () => { STATE.showNotes = !STATE.showNotes; });
            if ($('btnToggleOtherHl')) $('btnToggleOtherHl').addEventListener('click', () => { STATE.showOtherHl = !STATE.showOtherHl; });
            initHighlighterFor(modKey, !allowAnn, true, allowAnn ? {
                authorName: STATE.participant.name,
                authorUnit: STATE.participant.unit,
                storageAdapter: STATE.backend.createShareHighlighterAdapter(shareRow.share_id, STATE.participant)
            } : {});
        }
    }

    global.addEventListener('DOMContentLoaded', boot);
})(window);
