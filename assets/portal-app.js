/**
 * Portal Terpadu `test_simrs_rdg` — Engine SPA Client-Side (0 PII, AES-256-GCM, 7 Menu + Share Builder)
 */
(function (global) {
    'use strict';

    const MENU_DEFS = {
        1: { code: 1, key: 'konfirmasi_rs', label: 'Daftar Konfirmasi RS (Pertanyaan)', badge: '1' },
        2: { code: 2, key: 'temuan',        label: 'Temuan Permasalahan DevHub', badge: '2' },
        3: { code: 3, key: 'keputusan',     label: 'Progres Kerja & Keputusan (ADR)', badge: '3' },
        4: { code: 4, key: 'laporan',       label: 'Pusat Laporan Audit & Pengujian', badge: '4' },
        5: { code: 5, key: 'sak_3s',        label: 'Website SAK 3S PPNI', badge: '5' },
        6: { code: 6, key: 'uat',           label: 'Portal SATUSEHAT & UAT', badge: '6' },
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
        showSelfHl: true,
        showNotes: true,
        showOtherHl: true,
        showSs: true,
        showLampiran: true,
        showPenjelasan: true,
        audienceMode: 'all', // 'all' | 'nonteknis' | 'teknis'
        konfLampiran: 'ringkas', // 'off' | 'ringkas' | 'lengkap'
        selectedForShare: {
            konfirmasi_rs: new Set(),
            temuan: new Set(),
            progres: new Set(),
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
            kepTab: 'all',
            lapSearch: '',
            lapCat: '',
            mbSearch: '',
            mbCat: ''
        },
        activeReportPreview: null,
        activeUatId: 'simrs-satusehat',
        sharesList: [],
        satusehatPolicy: null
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

    function parsePkgHashOrQuery() {
        const hash = String(global.location.hash || '');
        const mHash = hash.match(/pkg=([A-Za-z0-9_-]+)/i);
        if (mHash) return mHash[1];
        try {
            const u = new URL(global.location.href);
            const q = u.searchParams.get('pkg');
            if (q) return q.trim();
        } catch (e) {}
        return '';
    }

    function hashShortId(str) {
        let h1 = 0x811c9dc5;
        let h2 = 0x9e3779b9;
        const s = String(str || '');
        for (let i = 0; i < s.length; i++) {
            const c = s.charCodeAt(i);
            h1 ^= c;
            h1 = Math.imul(h1, 0x01000193) >>> 0;
            h2 ^= (c + ((i + 1) * 17));
            h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
        }
        return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(4, '0')).toUpperCase().slice(0, 10);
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

    function isTrustedChildOrigin(org) {
        if (!org || org === 'null') return false;
        if (org === global.location.origin) return true;
        if (org === 'https://rakhmatdedigaiasistenngoding-crypto.github.io') return true;
        return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(org);
    }

    function getEffectivePortalIdentity() {
        const pName = String((STATE.participant && STATE.participant.name) || '').trim();
        const pUnit = String((STATE.participant && STATE.participant.unit) || '').trim();
        if (STATE.role === 'owner') {
            return {
                name: pName || 'Tim IT (Pemilik Portal)',
                unit: pUnit || 'SIMRS RSJD Lampung',
                locked: true
            };
        }
        return {
            name: pName || 'Peninjau Portal',
            unit: pUnit || 'RSJD Lampung',
            locked: true
        };
    }

    function getSatusehatUnlockPin() {
        const fromMeta = STATE.master && STATE.master.meta && STATE.master.meta.satusehat_pin;
        const fromPkg = STATE.sharePkg && STATE.sharePkg.satusehat_pin;
        return String(fromMeta || fromPkg || '').trim();
    }

    function sendAuthToSatusehatIframe(iframeEl) {
        if (!iframeEl || !iframeEl.contentWindow) return;
        const src = String(iframeEl.getAttribute('src') || iframeEl.src || '');
        if (!src || src.indexOf('simrs-satusehat') === -1) return;
        let targetOrigin = '*';
        try {
            const u = new URL(src, global.location.href);
            if (!isTrustedChildOrigin(u.origin)) return;
            targetOrigin = u.origin;
        } catch (e) {
            return;
        }
        const id = getEffectivePortalIdentity();
        try {
            iframeEl.contentWindow.postMessage({
                type: 'SIMRS_PORTAL_AUTH',
                name: id.name,
                unit: id.unit,
                pin: getSatusehatUnlockPin(),
                locked: true
            }, targetOrigin);
        } catch (e) {}
    }

    function renderSatusehatPolicyHost(host, area, activeMod, activeUrl) {
        if (!host) return;
        const pol = STATE.satusehatPolicy || { ok: false, access_mode: 'open', require_pin: false, has_plain_json: true, has_enc_vault: true };
        const reqPin = Boolean(pol.require_pin || pol.access_mode === 'pin');
        const curMode = reqPin ? 'pin' : 'open';
        const currentPin = getSatusehatUnlockPin() || '';
        const isLocal = isLocalEnv();
        const hasApps = Boolean(STATE.backend && typeof STATE.backend.getEffectiveAppsScriptUrl === 'function' && STATE.backend.getEffectiveAppsScriptUrl());
        const canSaveLocalOrRemote = (STATE.backend && (STATE.backend.mode === 'local_php' || (STATE.backend.mode === 'apps_script' && hasApps)));
        const statusCls = reqPin ? 'badge-sedang' : 'badge-ok';
        const statusTxt = reqPin
            ? '\uD83D\uDD12 Akses Menu SATUSEHAT 1-URL: WAJIB PIN (AES-256-GCM)'
            : '\uD83D\uDD13 Akses Menu SATUSEHAT 1-URL: TANPA PIN (Langsung)';
        const jsonTxt = (pol.has_plain_json === false)
            ? 'JSON polos DIHAPUS (hanya satusehat_portal_data.enc)'
            : 'JSON polos + satusehat_portal_data.enc tersedia';
        const updTxt = pol.updated_at ? (' &bull; Update: ' + esc(pol.updated_at)) : '';

        host.innerHTML =
            '<div id="ss1UrlPolicyCard" class="panel-card ss-policy-card no-print">' +
                '<div class="ss-policy-head">' +
                    '<div>' +
                        '<b class="ss-policy-title">Pengaturan Akses Menu Web SATUSEHAT 1-URL (Portal Terpadu Tetap Wajib PIN)</b>' +
                        '<div class="ss-policy-sub">Web Portal Terpadu (<code>test_simrs_rdg</code>) <b>selalu memakai PIN</b>. Opsi ini khusus mengatur apakah <b>menu web SATUSEHAT di dalamnya</b> (saat dibuka lewat 1 URL <code>simrs-satusehat</code>) terbuka langsung tanpa PIN (Pencatat ketik manual) atau terkunci PIN AES-256-GCM (JSON polos dihapus &amp; Pencatat dikunci).</div>' +
                    '</div>' +
                    '<div style="text-align:right;">' +
                        '<span class="badge ' + statusCls + '">' + statusTxt + '</span>' +
                        '<div style="font-size:11px; color:#475569; margin-top:4px;">' + esc(jsonTxt) + updTxt + '</div>' +
                    '</div>' +
                '</div>' +
                '<div class="ss-policy-grid">' +
                    '<label class="ss-policy-opt ' + (!reqPin ? 'is-selected' : '') + '">' +
                        '<input type="radio" name="ss1UrlModeRadio" value="open"' + (!reqPin ? ' checked' : '') + '> ' +
                        '<span><b>Tanpa PIN</b> &mdash; 1 URL langsung terbuka; Pencatat mengisi Nama &amp; Unit manual.</span>' +
                    '</label>' +
                    '<label class="ss-policy-opt ' + (reqPin ? 'is-selected' : '') + '">' +
                        '<input type="radio" name="ss1UrlModeRadio" value="pin"' + (reqPin ? ' checked' : '') + '> ' +
                        '<span><b>Wajib PIN (AES-256-GCM)</b> &mdash; 1 URL menampilkan Gerbang PIN; JSON polos dihapus &amp; Pencatat dikunci.</span>' +
                    '</label>' +
                '</div>' +
                '<div class="ss-policy-controls">' +
                    '<label style="font-size:12px; font-weight:700; color:#334155;">PIN Akses 1-URL SATUSEHAT:</label>' +
                    '<div style="display:inline-flex; align-items:center; gap:5px;">' +
                        '<input type="password" id="ssPolicyPinInp" class="form-ctrl" style="width:140px; letter-spacing:2px; font-weight:700;" value="' + esc(currentPin) + '" maxlength="20" placeholder="Min 4 karakter">' +
                        '<button type="button" id="ssPolicyTogglePinVis" class="btn btn-sm btn-outline">Lihat</button>' +
                    '</div>' +
                    '<span style="font-size:11px; color:#64748b;">(Master PIN pemilik juga tetap dapat membuka brankas ini.)</span>' +
                '</div>' +
                '<div class="ss-policy-actions">' +
                    '<button type="button" id="ssPolicySaveLocalBtn" class="btn btn-sm btn-primary"' + (canSaveLocalOrRemote ? '' : ' disabled') + '>' +
                        (STATE.backend && STATE.backend.mode === 'apps_script' ? 'Simpan Mode via Apps Script' : 'Simpan Mode Lokal') +
                    '</button>' +
                    (isLocal && STATE.backend && STATE.backend.mode === 'local_php'
                        ? '<button type="button" id="ssPolicySavePushBtn" class="btn btn-sm btn-success">Simpan &amp; Push ke GitHub Pages</button>'
                        : '') +
                    '<span id="ssPolicyStatusMsg" style="font-size:12px; color:#334155;"></span>' +
                '</div>' +
                (!canSaveLocalOrRemote
                    ? '<div class="alert-info" style="margin-top:8px; font-size:11.5px;">Saat dibuka dari GitHub Pages tanpa Google Apps Script, ubah mode lewat Portal Lokal (<code>http://localhost/test_simrs_rdg/</code>) lalu klik <b>Simpan &amp; Push ke GitHub Pages</b> agar penghapusan/pemulihan JSON terenkripsi sinkron ke internet.</div>'
                    : '<div style="font-size:11px; color:#475569; margin-top:6px;">Catatan: Saat dibuka di dalam iframe Portal Terpadu yang sudah login, <code>simrs-satusehat</code> terbuka otomatis tanpa meminta PIN ulang dan Pencatat terkunci ke identitas login Portal.</div>') +
            '</div>';

        const pinInp = $('ssPolicyPinInp');
        const visBtn = $('ssPolicyTogglePinVis');
        if (visBtn && pinInp) {
            visBtn.addEventListener('click', () => {
                const isPwd = pinInp.type === 'password';
                pinInp.type = isPwd ? 'text' : 'password';
                visBtn.textContent = isPwd ? 'Sembunyi' : 'Lihat';
            });
        }

        const runSave = (doPush) => {
            const checked = host.querySelector('input[name="ss1UrlModeRadio"]:checked');
            const chosenMode = checked ? checked.value : curMode;
            const enteredPin = pinInp ? pinInp.value.trim() : '';
            const msgEl = $('ssPolicyStatusMsg');
            const bLocal = $('ssPolicySaveLocalBtn');
            const bPush = $('ssPolicySavePushBtn');
            if (chosenMode === 'pin' && enteredPin.length < 4) {
                if (msgEl) msgEl.innerHTML = '<span style="color:#b91c1c; font-weight:700;">PIN minimal 4 karakter (disarankan 6 digit).</span>';
                return;
            }
            if (bLocal) bLocal.disabled = true;
            if (bPush) bPush.disabled = true;
            if (msgEl) msgEl.textContent = doPush ? 'Menyimpan mode & mem-push repo simrs-satusehat...' : 'Menyimpan pengaturan & membangun ulang artefak...';

            STATE.backend.setSatusehatPolicy({
                access_mode: chosenMode,
                satusehat_pin: enteredPin,
                do_push: Boolean(doPush),
                updated_by: getEffectivePortalIdentity().name
            }).then((res) => {
                if (!res || !res.ok) {
                    if (msgEl) msgEl.innerHTML = '<span style="color:#b91c1c; font-weight:700;">Gagal: ' + esc((res && res.error) || 'Kesalahan server') + '</span>';
                    if (bLocal) bLocal.disabled = false;
                    if (bPush) bPush.disabled = false;
                    return;
                }
                STATE.satusehatPolicy = res;
                if (STATE.master && STATE.master.meta) {
                    STATE.master.meta.satusehat_mode = res.access_mode;
                    if (enteredPin) STATE.master.meta.satusehat_pin = enteredPin;
                }
                renderSatusehatPolicyHost(host, area, activeMod, activeUrl);
                const newMsg = $('ssPolicyStatusMsg');
                if (newMsg) {
                    const pushInfo = doPush
                        ? (res.push_ok ? ' &bull; GitHub Pages DIPUSH!' : (' &bull; Push: ' + esc(res.push_error || res.push_msg || 'selesai')))
                        : '';
                    newMsg.innerHTML = '<span style="color:#166534; font-weight:700;">\u2714 Tersimpan: ' + (res.require_pin ? 'Wajib PIN' : 'Tanpa PIN') + pushInfo + '</span>';
                }
                const fullBtn = $('btnUatOpenFullDirect');
                if (fullBtn && activeMod && activeMod.supports_pin_option) {
                    fullBtn.textContent = 'Buka Layar Penuh (' + (res.require_pin ? '1-URL Wajib PIN' : 'Langsung Tanpa PIN') + ')';
                }
                const frame = $('uatEmbedIframe');
                if (frame && activeUrl) {
                    frame.src = activeUrl + (activeUrl.indexOf('?') === -1 ? '?' : '&') + '_pv=' + Date.now();
                }
            }).catch((err) => {
                if (msgEl) msgEl.innerHTML = '<span style="color:#b91c1c; font-weight:700;">Error: ' + esc(err && err.message ? err.message : String(err)) + '</span>';
                if (bLocal) bLocal.disabled = false;
                if (bPush) bPush.disabled = false;
            });
        };

        if ($('ssPolicySaveLocalBtn')) {
            $('ssPolicySaveLocalBtn').addEventListener('click', () => runSave(false));
        }
        if ($('ssPolicySavePushBtn')) {
            $('ssPolicySavePushBtn').addEventListener('click', () => runSave(true));
        }
    }

    function setupUatIframeAndPolicyPanel(area, activeMod, activeUrl, readOnly) {
        const frame = $('uatEmbedIframe');
        if (frame) {
            frame.addEventListener('load', () => sendAuthToSatusehatIframe(frame));
            if (frame.contentWindow) sendAuthToSatusehatIframe(frame);
        }
        if (readOnly || !activeMod || activeMod.id !== 'simrs-satusehat') return;
        const host = $('ssPolicyHost');
        if (!host) return;
        renderSatusehatPolicyHost(host, area, activeMod, activeUrl);
        if (STATE.backend && typeof STATE.backend.getSatusehatPolicy === 'function') {
            STATE.backend.getSatusehatPolicy().then((pol) => {
                if (pol && pol.ok !== undefined) {
                    STATE.satusehatPolicy = pol;
                    if (document.body.contains(host)) {
                        renderSatusehatPolicyHost(host, area, activeMod, activeUrl);
                        const fullBtn = $('btnUatOpenFullDirect');
                        if (fullBtn && activeMod.supports_pin_option) {
                            fullBtn.textContent = 'Buka Layar Penuh (' + (pol.require_pin ? '1-URL Wajib PIN' : 'Langsung Tanpa PIN') + ')';
                        }
                    }
                }
            }).catch(() => {});
        }
    }

    function pickBestUrl(item) {
        if (!item) return '';
        return isLocalEnv() ? (item.local_url || item.online_url) : (item.online_url || item.local_url);
    }

    function pickDirectUrl(item, forceOnline) {
        if (!item) return '';
        const wantOnline = (typeof forceOnline === 'boolean') ? forceOnline : !isLocalEnv();
        const loc = item.direct_local_url || String(item.local_url || '').replace(/\?embed=1$/, '');
        const onl = item.direct_online_url || String(item.online_url || '').replace(/\?embed=1$/, '');
        return wantOnline ? (onl || loc) : (loc || onl);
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
        if ($('participantUnitInput')) {
            $('participantUnitInput').value = (STATE.participant.unit && STATE.participant.unit !== 'test_simrs_rdg') ? STATE.participant.unit : '';
        }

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
                const pkgTok = parsePkgHashOrQuery();
                if (shareId) {
                    $('gateBadge').textContent = 'Paket Share Rapat (' + shareId + ')';
                    $('gateTitle').textContent = 'Portal Kolaborasi & Konfirmasi SIMRS RSJD';
                    $('gateSubtitle').textContent = 'Masukkan Nama, Bagian/Unit Kerja, serta PIN 6 digit untuk membaca, menandai stabilo, dan menulis catatan rapat.';
                    $('gateSwitchBack').classList.remove('hidden');
                    showParticipantGateFields(true);
                } else if (pkgTok) {
                    $('gateBadge').textContent = 'Paket Mandiri Terenkripsi (#pkg)';
                    $('gateTitle').textContent = 'Portal Kolaborasi & Konfirmasi SIMRS RSJD';
                    $('gateSubtitle').textContent = 'Tautan mandiri terenkripsi AES-256-GCM (tanpa server / 0x push). Masukkan Nama, Bagian/Unit Kerja, serta PIN 6 digit untuk membuka.';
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
            const pkgTok = parsePkgHashOrQuery();
            const partBoxVisible = $('gateParticipantFields') && !$('gateParticipantFields').classList.contains('hidden');
            const pName = String($('participantNameInput') ? $('participantNameInput').value : '').trim();
            const pUnit = String($('participantUnitInput') ? $('participantUnitInput').value : '').trim();

            if (shareId || pkgTok) {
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
            if (pkgTok) {
                unlockSelfPkgToken(pkgTok, pin).finally(() => {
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

        const topBtn = $('btnBackToTop');
        if (topBtn) {
            const syncTopBtn = () => {
                topBtn.classList.toggle('is-visible', (global.scrollY || document.documentElement.scrollTop || 0) > 240);
            };
            global.addEventListener('scroll', syncTopBtn, { passive: true });
            topBtn.addEventListener('click', () => {
                global.scrollTo({ top: 0, behavior: 'smooth' });
            });
            syncTopBtn();
        }

        const sideEl = $('appSidebar');
        const topbarEl = $('mainTopbar');
        const sideBtn = $('btnMobSidebarToggle');
        const topToggleBtn = $('btnMobTopbarToggle');
        let mobSideExp = true;
        let mobTopExp = true;
        try {
            if (sessionStorage.getItem('rdg_mob_sidebar_exp') === '0') mobSideExp = false;
            if (sessionStorage.getItem('rdg_mob_topbar_exp') === '0') mobTopExp = false;
        } catch (e) {}
        const syncMobChrome = () => {
            const isMob = global.innerWidth <= 860;
            if (sideEl && sideBtn) {
                const cSide = isMob && !mobSideExp;
                sideEl.classList.toggle('is-mob-collapsed', cSide);
                sideBtn.setAttribute('aria-expanded', cSide ? 'false' : 'true');
                sideBtn.innerHTML = cSide ? '&#9776; Menu' : '&#9652; Ringkas Menu';
            }
            if (topbarEl && topToggleBtn) {
                const cTop = isMob && !mobTopExp;
                topbarEl.classList.toggle('is-mob-collapsed', cTop);
                topToggleBtn.setAttribute('aria-expanded', cTop ? 'false' : 'true');
                topToggleBtn.innerHTML = cTop ? '&#9662; Alat' : '&#9652; Ringkas Alat';
            }
        };
        if (sideBtn) {
            sideBtn.addEventListener('click', () => {
                mobSideExp = !mobSideExp;
                try { sessionStorage.setItem('rdg_mob_sidebar_exp', mobSideExp ? '1' : '0'); } catch (e) {}
                syncMobChrome();
            });
        }
        if (topToggleBtn) {
            topToggleBtn.addEventListener('click', () => {
                mobTopExp = !mobTopExp;
                try { sessionStorage.setItem('rdg_mob_topbar_exp', mobTopExp ? '1' : '0'); } catch (e) {}
                syncMobChrome();
            });
        }
        global.addEventListener('resize', syncMobChrome, { passive: true });
        syncMobChrome();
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

    function unlockSelfPkgToken(pkgTok, pinDecrypt) {
        return Promise.resolve().then(() => {
            if (!global.TestPortalCrypto || typeof global.TestPortalCrypto.decodeUrlTokenToEnvelope !== 'function') {
                throw new Error('Pustaka dekripsi token belum siap.');
            }
            const env = global.TestPortalCrypto.decodeUrlTokenToEnvelope(pkgTok);
            return global.TestPortalCrypto.decryptEnvelopeObj(env, pinDecrypt).then((pkg) => {
                const sid = 'PKG-' + hashShortId(pkgTok);
                const syntheticRow = {
                    share_id: sid,
                    menu_code: pkg.menu_code || 1,
                    menu_key: pkg.menu_key || '',
                    menu_label: pkg.menu_label || '',
                    status: 'aktif',
                    source: 'self_pkg'
                };
                return enterRecipientMode(pinDecrypt, syntheticRow, pkg);
            });
        }).catch((err) => {
            const msg = (err && err.message && err.message.indexOf('Token paket') !== -1)
                ? 'Tautan paket #pkg rusak atau terpotong (tidak lengkap).'
                : 'PIN 6 digit tidak cocok dengan tautan paket terenkripsi ini.';
            showGateAlert(msg);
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
        const allowAnn = !(pkg.options && pkg.options.allow_participant_annotations === false);
        STATE.konfLampiran = (pkg.options && pkg.options.lampiran) ? pkg.options.lampiran : 'off';
        STATE.showHl = !(pkg.options && pkg.options.include_highlights === false);
        STATE.showSelfHl = true;
        STATE.showOtherHl = true;
        STATE.showNotes = Boolean(allowAnn || STATE.showHl);
        STATE.showSs = !(pkg.options && pkg.options.include_ss === false);
        STATE.showLampiran = Boolean(STATE.showSs || pkg.lampiran_krs09);
        STATE.showPenjelasan = true;
        STATE.audienceMode = 'nonteknis'; // Default Manajemen untuk Penerima Share
        applyAudienceBodyClasses();
        document.body.classList.toggle('sb-hl-hidden', !STATE.showHl);
        document.body.classList.toggle('sb-self-hl-hidden', !STATE.showSelfHl);
        document.body.classList.toggle('sb-other-hl-hidden', !STATE.showOtherHl);
        document.body.classList.toggle('sb-notes-hidden', !STATE.showNotes);
        document.body.classList.toggle('sb-lampiran-hidden', !STATE.showLampiran);
        document.body.classList.toggle('sb-penjelasan-hidden', !STATE.showPenjelasan);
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
                is_other_participant: true,
                author_label: 'Tim Pengembang / Pemilik'
            }));
            const partHls = STATE.shareAnnotations
                .filter((a) => a.ann_type !== 'comment')
                .map((a) => {
                    const isMine = (global.PortalIdentity && typeof global.PortalIdentity.isSameParticipant === 'function')
                        ? global.PortalIdentity.isSameParticipant(a, STATE.participant)
                        : Boolean(a.client_uid && a.client_uid === myUid);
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
        document.body.classList.remove(
            'sb-hl-hidden', 'sb-self-hl-hidden', 'sb-other-hl-hidden',
            'sb-notes-hidden', 'sb-lampiran-hidden', 'sb-penjelasan-hidden',
            'sb-ss-hidden', 'sb-aud-nonteknis', 'sb-aud-teknis'
        );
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
            { id: 'keputusan',     label: '3. Progres & Keputusan ADR', badge: ((c.progres || 0) + (c.keputusan || 0)) },
            { id: 'laporan',       label: '4. Pusat Laporan Audit', badge: c.laporan || 0 },
            { section: 'Portal Klinis & Uji Coba' },
            { id: 'sak_3s',        label: '5. Website SAK 3S PPNI', badge: '149' },
            { id: 'uat',           label: '6. Portal SATUSEHAT & UAT', badge: c.uat || 0 },
            { section: 'Distribusi & Cloud' },
            { id: 'log_share',     label: 'Riwayat & Log Share', badge: '' },
            { id: 'settings',      label: 'Pengaturan Cloud Sync', badge: '' },
            { section: 'Panduan & Bantuan' },
            { id: 'manual_book',   label: 'Manual Book Portal', badge: c.manual_book || (STATE.master.manual_book && Array.isArray(STATE.master.manual_book.sections) ? STATE.master.manual_book.sections.length : '') }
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
        applyAudienceBodyClasses();
        document.body.classList.remove('sb-self-hl-hidden', 'sb-other-hl-hidden', 'sb-lampiran-hidden', 'sb-penjelasan-hidden');
        document.body.classList.toggle('sb-hl-hidden', !STATE.showHl);
        document.body.classList.toggle('sb-notes-hidden', !STATE.showNotes);
        document.body.classList.toggle('sb-ss-hidden', !STATE.showSs);

        const titles = {
            dashboard: ['Dashboard & Pencarian Global', 'Ringkasan seluruh data SIMRS RSJD Lampung (terenkripsi AES-256-GCM)'],
            konfirmasi_rs: ['1. Daftar Konfirmasi RS (Pertanyaan Manajemen & Unit)', 'Penjelasan Non-Teknis + Teknis • Gambar SS 0 PII • Stabilo + Catatan'],
            temuan: ['2. Temuan Permasalahan DevHub', 'Penjelasan Non-Teknis + Teknis • Bukti SS 0 PII • Stabilo + Intisari'],
            keputusan: ['3. Progres Pekerjaan & Keputusan Perubahan (WHY / ADR)', 'Progres roadmap nyata + Log ADR dengan pemisahan Non-Teknis & Teknis'],
            laporan: ['4. Pusat Laporan Audit & Pengujian', 'Laporan HTML terenkripsi per berkas (0 PII)'],
            sak_3s: ['5. Website Standar Asuhan Keperawatan (SAK 3S PPNI)', 'Katalog 149 Diagnosis SDKI, SLKI, & SIKI'],
            uat: ['6. Portal SATUSEHAT & Pusat UAT (Extensible)', 'Web Mandiri SATUSEHAT (Tanpa PIN / Terintegrasi Portal) + Modul UAT'],
            log_share: ['Riwayat & Log Distribusi Share', 'Audit trail lengkap: waktu, menu, item terpilih, penerima, link & PIN 6 digit'],
            settings: ['Pengaturan Sinkronisasi Cloud & Stabilo', 'Konfigurasi Google Apps Script untuk Stabilo + Share Lintas Perangkat'],
            manual_book: ['Manual Book Operasional Portal', 'Panduan lengkap penggunaan fitur portal, keamanan PIN, & cara berbagi link']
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
        else if (menuId === 'manual_book') renderManualBookMenu(area);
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
            initiallySelfVisible: STATE.showSelfHl,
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
                    if (STATE.role === 'recipient') {
                        STATE.shareAnnotations.push(Object.assign({}, rec, {
                            client_uid: STATE.participant.client_uid,
                            participant_name: STATE.participant.name,
                            participant_unit: STATE.participant.unit,
                            ann_type: 'highlight'
                        }));
                    }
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
            (STATE.master.progres || []).forEach((p) => {
                const hay = (p.kode_progres + ' ' + p.judul_progres + ' ' + p.modul_terkait + ' ' + (p.intisari_kesimpulan || '')).toLowerCase();
                if (hay.includes(q)) hits.push({ menu: 'keputusan', badge: 'Progres', code: p.kode_progres, title: p.judul_progres });
            });
            (STATE.master.keputusan || []).forEach((a) => {
                const hay = (a.kode_keputusan + ' ' + a.judul_keputusan + ' ' + a.modul_terkait).toLowerCase();
                if (hay.includes(q)) hits.push({ menu: 'keputusan', badge: 'ADR', code: a.kode_keputusan, title: a.judul_keputusan });
            });
            (STATE.master.laporan_index || []).forEach((r) => {
                const hay = (r.judul + ' ' + r.kategori + ' ' + r.bundle).toLowerCase();
                if (hay.includes(q)) hits.push({ menu: 'laporan', badge: 'Laporan', code: r.id_laporan, title: r.judul });
            });
            ((STATE.master.manual_book && STATE.master.manual_book.sections) || []).forEach((s) => {
                const hay = (s.code + ' ' + s.title + ' ' + s.summary + ' ' + (s.steps || []).join(' ')).toLowerCase();
                if (hay.includes(q)) hits.push({ menu: 'manual_book', badge: 'Manual', code: s.code, title: s.title });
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

        if (!STATE.satusehatPolicy && STATE.backend && typeof STATE.backend.getSatusehatPolicy === 'function') {
            STATE.backend.getSatusehatPolicy().then((pol) => {
                STATE.satusehatPolicy = pol || { ok: true, access_mode: 'open', require_pin: false };
                const badgeEl = $('dashSsPolicyBadge');
                const linkEl = $('btnDashDirectSatusehatLink');
                const reqPin = Boolean(STATE.satusehatPolicy.require_pin || STATE.satusehatPolicy.access_mode === 'pin');
                if (badgeEl) {
                    badgeEl.className = 'badge ' + (reqPin ? 'badge-sedang' : 'badge-ok');
                    badgeEl.textContent = reqPin ? '\uD83D\uDD12 Akses Web SATUSEHAT (1-URL): Wajib PIN' : '\uD83D\uDD13 Akses Web SATUSEHAT (1-URL): Tanpa PIN';
                }
                if (linkEl) {
                    linkEl.textContent = reqPin ? 'Buka Web 1-URL (Wajib PIN)' : 'Buka Web Langsung (Tanpa PIN)';
                }
            }).catch(() => {});
        }
        const satMod = (STATE.master.uat_modules || []).find((u) => u.id === 'simrs-satusehat');
        const satDirectUrl = satMod ? pickDirectUrl(satMod) : 'http://localhost/simrs-satusehat/';

        area.innerHTML =
            '<div class="kpi-grid">' +
                '<div class="kpi-card" data-jump-menu="konfirmasi_rs"><div class="kpi-num">' + esc(c.konfirmasi || 0) + '</div><div class="kpi-lbl">1. Pertanyaan / Konfirmasi RS</div><div class="kpi-sub">Termasuk KRS-09 &amp; Non-Teknis/Teknis</div></div>' +
                '<div class="kpi-card" data-jump-menu="temuan"><div class="kpi-num">' + esc(c.temuan || 0) + '</div><div class="kpi-lbl">2. Temuan DevHub</div><div class="kpi-sub">' + esc(c.media_ss || 0) + ' Gambar SS &amp; Stabilo Aktif</div></div>' +
                '<div class="kpi-card" data-jump-menu="keputusan"><div class="kpi-num">' + esc((c.progres || 0) + ' / ' + (c.keputusan || 0)) + '</div><div class="kpi-lbl">3. Progres &amp; Keputusan</div><div class="kpi-sub">' + esc(c.progres || 0) + ' Progres Kerja + ' + esc(c.keputusan || 0) + ' ADR</div></div>' +
                '<div class="kpi-card" data-jump-menu="laporan"><div class="kpi-num">' + esc(c.laporan || 0) + '</div><div class="kpi-lbl">4. Laporan Audit (0 PII)</div><div class="kpi-sub">Terenkripsi per berkas</div></div>' +
                '<div class="kpi-card" data-jump-menu="sak_3s"><div class="kpi-num">149</div><div class="kpi-lbl">5. Website SAK 3S</div><div class="kpi-sub">SDKI (41 Jiwa + 108 Fisik)</div></div>' +
                '<div class="kpi-card" data-jump-menu="uat"><div class="kpi-num">' + esc(c.uat || 0) + '</div><div class="kpi-lbl">6. Portal SATUSEHAT &amp; UAT</div><div class="kpi-sub">Web SATUSEHAT + CPPT + Lab + SSO</div></div>' +
            '</div>' +
            '<div class="panel-card" style="border-left:5px solid #0f766e; background:linear-gradient(135deg,#ffffff 0%,#f0fdfa 100%);">' +
                '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">' +
                    '<div><div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:2px;">' +
                        '<b style="color:#0f766e; font-size:14px;">Portal Khusus Progres &amp; Kepatuhan SATUSEHAT (SE RS.01.04/D/8399/2026)</b>' +
                        '<span id="dashSsPolicyBadge" class="badge ' + (STATE.satusehatPolicy && STATE.satusehatPolicy.require_pin ? 'badge-sedang' : 'badge-ok') + '">' +
                            (STATE.satusehatPolicy && STATE.satusehatPolicy.require_pin ? '\uD83D\uDD12 Akses Web SATUSEHAT (1-URL): Wajib PIN' : '\uD83D\uDD13 Akses Web SATUSEHAT (1-URL): Tanpa PIN') +
                        '</span></div>' +
                    '<div style="font-size:12px; color:#475569;">Web Portal tetap memakai PIN. Pengaturan <b>Tanpa PIN / Wajib PIN</b> berlaku khusus untuk akses langsung 1-URL menu <b>Web SATUSEHAT</b> di dalam Menu 6.</div></div>' +
                    '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
                        '<button type="button" id="btnDashOpenSatusehatPortal" class="btn btn-sm btn-primary">Buka di Portal</button>' +
                        '<a id="btnDashDirectSatusehatLink" href="' + esc(satDirectUrl) + '" target="_blank" rel="noopener" class="btn btn-sm btn-success">' +
                            (STATE.satusehatPolicy && STATE.satusehatPolicy.require_pin ? 'Buka Web 1-URL (Wajib PIN)' : 'Buka Web Langsung (Tanpa PIN)') +
                        '</a>' +
                        '<button type="button" id="btnDashShareSatusehat" class="btn btn-sm btn-outline">Bagikan (Opsi PIN / 1-URL)</button>' +
                    '</div>' +
                '</div>' +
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
        if ($('btnDashOpenSatusehatPortal')) {
            $('btnDashOpenSatusehatPortal').addEventListener('click', () => {
                STATE.activeUatId = 'simrs-satusehat';
                navigate('uat');
            });
        }
        if ($('btnDashShareSatusehat')) {
            $('btnDashShareSatusehat').addEventListener('click', () => {
                STATE.selectedForShare.uat.clear();
                STATE.selectedForShare.uat.add('simrs-satusehat');
                openShareBuilderModal(6);
            });
        }
        area.querySelectorAll('[data-jump-menu]').forEach((el) => {
            el.addEventListener('click', (e) => {
                e.preventDefault();
                navigate(el.getAttribute('data-jump-menu'));
            });
        });
    }

    // ---- Shared Dual-Audience, Media SS & Intisari Helpers (DRY OOP - Rule #11) ----
    function applyAudienceBodyClasses() {
        document.body.classList.toggle('sb-aud-nonteknis', STATE.audienceMode === 'nonteknis');
        document.body.classList.toggle('sb-aud-teknis', STATE.audienceMode === 'teknis');
    }

    function buildMediaMapFromVault(vault) {
        const byScope = {};
        const meta = (STATE.master && STATE.master.media_meta) || {};
        const itemsMap = (vault && vault.items) || {};
        Object.keys(meta).forEach((sc) => {
            byScope[sc] = meta[sc].map((m) => Object.assign({}, m, itemsMap[m.id_media] || {}));
        });
        return byScope;
    }

    function renderMediaGalleryHtml(scopeCode, audiensAllowed, mediaMap, extraCls, titlePrefix) {
        const list = (mediaMap && mediaMap[scopeCode]) ? mediaMap[scopeCode] : [];
        const allowed = Array.isArray(audiensAllowed) ? audiensAllowed : [audiensAllowed];
        const filtered = list.filter((m) => allowed.includes(m.audiens || 'umum'));
        if (!filtered.length) return '';
        let out = '<div class="ss-gallery ' + (extraCls || '') + '">' +
            '<div style="font-weight:700; margin-bottom:5px; font-size:9.5pt;">' +
            esc(titlePrefix || 'Gambar Pendukung / Bukti Visual (0 PII)') + ' (' + filtered.length + ' Tangkapan Layar):</div>';
        filtered.forEach((m) => {
            const src = m.data_uri || '';
            out += '<div style="margin-bottom:8px;">' +
                (src ? '<img class="ss-img" src="' + src + '" alt="' + esc(m.judul_gambar) + '">' : '<div class="alert-info">Memuat gambar SS terenkripsi...</div>') +
                '<div class="ss-caption"><b>' + esc(m.judul_gambar) + '</b> &mdash; ' + esc(m.keterangan_gambar) + '</div></div>';
        });
        out += '</div>';
        return out;
    }

    function renderDualAudienceHtml(it, scopeCode, mediaMap) {
        let out = '';
        if (it.intisari_html) {
            out += '<div class="intisari-box" data-hl-scope="' + esc(scopeCode) + '" data-hl-section="intisari">' +
                '<div class="intisari-title">Intisari / Kesimpulan</div>' +
                '<div class="detail-body">' + it.intisari_html + '</div></div>';
        }
        const ssNon = renderMediaGalleryHtml(scopeCode, 'non_teknis', mediaMap, 'ss-nonteknis', 'Gambar SS Pendukung Manajemen (0 PII)');
        if (it.non_teknis_html || ssNon) {
            out += '<div class="dual-box dual-box-nonteknis" data-hl-scope="' + esc(scopeCode) + '" data-hl-section="non_teknis">' +
                '<div class="dual-box-title"><span>1. Penjelasan Non-Teknis (Untuk Pihak Manajemen / Orang Awam)</span><span class="aud-tag aud-tag-mgmt">Bahasa Manajemen</span></div>' +
                (it.non_teknis_html ? '<div class="detail-body">' + it.non_teknis_html + '</div>' : '') +
                ssNon +
                '</div>';
        }
        const ssTek = renderMediaGalleryHtml(scopeCode, 'teknis', mediaMap, 'ss-teknis', 'Gambar SS Bukti Teknis & Sistem (0 PII)');
        if (it.teknis_html || ssTek) {
            out += '<div class="dual-box dual-box-teknis" data-hl-scope="' + esc(scopeCode) + '" data-hl-section="teknis">' +
                '<div class="dual-box-title"><span>2. Penjelasan Teknis &amp; Bukti Menyeluruh (Untuk Tim IT / Programmer)</span><span class="aud-tag aud-tag-tech">Detail &amp; Bukti Teknis</span></div>' +
                (it.teknis_html ? '<div class="detail-body">' + it.teknis_html + '</div>' : '') +
                ssTek +
                '</div>';
        }
        return out;
    }

    function buildAudienceButtonsHtml() {
        return '<span style="border-left:1px solid #475569; height:18px; margin:0 2px;"></span>' +
            '<button type="button" class="btn btn-sm btn-dark btn-aud-mode' + (STATE.audienceMode === 'all' ? ' active' : '') + '" data-aud="all">Semua (Manajemen + IT)</button>' +
            '<button type="button" class="btn btn-sm btn-dark btn-aud-mode' + (STATE.audienceMode === 'nonteknis' ? ' active' : '') + '" data-aud="nonteknis">Khusus Manajemen (Non-Teknis)</button>' +
            '<button type="button" class="btn btn-sm btn-dark btn-aud-mode' + (STATE.audienceMode === 'teknis' ? ' active' : '') + '" data-aud="teknis">Khusus Tim IT (Teknis)</button>';
    }

    function bindCommonToolbarEvents(area) {
        area.querySelectorAll('.btn-aud-mode[data-aud]').forEach((b) => {
            b.addEventListener('click', () => {
                STATE.audienceMode = b.getAttribute('data-aud') || 'all';
                applyAudienceBodyClasses();
                area.querySelectorAll('.btn-aud-mode[data-aud]').forEach((x) => {
                    x.classList.toggle('active', x.getAttribute('data-aud') === STATE.audienceMode);
                });
            });
        });
        const btnSs = $('btnToggleShowSs');
        if (btnSs) {
            btnSs.addEventListener('click', () => {
                STATE.showSs = !STATE.showSs;
                document.body.classList.toggle('sb-ss-hidden', !STATE.showSs);
                btnSs.classList.toggle('active', STATE.showSs);
                btnSs.textContent = STATE.showSs ? 'Gambar SS: Tampil' : 'Gambar SS: Sembunyi';
            });
        }
    }

    function bindCardCollapseEvents(area) {
        area.querySelectorAll('[data-collapse-card]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const card = btn.closest('.portal-doc-card');
                if (!card) return;
                const isCollapsed = card.classList.toggle('is-collapsed');
                btn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
                btn.textContent = isCollapsed ? '+ Tampilkan' : '− Sembunyikan';
            });
        });
        const allBtn = area.querySelector('[data-toggle-all-cards]');
        if (allBtn) {
            allBtn.addEventListener('click', () => {
                const cards = Array.from(area.querySelectorAll('.portal-doc-card'));
                const anyExpanded = cards.some((c) => !c.classList.contains('is-collapsed'));
                cards.forEach((c) => {
                    c.classList.toggle('is-collapsed', anyExpanded);
                    const b = c.querySelector('[data-collapse-card]');
                    if (b) {
                        b.setAttribute('aria-expanded', anyExpanded ? 'false' : 'true');
                        b.textContent = anyExpanded ? '+ Tampilkan' : '− Sembunyikan';
                    }
                });
                allBtn.textContent = anyExpanded ? '+ Tampilkan Semua' : '− Sembunyikan Semua';
            });
        }
    }

    // ---- MENU 1: Konfirmasi RS ----
    function buildKonfirmasiCardHtml(it, idx, total, mediaMap, allowCheck, readOnly) {
        const sc = String(it.kode_konfirmasi || '').toUpperCase();
        const isChecked = STATE.selectedForShare.konfirmasi_rs.has(sc);
        const prio = String(it.prioritas || 'Sedang');
        const prioCls = prio.toLowerCase() === 'tinggi' ? 'badge-tinggi' : (prio.toLowerCase() === 'rendah' ? 'badge-rendah' : 'badge-sedang');
        const dualHtml = renderDualAudienceHtml(it, sc, mediaMap);
        const ssUmumHtml = renderMediaGalleryHtml(sc, 'umum', mediaMap, '', 'Gambar Pendukung (0 PII)');

        return '<div class="portal-doc-card' + (idx < total - 1 ? ' page-after' : '') + (isChecked ? ' selected-share' : '') + '">' +
            '<div class="card-head">' +
                '<div class="card-title-wrap">' +
                    (allowCheck ? '<input type="checkbox" class="share-chk no-print" data-share-id="' + esc(sc) + '"' + (isChecked ? ' checked' : '') + ' title="Pilih untuk Share">' : '') +
                    '<div><span class="kode-pill krs">' + (idx + 1) + '. ' + esc(sc) + '</span> ' + esc(it.judul_pertanyaan) + '</div>' +
                '</div>' +
                '<div class="card-head-actions">' +
                    '<span class="badge ' + prioCls + '">' + esc(prio) + '</span>' +
                    '<span class="badge badge-info">' + esc(it.status_konfirmasi) + '</span>' +
                    '<button type="button" class="btn-collapse-card no-print" data-collapse-card aria-expanded="true" title="Sembunyikan / Tampilkan Item">&minus; Sembunyikan</button>' +
                '</div>' +
            '</div>' +
            '<div class="card-body-collapse">' +
            '<table class="detail-grid">' +
                '<tr><td class="detail-lbl">Unit / Pihak Tujuan:</td><td><b>' + esc(it.unit_tujuan || '-') + '</b> (<i>' + esc(it.kategori_topik || '-') + '</i>)</td></tr>' +
                '<tr><td class="detail-lbl">Latar Belakang:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="latar_belakang">' + (it.latar_belakang_html || '') + '</td></tr>' +
                '<tr class="penjelasan-row' + (dualHtml ? ' teknis-only-row' : '') + '"><td class="detail-lbl">Penjelasan Teknis Awal:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="penjelasan">' + (it.penjelasan_html || '') + '</td></tr>' +
            '</table>' +
            dualHtml +
            '<div class="pertanyaan-box" data-hl-scope="' + esc(sc) + '" data-hl-section="pertanyaan"><b>Pertanyaan Inti untuk Pihak RS:</b>' + (it.pertanyaan_html || '') + '</div>' +
            (it.bukti_html ? '<div class="bukti-box" data-hl-scope="' + esc(sc) + '" data-hl-section="bukti"><b>Bukti Data &amp; Referensi (0 PII):</b>' + it.bukti_html + '</div>' : '') +
            ssUmumHtml +
            (it.jawaban_html
                ? '<div class="jawaban-box"><b>Jawaban Pihak RS:</b> ' + it.jawaban_html + '</div>'
                : '<div class="jawaban-kosong"><b>Catatan Hasil Rapat / Jawaban Pihak RS:</b> (Menunggu konfirmasi)</div>') +
            '<div class="hl-notes-slot" data-hl-notes-slot="' + esc(sc) + '"></div>' +
            (readOnly ? '<div class="comments-slot" data-comments-scope="' + esc(sc) + '" data-comments-module="konfirmasi_rs"></div>' : '') +
            '</div>' +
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
                        buildAudienceButtonsHtml() +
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
                    '<div class="doc-header"><div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">' +
                    '<div><h2>Daftar Pertanyaan &amp; Konfirmasi Kebijakan RS</h2>' +
                    '<div class="meta-line">Cakupan: <b>' + filtered.length + ' Item</b> &bull; Versi ' + esc(STATE.meta.version || 'v1.0') + ' &bull; Data: ' + esc(STATE.master.meta.data_updated_at || '-') + '</div></div>' +
                    (filtered.length ? '<button type="button" class="btn btn-sm btn-outline no-print" data-toggle-all-cards>&minus; Sembunyikan Semua</button>' : '') +
                    '</div></div>' +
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
            bindCommonToolbarEvents(area);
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
            bindCardCollapseEvents(area);
            initHighlighterFor('konfirmasi_rs', false);
        };

        renderInner(buildMediaMapFromVault(STATE.mediaVault));
        if (!STATE.mediaVault && STATE.showSs) {
            ensureMediaVault().then((v) => {
                if (STATE.activeMenu === 'konfirmasi_rs') {
                    renderInner(buildMediaMapFromVault(v));
                }
            });
        }
    }

    // ---- MENU 2: Temuan DevHub ----
    function buildTemuanCardHtml(it, idx, total, mediaMap, allowCheck) {
        const sc = 'TEM-' + it.id_temuan;
        const isChecked = STATE.selectedForShare.temuan.has(String(it.id_temuan));
        const st = String(it.status_perbaikan || 'Belum');
        const stCls = st === 'Selesai' ? 'badge-ok' : (st === 'Sebagian' ? 'badge-sedang' : 'badge-tinggi');
        const dualHtml = renderDualAudienceHtml(it, sc, mediaMap);
        const ssUmumHtml = renderMediaGalleryHtml(sc, 'umum', mediaMap, '', 'Gambar SS Pendukung Temuan (0 PII)');

        return '<div class="portal-doc-card' + (idx < total - 1 ? ' page-after' : '') + (isChecked ? ' selected-share' : '') + '">' +
            '<div class="card-head">' +
                '<div class="card-title-wrap">' +
                    (allowCheck ? '<input type="checkbox" class="share-chk no-print" data-share-id="' + esc(it.id_temuan) + '"' + (isChecked ? ' checked' : '') + '>' : '') +
                    '<div><span class="kode-pill tem">#' + esc(it.id_temuan) + '</span> ' + esc(it.nama_temuan) + '</div>' +
                '</div>' +
                '<div class="card-head-actions">' +
                    '<span class="badge badge-muted">' + esc(it.asal_bug || '-') + '</span>' +
                    '<span class="badge ' + stCls + '">' + esc(st) + '</span>' +
                    '<button type="button" class="btn-collapse-card no-print" data-collapse-card aria-expanded="true" title="Sembunyikan / Tampilkan Item">&minus; Sembunyikan</button>' +
                '</div>' +
            '</div>' +
            '<div class="card-body-collapse">' +
            '<table class="detail-grid">' +
                '<tr><td class="detail-lbl">Tanggal &amp; Modul:</td><td>' + esc(it.tanggal_temuan || '-') + ' &bull; <b>' + esc(it.modul_terkait || '-') + '</b> (Prosedur: ' + esc(it.nama_prosedur || '-') + ')</td></tr>' +
                (!dualHtml ? '<tr class="penjelasan-row"><td class="detail-lbl">Detail Masalah:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="masalah">' + (it.masalah_html || '') + '</td></tr>' : '') +
                (it.penyebab_html ? '<tr class="penjelasan-row' + (dualHtml ? ' teknis-only-row' : '') + '"><td class="detail-lbl">Akar Penyebab:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="penyebab">' + it.penyebab_html + '</td></tr>' : '') +
                (it.rencana_html ? '<tr class="penjelasan-row' + (dualHtml ? ' teknis-only-row' : '') + '"><td class="detail-lbl">Rencana Perbaikan:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="rencana">' + it.rencana_html + '</td></tr>' : '') +
                (it.eksekusi_html ? '<tr class="penjelasan-row' + (dualHtml ? ' teknis-only-row' : '') + '"><td class="detail-lbl">Hasil Eksekusi:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="eksekusi">' + it.eksekusi_html + '</td></tr>' : '') +
            '</table>' +
            dualHtml +
            ssUmumHtml +
            '<div class="hl-notes-slot" data-hl-notes-slot="' + esc(sc) + '"></div>' +
            (STATE.role === 'recipient' ? '<div class="comments-slot" data-comments-scope="' + esc(sc) + '" data-comments-module="temuan_permasalahan"></div>' : '') +
            '</div>' +
        '</div>';
    }

    function renderTemuanMenu(area) {
        const all = STATE.master.temuan || [];
        const q = STATE.filters.temuanSearch.trim().toLowerCase();
        const st = STATE.filters.temuanStatus;
        const filtered = all.filter((it) => {
            if (st && it.status_perbaikan !== st) return false;
            if (q && !(it.id_temuan + ' ' + it.nama_temuan + ' ' + it.modul_terkait + ' ' + (it.detail_masalah || '') + ' ' + (it.penjelasan_non_teknis || '')).toLowerCase().includes(q)) return false;
            return true;
        });

        const renderInner = (mediaMap) => {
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
                        '<button type="button" id="btnToggleShowSs" class="btn btn-sm btn-dark' + (STATE.showSs ? ' active' : '') + '">' + (STATE.showSs ? 'Gambar SS: Tampil' : 'Gambar SS: Sembunyi') + '</button>' +
                        '<button type="button" id="btnToggleStabiloMode" class="btn btn-sm btn-warn">Mode Stabilo: OFF</button>' +
                        '<span id="hlStatusBadge" class="status-pill" style="background:#0f172a; color:#86efac; border-color:#475569;">Memuat...</span>' +
                        '<button type="button" id="btnClearAllHl" class="btn btn-sm btn-danger">Hapus Semua Highlight</button>' +
                        buildAudienceButtonsHtml() +
                    '</div>' +
                '</div>' +
                '<div class="filter-bar no-print">' +
                    '<input type="search" id="temSearch" class="form-ctrl search-grow" placeholder="Cari ID temuan, judul, modul terkait..." value="' + esc(STATE.filters.temuanSearch) + '">' +
                    '<select id="temStatusFilter" class="form-ctrl"><option value="">Semua Status</option>' +
                        ['Belum', 'Sebagian', 'Selesai', 'Menunggu Eksekusi', 'SELESAI LOKAL'].map((s) => '<option value="' + s + '"' + (st === s ? ' selected' : '') + '>' + s + '</option>').join('') +
                    '</select>' +
                '</div>' +
                '<div class="print-sheet">' +
                    '<div class="doc-header"><div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">' +
                    '<div><h2>Daftar Temuan Permasalahan SIMRS (DevHub)</h2><div class="meta-line">Menampilkan ' + filtered.length + ' item &bull; Non-Teknis (Manajemen) &amp; Teknis (IT) + Intisari</div></div>' +
                    (filtered.length ? '<button type="button" class="btn btn-sm btn-outline no-print" data-toggle-all-cards>&minus; Sembunyikan Semua</button>' : '') +
                    '</div></div>' +
                    filtered.map((it, i) => buildTemuanCardHtml(it, i, filtered.length, mediaMap, true)).join('') +
                '</div>';

            $('btnPrintSheet').addEventListener('click', () => global.print());
            $('btnShareSelectedTem').addEventListener('click', () => openShareBuilderModal(2));
            bindCommonToolbarEvents(area);
            $('btnToggleShowHl').addEventListener('click', () => { STATE.showHl = !STATE.showHl; });
            $('btnToggleShowNotes').addEventListener('click', () => { STATE.showNotes = !STATE.showNotes; });
            const inp = $('temSearch');
            inp.addEventListener('input', () => { STATE.filters.temuanSearch = inp.value; renderTemuanMenu(area); const r = $('temSearch'); if (r) { r.focus(); r.setSelectionRange(r.value.length, r.value.length); } });
            $('temStatusFilter').addEventListener('change', (e) => { STATE.filters.temuanStatus = e.target.value; renderTemuanMenu(area); });
            bindSelectionCheckboxes(area, 'temuan', () => {
                $('btnShareSelectedTem').textContent = 'Bagikan Terpilih (' + STATE.selectedForShare.temuan.size + ')';
            });
            bindCardCollapseEvents(area);
            initHighlighterFor('temuan_permasalahan', false);
        };

        renderInner(buildMediaMapFromVault(STATE.mediaVault));
        if (!STATE.mediaVault && STATE.showSs) {
            ensureMediaVault().then((v) => {
                if (STATE.activeMenu === 'temuan') {
                    renderInner(buildMediaMapFromVault(v));
                }
            });
        }
    }

    // ---- MENU 3: Progres Kerja & Log Keputusan Perubahan (WHY / ADR) ----
    function buildProgresCardHtml(it, idx, total, mediaMap, allowCheck) {
        const sc = String(it.kode_progres || '').toUpperCase();
        const isChecked = STATE.selectedForShare.progres.has(sc);
        const pct = Math.max(0, Math.min(100, parseInt(it.persentase || 0, 10)));
        const st = String(it.status_progres || 'Dalam Pengerjaan');
        const stCls = st === 'Selesai' ? 'badge-ok' : (st.includes('Ditunda') ? 'badge-sedang' : 'badge-info');
        const dualHtml = renderDualAudienceHtml(it, sc, mediaMap);
        const ssUmumHtml = renderMediaGalleryHtml(sc, 'umum', mediaMap, '', 'Gambar SS Pendukung Progres (0 PII)');

        return '<div class="portal-doc-card' + (idx < total - 1 ? ' page-after' : '') + (isChecked ? ' selected-share' : '') + '">' +
            '<div class="card-head">' +
                '<div class="card-title-wrap">' +
                    (allowCheck ? '<input type="checkbox" class="share-chk no-print" data-share-cat="progres" data-share-id="' + esc(sc) + '"' + (isChecked ? ' checked' : '') + '>' : '') +
                    '<div><span class="kode-pill prg">' + esc(sc) + ' &bull; ' + pct + '%</span> ' + esc(it.judul_progres) + '</div>' +
                '</div>' +
                '<div class="card-head-actions">' +
                    '<span class="badge badge-muted">' + esc(it.kategori_progres || '-') + '</span>' +
                    '<span class="badge ' + stCls + '">' + esc(st) + '</span>' +
                    '<button type="button" class="btn-collapse-card no-print" data-collapse-card aria-expanded="true" title="Sembunyikan / Tampilkan Item">&minus; Sembunyikan</button>' +
                '</div>' +
            '</div>' +
            '<div class="card-body-collapse">' +
            '<div class="progres-bar-wrap"><div class="progres-bar-fill" style="width:' + pct + '%;"></div></div>' +
            '<table class="detail-grid">' +
                '<tr><td class="detail-lbl">Modul &amp; Target:</td><td><b>' + esc(it.modul_terkait || '-') + '</b> &bull; Target Selesai: <b>' + esc(it.target_selesai || '-') + '</b></td></tr>' +
                (it.kendala_atau_dependensi ? '<tr><td class="detail-lbl">Kendala / Dependensi:</td><td class="detail-body">' + esc(it.kendala_atau_dependensi) + '</td></tr>' : '') +
            '</table>' +
            dualHtml +
            (it.bukti_html ? '<div class="bukti-box" data-hl-scope="' + esc(sc) + '" data-hl-section="bukti"><b>Bukti &amp; Referensi Progres (0 PII):</b>' + it.bukti_html + '</div>' : '') +
            ssUmumHtml +
            '<div class="hl-notes-slot" data-hl-notes-slot="' + esc(sc) + '"></div>' +
            (STATE.role === 'recipient' ? '<div class="comments-slot" data-comments-scope="' + esc(sc) + '" data-comments-module="progres_kerja"></div>' : '') +
            '</div>' +
        '</div>';
    }

    function buildKeputusanCardHtml(it, idx, total, mediaMap, allowCheck) {
        const sc = String(it.kode_keputusan || '').toUpperCase();
        const isChecked = STATE.selectedForShare.keputusan.has(sc);
        const dualHtml = renderDualAudienceHtml(it, sc, mediaMap);
        const ssUmumHtml = renderMediaGalleryHtml(sc, 'umum', mediaMap, '', 'Gambar SS Pendukung Keputusan (0 PII)');

        return '<div class="portal-doc-card' + (idx < total - 1 ? ' page-after' : '') + (isChecked ? ' selected-share' : '') + '">' +
            '<div class="card-head">' +
                '<div class="card-title-wrap">' +
                    (allowCheck ? '<input type="checkbox" class="share-chk no-print" data-share-cat="keputusan" data-share-id="' + esc(sc) + '"' + (isChecked ? ' checked' : '') + '>' : '') +
                    '<div><span class="kode-pill">' + (idx + 1) + '. ' + esc(sc) + '</span> ' + esc(it.judul_keputusan) + '</div>' +
                '</div>' +
                '<div class="card-head-actions">' +
                    '<span class="badge badge-info">' + esc(it.jenis_perubahan) + '</span>' +
                    '<span class="badge badge-ok">' + esc(it.status_keputusan) + '</span>' +
                    '<button type="button" class="btn-collapse-card no-print" data-collapse-card aria-expanded="true" title="Sembunyikan / Tampilkan Item">&minus; Sembunyikan</button>' +
                '</div>' +
            '</div>' +
            '<div class="card-body-collapse">' +
            '<table class="detail-grid">' +
                '<tr><td class="detail-lbl">Tanggal &amp; PIC:</td><td>' + esc(it.tanggal_keputusan) + ' &mdash; <b>' + esc(it.diputuskan_oleh || '-') + '</b> (Modul: ' + esc(it.modul_terkait) + ')</td></tr>' +
                '<tr class="penjelasan-row' + (dualHtml ? ' teknis-only-row' : '') + '"><td class="detail-lbl">Alasan (WHY):</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="why">' + (it.why_html || '') + '</td></tr>' +
                '<tr class="penjelasan-row' + (dualHtml ? ' teknis-only-row' : '') + '"><td class="detail-lbl">Tujuan &amp; Dampak:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="tujuan">' + (it.tujuan_html || '') + '</td></tr>' +
                (it.opsi_html ? '<tr class="penjelasan-row' + (dualHtml ? ' teknis-only-row' : '') + '"><td class="detail-lbl">Opsi Dipertimbangkan:</td><td class="detail-body" data-hl-scope="' + esc(sc) + '" data-hl-section="opsi">' + it.opsi_html + '</td></tr>' : '') +
            '</table>' +
            dualHtml +
            (it.bukti_html ? '<div class="bukti-box" data-hl-scope="' + esc(sc) + '" data-hl-section="bukti"><b>Bukti &amp; Referensi:</b>' + it.bukti_html + '</div>' : '') +
            ssUmumHtml +
            '<div class="hl-notes-slot" data-hl-notes-slot="' + esc(sc) + '"></div>' +
            (STATE.role === 'recipient' ? '<div class="comments-slot" data-comments-scope="' + esc(sc) + '" data-comments-module="keputusan_perubahan"></div>' : '') +
            '</div>' +
        '</div>';
    }

    function renderKeputusanMenu(area) {
        const allPrg = STATE.master.progres || [];
        const allKep = STATE.master.keputusan || [];
        const q = STATE.filters.kepSearch.trim().toLowerCase();
        const tab = STATE.filters.kepTab || 'all';
        const filPrg = (tab === 'keputusan') ? [] : allPrg.filter((it) => !q || (it.kode_progres + ' ' + it.judul_progres + ' ' + it.modul_terkait + ' ' + (it.penjelasan_non_teknis || '')).toLowerCase().includes(q));
        const filKep = (tab === 'progres') ? [] : allKep.filter((it) => !q || (it.kode_keputusan + ' ' + it.judul_keputusan + ' ' + it.modul_terkait + ' ' + (it.penjelasan_non_teknis || '')).toLowerCase().includes(q));

        const renderInner = (mediaMap) => {
            const totalSel = STATE.selectedForShare.progres.size + STATE.selectedForShare.keputusan.size;
            area.innerHTML =
                '<div class="toolbar-box no-print">' +
                    '<div class="toolbar-row">' +
                        '<b>Progres &amp; Keputusan (' + filPrg.length + ' Progres • ' + filKep.length + ' ADR)</b>' +
                        '<button type="button" class="btn btn-sm btn-dark btn-kep-tab' + (tab === 'all' ? ' active' : '') + '" data-tab="all">Semua</button>' +
                        '<button type="button" class="btn btn-sm btn-dark btn-kep-tab' + (tab === 'progres' ? ' active' : '') + '" data-tab="progres">Progres Kerja (' + filPrg.length + ')</button>' +
                        '<button type="button" class="btn btn-sm btn-dark btn-kep-tab' + (tab === 'keputusan' ? ' active' : '') + '" data-tab="keputusan">Keputusan ADR (' + filKep.length + ')</button>' +
                        '<button type="button" id="btnPrintSheet" class="btn btn-sm btn-success">Cetak / Simpan PDF</button>' +
                        '<button type="button" id="btnShareSelectedKep" class="btn btn-sm btn-primary">Bagikan Terpilih (' + totalSel + ')</button>' +
                    '</div>' +
                    '<div class="toolbar-sub">' +
                        '<button type="button" id="btnToggleShowHl" class="btn btn-sm btn-dark' + (STATE.showHl ? ' active' : '') + '">' + (STATE.showHl ? 'Highlight: Tampil' : 'Highlight: Sembunyi') + '</button>' +
                        '<button type="button" id="btnToggleShowNotes" class="btn btn-sm btn-dark' + (STATE.showNotes ? ' active' : '') + '">' + (STATE.showNotes ? 'Catatan: Tampil' : 'Catatan: Sembunyi') + '</button>' +
                        '<button type="button" id="btnToggleShowSs" class="btn btn-sm btn-dark' + (STATE.showSs ? ' active' : '') + '">' + (STATE.showSs ? 'Gambar SS: Tampil' : 'Gambar SS: Sembunyi') + '</button>' +
                        '<button type="button" id="btnToggleStabiloMode" class="btn btn-sm btn-warn">Mode Stabilo: OFF</button>' +
                        '<span id="hlStatusBadge" class="status-pill" style="background:#0f172a; color:#86efac; border-color:#475569;">Memuat...</span>' +
                        '<button type="button" id="btnClearAllHl" class="btn btn-sm btn-danger">Hapus Semua Highlight</button>' +
                        buildAudienceButtonsHtml() +
                    '</div>' +
                '</div>' +
                '<div class="filter-bar no-print"><input type="search" id="kepSearch" class="form-ctrl search-grow" placeholder="Cari kode PRG/ADR, judul, modul..." value="' + esc(STATE.filters.kepSearch) + '"></div>' +
                '<div class="print-sheet">' +
                    '<div class="doc-header"><div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">' +
                    '<div><h2>Progres Pekerjaan SIMRS &amp; Log Keputusan Perubahan (WHY / ADR)</h2><div class="meta-line">Menampilkan ' + filPrg.length + ' item Progres &amp; ' + filKep.length + ' Keputusan ADR &bull; Penjelasan Non-Teknis &amp; Teknis</div></div>' +
                    ((filPrg.length + filKep.length) ? '<button type="button" class="btn btn-sm btn-outline no-print" data-toggle-all-cards>&minus; Sembunyikan Semua</button>' : '') +
                    '</div></div>' +
                    (filPrg.length ? '<div class="progres-sub-heading">Bagian A &mdash; Progres Pengerjaan &amp; Roadmap Aktif (' + filPrg.length + ' Workstream)</div>' + filPrg.map((it, i) => buildProgresCardHtml(it, i, filPrg.length + filKep.length, mediaMap, true)).join('') : '') +
                    (filKep.length ? '<div class="progres-sub-heading" style="background:#0f766e;">Bagian B &mdash; Log Keputusan &amp; Alasan Perubahan Sistem / ADR (' + filKep.length + ' Item)</div>' + filKep.map((it, i) => buildKeputusanCardHtml(it, i, filKep.length, mediaMap, true)).join('') : '') +
                '</div>';

            area.querySelectorAll('.btn-kep-tab[data-tab]').forEach((b) => {
                b.addEventListener('click', () => {
                    STATE.filters.kepTab = b.getAttribute('data-tab') || 'all';
                    renderKeputusanMenu(area);
                });
            });
            $('btnPrintSheet').addEventListener('click', () => global.print());
            $('btnShareSelectedKep').addEventListener('click', () => openShareBuilderModal(3));
            bindCommonToolbarEvents(area);
            $('btnToggleShowHl').addEventListener('click', () => { STATE.showHl = !STATE.showHl; });
            $('btnToggleShowNotes').addEventListener('click', () => { STATE.showNotes = !STATE.showNotes; });
            const inp = $('kepSearch');
            inp.addEventListener('input', () => { STATE.filters.kepSearch = inp.value; renderKeputusanMenu(area); const r = $('kepSearch'); if (r) { r.focus(); r.setSelectionRange(r.value.length, r.value.length); } });
            area.querySelectorAll('input.share-chk[data-share-id]').forEach((cb) => {
                cb.addEventListener('change', () => {
                    const cat = cb.getAttribute('data-share-cat') || 'keputusan';
                    const id = cb.getAttribute('data-share-id');
                    const set = STATE.selectedForShare[cat] || STATE.selectedForShare.keputusan;
                    if (cb.checked) set.add(id);
                    else set.delete(id);
                    const card = cb.closest('.portal-doc-card');
                    if (card) card.classList.toggle('selected-share', cb.checked);
                    $('btnShareSelectedKep').textContent = 'Bagikan Terpilih (' + (STATE.selectedForShare.progres.size + STATE.selectedForShare.keputusan.size) + ')';
                });
            });
            bindCardCollapseEvents(area);
            initHighlighterFor('keputusan_perubahan', false, true);
        };

        renderInner(buildMediaMapFromVault(STATE.mediaVault));
        if (!STATE.mediaVault && STATE.showSs) {
            ensureMediaVault().then((v) => {
                if (STATE.activeMenu === 'keputusan') {
                    renderInner(buildMediaMapFromVault(v));
                }
            });
        }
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
        Promise.resolve().then(() => setupUatIframeAndPolicyPanel(area, activeMod, activeUrl, readOnly));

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
                    '<a href="' + esc(pickDirectUrl(m)) + '" target="_blank" rel="noopener" class="btn btn-sm btn-outline">Tab Baru' + (m.supports_pin_option ? ' (Tanpa PIN)' : '') + '</a>' +
                '</div></div>';
        });
        cardsHtml += '</div>';

        area.innerHTML =
            (!readOnly ? '<div class="toolbar-box no-print"><div class="toolbar-row">' +
                '<b>Portal SATUSEHAT &amp; Pusat UAT (' + mods.length + ' modul aktif &mdash; Identik Antara Web Mandiri &amp; Portal Terpadu)</b>' +
                '<button type="button" id="btnShareSelectedUat" class="btn btn-sm btn-primary">Bagikan Terpilih (' + STATE.selectedForShare.uat.size + ') (Opsi PIN / Tanpa PIN)</button>' +
            '</div></div>' : '') +
            cardsHtml +
            (activeMod
                ? (!readOnly && activeMod.id === 'simrs-satusehat' ? '<div id="ssPolicyHost"></div>' : '') +
                  '<div class="panel-card" style="margin-top:14px; padding:10px 14px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">' +
                    '<span><b>Tampilan Aktif:</b> ' + esc(activeMod.title) + '</span>' +
                    '<a id="btnUatOpenFullDirect" href="' + esc(pickDirectUrl(activeMod)) + '" target="_blank" rel="noopener" class="btn btn-sm btn-outline">Buka Layar Penuh' + (activeMod.supports_pin_option ? (STATE.satusehatPolicy && STATE.satusehatPolicy.require_pin ? ' (1-URL Wajib PIN)' : ' (Langsung Tanpa PIN)') : '') + '</a></div>' +
                  '<div class="embed-frame-wrap"><iframe id="uatEmbedIframe" class="embed-frame" src="' + esc(activeUrl) + '" title="' + esc(activeMod.title) + '"></iframe></div>'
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
                            (s.custom_slug ? '<div style="margin-bottom:3px;"><span class="badge badge-info">Alias: ' + esc(s.custom_slug) + '</span></div>' : '') +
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
        const hasToken = Boolean(STATE.master && STATE.master.meta && STATE.master.meta.sync_token);
        area.innerHTML =
            '<div class="panel-card">' +
                '<h3 style="margin-top:0;">Mode Backend Saat Ini</h3>' +
                '<div class="alert-info"><b>' + esc(STATE.backend.getModeLabel()) + '</b></div>' +
                '<label style="display:block; font-weight:700; margin-bottom:5px;">URL Web App Google Apps Script (Untuk Generate Share Online, SS Besar, &amp; Komentar Lintas Perangkat Tanpa Push):</label>' +
                '<input type="url" id="appsScriptUrlInput" class="form-ctrl" style="width:100%; margin-bottom:10px;" placeholder="https://script.google.com/macros/s/.../exec" value="' + esc(curUrl) + '">' +
                '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
                    '<button type="button" id="btnSaveAppsUrl" class="btn btn-primary">Simpan URL Apps Script</button>' +
                    '<button type="button" id="btnTestAppsScriptConn" class="btn btn-success">Uji Koneksi Apps Script</button>' +
                    '<button type="button" id="btnTestShortenLive" class="btn btn-outline">Uji Layanan Penyingkat URL</button>' +
                    (hasToken ? '<button type="button" id="btnCopySyncToken" class="btn btn-outline">Salin Sync Token</button>' : '') +
                '</div>' +
                '<div id="settingsTestOut" style="margin-top:12px;"></div>' +
                '<hr style="margin:18px 0; border:none; border-top:1px solid #e2e8f0;">' +
                '<h4 style="margin-top:0; color:#0f766e;">Cara 1: Panduan Pasang Google Apps Script (1 Kali Setup &mdash; 0&times; Push Selamanya)</h4>' +
                '<ol style="font-size:13px; color:#334155; padding-left:20px; line-height:1.65;">' +
                    '<li>Buka Google Sheets baru dengan mengklik tautan langsung <a href="https://sheets.new" target="_blank" rel="noopener"><b>https://sheets.new</b></a> (atau daftar file <a href="https://docs.google.com/spreadsheets/" target="_blank" rel="noopener">Google Sheets</a>), lalu pada menu atas Google Sheets klik <b>Extensions &rarr; Apps Script</b> (tab baru editor akan terbuka).</li>' +
                    '<li>Hapus isi bawaan editor Apps Script (<code>function myFunction() {}</code>), lalu tempel seluruh isi berkas <code>ai_simrs/tools/test_simrs_rdg_sync_apps_script.gs</code> dan tekan ikon Simpan (disket) / <code>Ctrl+S</code>.</li>' +
                    '<li>Klik tombol <b>Salin Sync Token</b> di atas, lalu tempel menggantikan teks <code>TEMPEL_SYNC_TOKEN_DARI_SECRET_JSON</code> pada baris <code>var SYNC_TOKEN = \'...\';</code>.</li>' +
                    '<li>Klik <b>Deploy &rarr; New deployment &rarr; ikon Gerigi (Select type) &rarr; Web app</b>, atur Execute as: <b>Me</b> dan Who has access: <b>Anyone</b>, klik <b>Deploy</b> &rarr; <b>Authorize access</b> (jika muncul peringatan Google belum terverifikasi, klik <b>Advanced &rarr; Go to ... (unsafe) &rarr; Allow</b>), lalu salin URL <code>.../exec</code> ke kolom di atas &amp; klik <b>Simpan URL Apps Script</b> lalu <b>Uji Koneksi Apps Script</b> (hingga hijau <b>TERHUBUNG!</b>).</li>' +
                '</ol>' +
                '<hr style="margin:18px 0; border:none; border-top:1px solid #e2e8f0;">' +
                '<h4>Cara 2 (Tanpa Server): Link Mandiri <code>#pkg=...</code> Langsung di URL</h4>' +
                '<p style="font-size:13px; color:#334155; margin-bottom:10px;">Untuk paket teks/item ringan (tanpa gambar SS Base64) atau Menu 6 SATUSEHAT, modal <b>Perpendek &amp; Bagikan WA</b> sudah menyediakan mode <b>Link Mandiri <code>#pkg=...</code></b> yang langsung jalan dari GitHub Pages <b>tanpa Apps Script &amp; tanpa git push</b>.</p>' +
                '<h4>Cara Pembaruan Data Portal Lokal (0% AI)</h4>' +
                '<p style="font-size:13px; color:#334155;">Setiap kali ada pembaruan konten di DevHub, jalankan perintah ini di terminal:</p>' +
                '<pre style="background:#0f172a; color:#e2e8f0; padding:10px 12px; border-radius:6px; font-size:12px; overflow-x:auto;">C:\\xampp\\php\\php.exe C:\\xampp\\htdocs\\sim-rsj-new\\ai_simrs\\tools\\sync_test_simrs_rdg.php --no-push</pre>' +
            '</div>';

        $('btnSaveAppsUrl').addEventListener('click', () => {
            const val = $('appsScriptUrlInput').value.trim();
            STATE.backend.saveCustomAppsScriptUrl(val);
            $('topSyncPill').textContent = 'Mode: ' + STATE.backend.mode;
            $('sbBackendBadge').textContent = STATE.backend.getModeLabel();
            $('settingsTestOut').innerHTML = '<div class="alert-info">URL Apps Script disimpan ke browser ini (' + esc(STATE.backend.mode) + '). Untuk permanen lintas semua HP/laptop, tempel juga ke <code>ai_simrs/tools/.test_simrs_rdg_secret.json</code> lalu sync --push 1 kali.</div>';
        });
        if ($('btnTestAppsScriptConn')) {
            $('btnTestAppsScriptConn').addEventListener('click', () => {
                const ep = ($('appsScriptUrlInput').value || STATE.backend.getEffectiveAppsScriptUrl() || '').trim();
                const out = $('settingsTestOut');
                if (!ep) {
                    out.innerHTML = '<div class="alert-err">Isi URL Web App Google Apps Script terlebih dahulu.</div>';
                    return;
                }
                out.innerHTML = 'Menghubungi Web App Apps Script...';
                fetch(ep + (ep.indexOf('?') === -1 ? '?' : '&') + 'action=ping&_t=' + Date.now(), { cache: 'no-store' })
                    .then((r) => r.json())
                    .then((res) => {
                        if (res && res.ok) {
                            out.innerHTML = '<div class="alert-info"><b>TERHUBUNG!</b> Mode: <b>' + esc(res.mode || 'apps_script') + '</b> &bull; Waktu server WIB: ' + esc(res.time_wib || '-') + '</div>';
                        } else {
                            out.innerHTML = '<div class="alert-err">Respon tidak valid dari Apps Script: ' + esc(JSON.stringify(res)) + '</div>';
                        }
                    })
                    .catch((err) => {
                        out.innerHTML = '<div class="alert-err">Gagal terhubung ke Apps Script (pastikan Web App di-deploy dengan akses <b>Anyone</b>): ' + esc(err && err.message ? err.message : String(err)) + '</div>';
                    });
            });
        }
        if ($('btnCopySyncToken')) {
            $('btnCopySyncToken').addEventListener('click', () => {
                const tok = (STATE.master && STATE.master.meta && STATE.master.meta.sync_token) || '';
                if (!tok) return;
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(tok).then(() => {
                        $('settingsTestOut').innerHTML = '<div class="alert-info">Sync Token disalin ke clipboard. Tempel ke variabel <code>SYNC_TOKEN</code> di editor Google Apps Script Anda.</div>';
                    });
                } else {
                    prompt('Salin Sync Token pemilik:', tok);
                }
            });
        }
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

    // ---- MENU BAWAH: Manual Book Operasional Portal (Terbarukan JSON + Aset Visual & Peta Proyek) ----
    function formatMbInlineHtml(raw) {
        const safe = esc(String(raw || ''));
        const tokens = [];
        const hold = (htmlSnippet) => {
            const idx = tokens.length;
            tokens.push(htmlSnippet);
            return '\u0000TOK_' + idx + '\u0000';
        };
        let s = safe.replace(/(https?:\/\/[^\s<>"')`]+)/g, (m, url) => {
            let cleanUrl = url;
            let trail = '';
            while (/[.,;:!?]$/.test(cleanUrl)) {
                trail = cleanUrl.slice(-1) + trail;
                cleanUrl = cleanUrl.slice(0, -1);
            }
            return hold('<a class="mb-ext-link" href="' + cleanUrl + '" target="_blank" rel="noopener">' + cleanUrl + '</a>') + trail;
        });
        s = s.replace(/`([^`]+)`/g, (m, codeTxt) => hold('<code>' + codeTxt + '</code>'));
        s = s.replace(/\*\*([^*]+)\*\*/g, (m, boldTxt) => '<b>' + boldTxt + '</b>');
        s = s.replace(/\*([^*\n]+)\*/g, (m, emTxt) => '<em>' + emTxt + '</em>');
        for (let pass = 0; pass < 4 && s.indexOf('\u0000TOK_') !== -1; pass++) {
            s = s.replace(/\u0000TOK_(\d+)\u0000/g, (m, i) => tokens[Number(i)] || '');
        }
        return s;
    }

    function openMbZoomModal(src, title, caption) {
        const modal = $('mbZoomModal');
        const img = $('mbZoomImg');
        if (!modal || !img || !src) return;
        let zoomScale = 1;
        const applyScale = () => {
            img.style.width = Math.round(zoomScale * 100) + '%';
            img.style.maxWidth = zoomScale > 1 ? 'none' : '100%';
            if ($('mbZoomPct')) $('mbZoomPct').textContent = Math.round(zoomScale * 100) + '%';
        };
        img.src = src;
        if ($('mbZoomTitle')) $('mbZoomTitle').textContent = title || 'Pratinjau Gambar Manual Book';
        if ($('mbZoomCaption')) $('mbZoomCaption').textContent = caption || '';
        applyScale();
        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
        $('btnMbZoomIn').onclick = () => { zoomScale = Math.min(2.5, +(zoomScale + 0.25).toFixed(2)); applyScale(); };
        $('btnMbZoomOut').onclick = () => { zoomScale = Math.max(0.5, +(zoomScale - 0.25).toFixed(2)); applyScale(); };
        $('btnMbZoomReset').onclick = () => { zoomScale = 1; applyScale(); };
        $('btnCloseMbZoom').onclick = () => { modal.classList.add('hidden'); modal.setAttribute('aria-hidden', 'true'); };
        modal.onclick = (e) => { if (e.target === modal) { modal.classList.add('hidden'); modal.setAttribute('aria-hidden', 'true'); } };
    }

    function renderManualBookMenu(area) {
        const mb = (STATE.master && STATE.master.manual_book) || {};
        const meta = mb.meta || {};
        const allSecs = Array.isArray(mb.sections) ? mb.sections : [];
        const projMods = Array.isArray(mb.project_modules) ? mb.project_modules : [];
        const modInv = Array.isArray(mb.module_inventory) ? mb.module_inventory : [];
        const envCounts = mb.env_counts || { utama_only: 0, kombinasi: 0, sandbox_only: 0, spinoff_portal: 0, total: modInv.length };
        const projTotals = mb.project_totals || {};
        const cats = Array.from(new Set(allSecs.map((s) => s.category || 'Umum')));
        const q = (STATE.filters.mbSearch || '').trim().toLowerCase();
        const cat = STATE.filters.mbCat || '';
        const filtered = allSecs.filter((s) => {
            if (cat && s.category !== cat) return false;
            if (!q) return true;
            const assetsHay = Array.isArray(s.doc_assets) ? s.doc_assets.map((a) => (a.label || '') + ' ' + (a.path || '') + ' ' + (a.desc || '')).join(' ') : '';
            const hay = (
                String(s.code || '') + ' ' +
                String(s.category || '') + ' ' +
                String(s.audience || '') + ' ' +
                String(s.title || '') + ' ' +
                String(s.summary || '') + ' ' +
                String(s.prerequisites || '') + ' ' +
                assetsHay + ' ' +
                (Array.isArray(s.steps) ? s.steps.join(' ') : '') + ' ' +
                (Array.isArray(s.notes) ? s.notes.join(' ') : '')
            ).toLowerCase();
            return hay.includes(q);
        });

        const renderStepItemHtml = (txt) => {
            const clean = String(txt || '').trim();
            if (/^---\s*.*\s*---$/.test(clean)) {
                return '<li class="mb-subdivider">' + formatMbInlineHtml(clean.replace(/^---\s*|\s*---$/g, '')) + '</li>';
            }
            const mNum = clean.match(/^(\d+\))\s+([\s\S]+)$/);
            if (mNum) {
                return '<li><span class="mb-step-num">' + esc(mNum[1]) + '</span>' + formatMbInlineHtml(mNum[2]) + '</li>';
            }
            return '<li>' + formatMbInlineHtml(clean) + '</li>';
        };

        const renderInner = (mediaMap) => {
            area.innerHTML =
                '<div class="toolbar-box no-print">' +
                    '<div class="toolbar-row">' +
                        '<b>' + esc(meta.title || 'Manual Book Operasional Portal') + ' (' + filtered.length + ' / ' + allSecs.length + ' Bab)</b>' +
                        '<button type="button" id="btnPrintManualBook" class="btn btn-sm btn-success">Cetak / Simpan PDF</button>' +
                        (filtered.length ? '<button type="button" class="btn btn-sm btn-dark" data-toggle-all-cards>&minus; Sembunyikan Semua</button>' : '') +
                    '</div>' +
                    '<div class="toolbar-sub">' +
                        '<span class="status-pill" style="background:#0f172a; color:#fde047; border-color:#475569;">Versi: ' + esc(meta.version || 'v2.0') + ' &bull; Update: ' + esc(meta.updated_at || '-') + '</span>' +
                        '<span style="font-size:11.5px; color:#cbd5e1;">Sumber otomatis: <code>' + esc(meta.source_hint || 'ai_simrs/tools/test_simrs_rdg_manual_book.json') + '</code></span>' +
                    '</div>' +
                '</div>' +
                '<div class="filter-bar no-print">' +
                    '<input type="search" id="mbSearch" class="form-ctrl search-grow" placeholder="Cari panduan fitur, https://sheets.new, PIN, #pkg=, Apps Script, Stabilo, Modul..." value="' + esc(STATE.filters.mbSearch) + '">' +
                    '<select id="mbCatFilter" class="form-ctrl"><option value="">Semua Topik (' + cats.length + ')</option>' +
                        cats.map((c) => '<option value="' + esc(c) + '"' + (cat === c ? ' selected' : '') + '>' + esc(c) + '</option>').join('') +
                    '</select>' +
                '</div>' +
                '<div class="print-sheet">' +
                    '<div class="doc-header mb-cover-bar">' +
                        '<div style="flex:1; min-width:220px;">' +
                            '<h2>' + esc(meta.title || 'Manual Book Operasional Portal Terpadu SIMRS') + '</h2>' +
                            '<div class="meta-line">' + esc(meta.subtitle || '') + ' &bull; ' + esc(meta.maintained_by || 'Tim IT RSJD Lampung') + '</div>' +
                        '</div>' +
                        '<div class="mb-cover-logos">' +
                            '<img src="assets/img/Lampung_logo.png" alt="Logo Pemprov Lampung" onerror="this.style.display=\'none\'">' +
                            '<img src="assets/img/logo_RSJ_Baru.png" alt="Logo RSJD Provinsi Lampung" onerror="this.style.display=\'none\'">' +
                        '</div>' +
                    '</div>' +
                    (filtered.length > 1
                        ? '<div class="mb-toc-box no-print"><div class="mb-toc-title">Daftar Isi Cepat (' + filtered.length + ' Bab):</div><div class="mb-toc-pills">' +
                            filtered.map((s) => '<button type="button" class="mb-toc-pill" data-mb-toc="' + esc(s.code) + '"><b>' + esc(s.code) + '</b> ' + esc(s.title) + '</button>').join('') +
                          '</div></div>'
                        : '') +
                    (filtered.length
                        ? filtered.map((sec) => {
                            const steps = Array.isArray(sec.steps) ? sec.steps : [];
                            const notes = Array.isArray(sec.notes) ? sec.notes : [];
                            const docAssets = Array.isArray(sec.doc_assets) ? sec.doc_assets : [];
                            const bCls = sec.badge_cls || 'badge-info';
                            const ssHtml = renderMediaGalleryHtml(sec.code, 'umum', mediaMap, '', 'Gambar Panduan Visual ' + sec.code + ' (0 PII &mdash; Klik gambar untuk perbesar)');
                            return '<div class="portal-doc-card mb-sec-card" id="mbCard_' + esc(sec.code) + '">' +
                                '<div class="card-head">' +
                                    '<div class="card-title-wrap">' +
                                        '<span class="kode-pill">' + esc(sec.code) + '</span> ' + esc(sec.title) +
                                    '</div>' +
                                    '<div class="card-head-actions">' +
                                        '<span class="badge badge-info">' + esc(sec.category || 'Umum') + '</span>' +
                                        (sec.badge ? '<span class="badge ' + esc(bCls) + '">' + esc(sec.badge) + '</span>' : '') +
                                        '<button type="button" class="btn-collapse-card no-print" data-collapse-card aria-expanded="true">&minus; Sembunyikan</button>' +
                                    '</div>' +
                                '</div>' +
                                '<div class="card-body-collapse">' +
                                    ((sec.audience || sec.prerequisites || sec.expected_result)
                                        ? '<div class="mb-meta-grid">' +
                                            (sec.audience ? '<div class="mb-meta-pill"><strong>Target Pembaca</strong>' + esc(sec.audience) + '</div>' : '') +
                                            (sec.prerequisites ? '<div class="mb-meta-pill"><strong>Prasyarat Sebelum Mulai</strong>' + formatMbInlineHtml(sec.prerequisites) + '</div>' : '') +
                                            (sec.expected_result ? '<div class="mb-meta-pill"><strong>Tanda Berhasil di Layar</strong>' + formatMbInlineHtml(sec.expected_result) + '</div>' : '') +
                                          '</div>'
                                        : '') +
                                    '<p class="mb-summary">' + formatMbInlineHtml(sec.summary || '') + '</p>' +
                                    (steps.length ? '<ol class="mb-steps-list">' + steps.map(renderStepItemHtml).join('') + '</ol>' : '') +
                                    ssHtml +
                                    (ssHtml ? '<div class="mb-zoom-hint no-print">Tip: Klik gambar di atas untuk memperbesar / Zoom-In ke detail tombolnya.</div>' : '') +
                                    (docAssets.length
                                        ? '<div class="mb-doc-assets"><div class="mb-doc-assets-title">Dokumen &amp; Aset Pendukung Terkait (' + docAssets.length + ' rujukan):</div>' +
                                            docAssets.map((da) => '<div class="mb-asset-row"><span class="mb-asset-tag">' + esc(da.type || 'DOK') + '</span> <b>' + esc(da.label || da.path || '') + '</b>' + (da.path ? ' <code>' + esc(da.path) + '</code>' : '') + (da.desc ? ' &mdash; <span>' + formatMbInlineHtml(da.desc) + '</span>' : '') + '</div>').join('') +
                                          '</div>'
                                        : '') +
                                    (notes.length ? '<div class="mb-note-box"><b>Catatan Penting &amp; Pemecahan Masalah:</b><ul>' + notes.map((n) => '<li>' + formatMbInlineHtml(n) + '</li>').join('') + '</ul></div>' : '') +
                                    (sec.jump_menu || sec.action_share || sec.external_url
                                        ? '<div class="mb-shortcut-row no-print">' +
                                            (sec.jump_menu ? '<button type="button" class="btn btn-sm btn-outline" data-mb-jump="' + esc(sec.jump_menu) + '">Buka Menu Terkait &rarr;</button>' : '') +
                                            (sec.action_share ? '<button type="button" class="btn btn-sm btn-primary" data-mb-share="' + esc(sec.action_share) + '">Buka Modal Share Builder</button>' : '') +
                                            (sec.external_url ? '<a class="btn btn-sm btn-success" href="' + esc(sec.external_url) + '" target="_blank" rel="noopener">Buka Tautan Tujuan &nearr;</a>' : '') +
                                          '</div>'
                                        : '') +
                                '</div>' +
                            '</div>';
                        }).join('')
                        : '<div class="panel-card">Tidak ada bab Manual Book yang cocok dengan kata kunci pencarian.</div>') +
                    ((modInv.length || projMods.length) && !q
                        ? '<div class="portal-doc-card mb-sec-card" id="mbProjectIndex">' +
                            '<div class="card-head">' +
                                '<div class="card-title-wrap"><span class="kode-pill tem">PETA LENGKAP MODUL</span> Inventaris Seluruh Modul SIMRS: Utama Asli vs Kombinasi vs Sandbox &amp; Portal (' + esc(envCounts.total || modInv.length) + ' Modul)</div>' +
                                '<div class="card-head-actions">' +
                                    '<span class="badge badge-env-utama">Utama: ' + esc(envCounts.utama_only || 0) + '</span>' +
                                    '<span class="badge badge-env-kombinasi">Kombinasi: ' + esc(envCounts.kombinasi || 0) + '</span>' +
                                    '<span class="badge badge-env-sandbox">Sandbox: ' + esc(envCounts.sandbox_only || 0) + '</span>' +
                                    '<span class="badge badge-env-spinoff">Spinoff: ' + esc(envCounts.spinoff_portal || 0) + '</span>' +
                                    '<button type="button" class="btn-collapse-card no-print" data-collapse-card aria-expanded="true">&minus; Sembunyikan</button>' +
                                '</div>' +
                            '</div>' +
                            '<div class="card-body-collapse">' +
                                '<p class="mb-summary">Peta di bawah mencakup <b>seluruh modul proyek SIM-RSJ-NEW</b> baik yang sudah berjalan di <b>Sistem Utama Asli</b>, yang berstatus <b>Kombinasi (Sandbox-Main Bridge / Hasil Merge)</b>, maupun yang baru ada <b>Hanya di Sandbox Pengembangan</b>, beserta aset <code>' + esc(projTotals.docs || 0) + ' Dok &bull; ' + esc(projTotals.code || 0) + ' Kode &bull; ' + esc(projTotals.screenshots || 0) + ' SS &bull; ' + esc(projTotals.doc_assets || 0) + ' PDF/Word</code>.</p>' +
                                (modInv.length
                                    ? '<div class="mb-env-bar no-print" id="mbEnvFilterBar">' +
                                        '<button type="button" class="mb-env-btn' + (!STATE.filters.mbEnv ? ' active' : '') + '" data-mb-env="">Semua (' + esc(envCounts.total || modInv.length) + ')</button>' +
                                        '<button type="button" class="mb-env-btn' + (STATE.filters.mbEnv === 'UTAMA_ONLY' ? ' active' : '') + '" data-mb-env="UTAMA_ONLY">Hanya di Utama (' + esc(envCounts.utama_only || 0) + ')</button>' +
                                        '<button type="button" class="mb-env-btn' + (STATE.filters.mbEnv === 'KOMBINASI' ? ' active' : '') + '" data-mb-env="KOMBINASI">Kombinasi Sandbox + Utama (' + esc(envCounts.kombinasi || 0) + ')</button>' +
                                        '<button type="button" class="mb-env-btn' + (STATE.filters.mbEnv === 'SANDBOX_ONLY' ? ' active' : '') + '" data-mb-env="SANDBOX_ONLY">Hanya di Sandbox (' + esc(envCounts.sandbox_only || 0) + ')</button>' +
                                        '<button type="button" class="mb-env-btn' + (STATE.filters.mbEnv === 'SPINOFF_PORTAL' ? ' active' : '') + '" data-mb-env="SPINOFF_PORTAL">Portal Web Spinoff (' + esc(envCounts.spinoff_portal || 0) + ')</button>' +
                                        '<input type="search" id="mbInvSearchInp" class="form-ctrl" style="min-width:210px; flex:1;" placeholder="Saring modul, controller (apotek, dokter, sb_mpp), atau folder..." value="' + esc(STATE.filters.mbInvSearch || '') + '">' +
                                      '</div>' +
                                      '<div class="mb-mod-grid" id="mbInvGrid">' +
                                        modInv.filter((it) => {
                                            if (STATE.filters.mbEnv && it.env_type !== STATE.filters.mbEnv) return false;
                                            const iq = (STATE.filters.mbInvSearch || '').trim().toLowerCase();
                                            if (!iq) return true;
                                            const hayInv = [it.name, it.env_label, it.substatus, it.description, (it.main_controllers || []).join(' '), (it.sandbox_dirs || []).join(' ')].join(' ').toLowerCase();
                                            return hayInv.includes(iq);
                                        }).map((it) => {
                                            const c = it.counts || {};
                                            const ctrls = Array.isArray(it.main_controllers) ? it.main_controllers : [];
                                            const sbs = Array.isArray(it.sandbox_dirs) ? it.sandbox_dirs : [];
                                            return '<div class="mb-mod-card" data-env-type="' + esc(it.env_type) + '">' +
                                                '<div class="mb-mod-head">' +
                                                    '<h4 style="flex:1; min-width:140px;">' + esc(it.name) + '</h4>' +
                                                    '<span class="badge ' + esc(it.env_cls || 'badge-muted') + '">' + esc(it.env_label) + '</span>' +
                                                '</div>' +
                                                '<div class="mb-mod-sub">' + esc(it.substatus || '') + '</div>' +
                                                '<div style="font-size:11.5px; color:#475569; margin-bottom:5px;">' + esc(it.description || '') + '</div>' +
                                                (ctrls.length ? '<div style="font-size:11px; color:#0f172a; margin-bottom:2px;"><b>Utama:</b> <code>application/controllers/' + esc(ctrls.join(', ')) + '</code></div>' : '') +
                                                (sbs.length ? '<div style="font-size:11px; color:#0f172a; margin-bottom:2px;"><b>Sandbox:</b> <code>ai_simrs/sandbox/active/' + esc(sbs.join(', ')) + '</code></div>' : '') +
                                                '<div class="mb-mod-stats">' +
                                                    (c.controllers ? '<span class="badge badge-info">Ctrl: ' + esc(c.controllers) + '</span>' : '') +
                                                    (c.views ? '<span class="badge badge-muted">View: ' + esc(c.views) + '</span>' : '') +
                                                    (c.models ? '<span class="badge badge-muted">Model: ' + esc(c.models) + '</span>' : '') +
                                                    (c.sandbox ? '<span class="badge badge-sedang">Sandbox/Web: ' + esc(c.sandbox) + '</span>' : '') +
                                                    (c.docs ? '<span class="badge badge-ok">Dok: ' + esc(c.docs) + '</span>' : '') +
                                                '</div>' +
                                            '</div>';
                                        }).join('') +
                                      '</div>'
                                    : '') +
                                (projMods.length
                                    ? '<details style="margin-top:14px;"><summary style="cursor:pointer; font-weight:700; font-size:12.5px; color:#0f766e;">Ringkasan 9 Domain Pengetahuan, Tabel Database, &amp; Inventaris Aset (' + projMods.length + ' Domain)</summary><div class="mb-mod-grid">' +
                                        projMods.map((pm) => '<div class="mb-mod-card">' +
                                            '<h4>' + esc(pm.label) + '</h4>' +
                                            '<div style="font-size:11.5px; color:#475569;">Pengguna: ' + esc(pm.audience || '-') + '</div>' +
                                            '<div class="mb-mod-stats">' +
                                                '<span class="badge badge-info">' + esc(pm.docs_count) + ' Catatan/Rancangan</span>' +
                                                '<span class="badge badge-muted">' + esc(pm.code_count) + ' Kode</span>' +
                                                '<span class="badge badge-ok">' + esc(pm.ss_count) + ' SS</span>' +
                                                '<span class="badge badge-sedang">' + esc(pm.asset_count) + ' PDF/Word</span>' +
                                            '</div>' +
                                            (Array.isArray(pm.db_tables) && pm.db_tables.length ? '<div style="font-size:11px; color:#334155;"><b>Tabel DB:</b> <code>' + esc(pm.db_tables.slice(0, 4).join('</code>, <code>')) + '</code></div>' : '') +
                                        '</div>').join('') +
                                      '</div></details>'
                                    : '') +
                            '</div>' +
                          '</div>'
                        : '') +
                '</div>';

            const inp = $('mbSearch');
            if (inp) {
                inp.addEventListener('input', () => {
                    STATE.filters.mbSearch = inp.value;
                    renderManualBookMenu(area);
                    const r = $('mbSearch');
                    if (r) { r.focus(); r.setSelectionRange(r.value.length, r.value.length); }
                });
            }
            if ($('mbCatFilter')) {
                $('mbCatFilter').addEventListener('change', (e) => {
                    STATE.filters.mbCat = e.target.value;
                    renderManualBookMenu(area);
                });
            }
            if ($('btnPrintManualBook')) {
                $('btnPrintManualBook').addEventListener('click', () => global.print());
            }
            area.querySelectorAll('[data-mb-toc]').forEach((b) => {
                b.addEventListener('click', () => {
                    const card = $('mbCard_' + b.getAttribute('data-mb-toc'));
                    if (card) {
                        if (card.classList.contains('is-collapsed')) {
                            card.classList.remove('is-collapsed');
                            const colBtn = card.querySelector('[data-collapse-card]');
                            if (colBtn) { colBtn.innerHTML = '&minus; Sembunyikan'; colBtn.setAttribute('aria-expanded', 'true'); }
                        }
                        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                });
            });
            area.querySelectorAll('[data-mb-jump]').forEach((b) => {
                b.addEventListener('click', () => navigate(b.getAttribute('data-mb-jump')));
            });
            area.querySelectorAll('[data-mb-share]').forEach((b) => {
                b.addEventListener('click', () => openShareBuilderModal(parseInt(b.getAttribute('data-mb-share'), 10) || 1));
            });
            area.querySelectorAll('.mb-sec-card .ss-img').forEach((imgEl) => {
                imgEl.addEventListener('click', () => {
                    const capEl = imgEl.parentElement ? imgEl.parentElement.querySelector('.ss-caption') : null;
                    openMbZoomModal(imgEl.src, imgEl.alt || 'Tangkapan Layar Panduan', capEl ? capEl.innerText : '');
                });
            });
            area.querySelectorAll('[data-mb-env]').forEach((b) => {
                b.addEventListener('click', () => {
                    STATE.filters.mbEnv = b.getAttribute('data-mb-env') || '';
                    renderManualBookMenu(area);
                    const p = $('mbProjectIndex');
                    if (p) p.scrollIntoView({ behavior: 'instant', block: 'start' });
                });
            });
            const invSearch = $('mbInvSearchInp');
            if (invSearch) {
                invSearch.addEventListener('input', () => {
                    STATE.filters.mbInvSearch = invSearch.value;
                    renderManualBookMenu(area);
                    const r2 = $('mbInvSearchInp');
                    if (r2) { r2.focus(); r2.setSelectionRange(r2.value.length, r2.value.length); }
                });
            }
            bindCardCollapseEvents(area);
        };

        renderInner(buildMediaMapFromVault(STATE.mediaVault));
        if (!STATE.mediaVault) {
            ensureMediaVault().then((v) => {
                if (STATE.activeMenu === 'manual_book') {
                    renderInner(buildMediaMapFromVault(v));
                }
            });
        }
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
                const prgs = (STATE.master.progres || []).map((p) => ({
                    cat: 'progres', id: p.kode_progres, code: p.kode_progres,
                    label: '[Progres ' + p.persentase + '%] ' + p.judul_progres
                }));
                const adrs = (STATE.master.keputusan || []).map((a) => ({
                    cat: 'keputusan', id: a.kode_keputusan, code: a.kode_keputusan,
                    label: a.judul_keputusan
                }));
                return prgs.concat(adrs);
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
                preChecked.add(list[0].id); // Default modul teratas (simrs-satusehat)
            }

            const curMode = (STATE.backend && STATE.backend.mode) || 'local_storage';
            const defSelfPkg = (curMode === 'local_storage');
            body.innerHTML =
                '<div class="sb-modal-two-col">' +
                    '<div><label style="display:block; font-weight:700; margin-bottom:4px;">1. Pilih Menu yang Dibagikan (Digit 1 PIN):</label>' +
                        '<select id="sbMenuCodeSel" class="form-ctrl" style="width:100%;">' +
                            Object.keys(MENU_DEFS).map((c) => '<option value="' + c + '"' + (Number(c) === curMenuCode ? ' selected' : '') + '>' + c + ' — ' + esc(MENU_DEFS[c].label) + '</option>').join('') +
                        '</select></div>' +
                    '<div><label style="display:block; font-weight:700; margin-bottom:4px;">Pratinjau PIN &amp; Alias Default:</label>' +
                        '<div id="sbPinPreview" class="sb-pin-preview-box">Menghitung...</div></div>' +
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
                '<div style="background:#f0f9ff; border:1px solid #bae6fd; border-radius:6px; padding:9px 10px; font-size:12px; margin-bottom:10px;">' +
                    '<b style="color:#0369a1; display:block; margin-bottom:4px;">4. Cara Pengiriman Link Share (Online Tanpa Push vs Backend):</b>' +
                    '<label style="display:block; cursor:pointer; margin-bottom:3px;">' +
                        '<input type="radio" name="sbDeliveryMode" value="server"' + (!defSelfPkg ? ' checked' : '') + (curMode === 'local_storage' ? ' disabled' : '') + '> ' +
                        (curMode === 'apps_script'
                            ? '<b>Mode Cloud Apps Script (<code>#share=</code>)</b> &mdash; Tersimpan di Google Sheets (0&times; push, dukung Gambar SS, Cabut Link, &amp; Komentar Lintas HP)'
                            : (curMode === 'local_php'
                                ? '<b>Mode Vault Lokal &amp; GitHub (<code>#share=</code>)</b> &mdash; Tersimpan di DB Lokal + <code>data/shares/*.enc</code> (mendukung Gambar SS &amp; Cabut Link; klik Push 1&times; agar aktif online)'
                                : '<span style="color:#64748b;"><b>Mode Server / Apps Script (<code>#share=</code>)</b> &mdash; Tidak aktif di web statis karena URL Apps Script belum dipasang.</span>')) +
                    '</label>' +
                    '<label style="display:block; cursor:pointer;">' +
                        '<input type="radio" name="sbDeliveryMode" value="self_pkg"' + (defSelfPkg ? ' checked' : '') + '> ' +
                        '<b>Mode Link Mandiri di URL (<code>#pkg=...</code> &bull; Tanpa Server &amp; 0&times; Push)</b> &mdash; Paket terenkripsi langsung ditempel di URL. Cocok untuk Generate langsung online di HP/web (disarankan hapus centang Gambar SS untuk Menu 1&ndash;4).' +
                    '</label>' +
                '</div>' +
                (curMenuCode === 1 || curMenuCode === 7
                    ? '<div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:10px; font-size:12.5px; display:flex; flex-direction:column; gap:6px;">' +
                        '<div><b>Opsi Konfirmasi RS &amp; Tampilan:</b> &nbsp; ' +
                        'Lampiran KRS-09: <select id="sbOptLamp" class="form-ctrl" style="padding:3px 6px;"><option value="ringkas">Ringkas</option><option value="lengkap">Lengkap (0 PII)</option><option value="off">Tanpa Lampiran</option></select> &nbsp; ' +
                        'Audiens: <select id="sbOptAud" class="form-ctrl" style="padding:3px 6px;"><option value="all">Semua (Manajemen + IT)</option><option value="nonteknis">Khusus Manajemen (Non-Teknis)</option><option value="teknis">Khusus Tim IT (Teknis)</option></select></div>' +
                        '<div><label><input type="checkbox" id="sbOptSs"' + (defSelfPkg ? '' : ' checked') + '> Sertakan Gambar SS</label> &nbsp; ' +
                        '<label><input type="checkbox" id="sbOptHl" checked> Sertakan Stabilo &amp; Catatan Pemilik</label></div>' +
                        '<div id="sbPkgSsHint" class="hidden" style="font-size:11.5px; color:#b45309;">Tip Mode <code>#pkg=</code>: Hapus centang Gambar SS bila memilih banyak item agar panjang URL tetap aman dikirim &amp; disingkat.</div>' +
                        '<div><label style="font-weight:700; color:#0f766e;"><input type="checkbox" id="sbOptAllowAnn" checked> Izinkan Peserta Rapat Menstabilo &amp; Menambah Catatan / Komentar (Wajib Nama &amp; Unit Kerja)</label></div></div>'
                    : '<div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:10px; font-size:12.5px; display:flex; flex-direction:column; gap:6px;">' +
                        (curMenuCode === 6
                            ? '<div style="background:#ecfdf5; border:1px solid #86efac; border-radius:5px; padding:7px 9px;">' +
                                '<b style="color:#065f46; display:block; margin-bottom:4px;">Opsi Keamanan Link Web SATUSEHAT / UAT:</b>' +
                                '<label style="margin-right:14px; cursor:pointer; display:block; margin-bottom:3px;"><input type="radio" name="sbPinMode" value="pin" checked> <b>Paket Share Terenkripsi Portal Terpadu (+ PIN 6 Digit)</b> (Komentar Rapat &amp; Buka Otomatis Iframe)</label>' +
                                '<label style="cursor:pointer; display:block;"><input type="radio" name="sbPinMode" value="no_pin"> <b>Gunakan 1 URL Sama <code>simrs-satusehat</code></b> (Saat ini: <b>' + (STATE.satusehatPolicy && STATE.satusehatPolicy.require_pin ? 'Wajib PIN AES-256-GCM' : 'Tanpa PIN') + '</b> &mdash; ikuti pengaturan PIN Menu 6)</label>' +
                              '</div>'
                            : '') +
                        '<div>Audiens: <select id="sbOptAud" class="form-ctrl" style="padding:3px 6px;"><option value="all">Semua (Manajemen + IT)</option><option value="nonteknis">Khusus Manajemen (Non-Teknis)</option><option value="teknis">Khusus Tim IT (Teknis)</option></select> &nbsp; ' +
                        '<label><input type="checkbox" id="sbOptSs"' + (defSelfPkg && curMenuCode !== 6 ? '' : ' checked') + '> Sertakan Gambar SS</label> &nbsp; ' +
                        '<label><input type="checkbox" id="sbOptHl" checked> Sertakan Stabilo &amp; Catatan Pemilik</label></div>' +
                        '<div id="sbPkgSsHint" class="hidden" style="font-size:11.5px; color:#b45309;">Tip Mode <code>#pkg=</code>: Hapus centang Gambar SS bila memilih banyak item agar ukuran paket tetap muat di URL.</div>' +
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
                    el.innerHTML =
                        '<div class="sb-pin-preview-line1">' + esc(pinRes.pin) + ' <small>(Menu ' + esc(curMenuCode) + ' &bull; Urut #' + esc(pinRes.seq_no) + ')</small></div>' +
                        (pinRes.default_alias ? '<div class="sb-pin-preview-line2">Alias: <code>' + esc(pinRes.default_alias) + '</code></div>' : '');
                } else {
                    el.textContent = (pinRes && pinRes.error) ? pinRes.error : 'Gagal hitung PIN';
                }
            });

            const syncPkgHint = () => {
                const delivEl = body.querySelector('input[name="sbDeliveryMode"]:checked');
                const hintEl = $('sbPkgSsHint');
                if (hintEl) hintEl.classList.toggle('hidden', !(delivEl && delivEl.value === 'self_pkg'));
            };
            body.querySelectorAll('input[name="sbDeliveryMode"]').forEach((r) => r.addEventListener('change', syncPkgHint));
            syncPkgHint();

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
        const optSs = $('sbOptSs') ? $('sbOptSs').checked : true;
        const optHl = $('sbOptHl') ? $('sbOptHl').checked : true;
        const optAllowAnn = $('sbOptAllowAnn') ? $('sbOptAllowAnn').checked : true;
        const optAud = $('sbOptAud') ? $('sbOptAud').value : 'all';
        const pinModeEl = body.querySelector('input[name="sbPinMode"]:checked');
        const optPinMode = pinModeEl ? pinModeEl.value : 'pin';
        const delivEl = body.querySelector('input[name="sbDeliveryMode"]:checked');
        const deliveryMode = delivEl ? delivEl.value : 'server';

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
                    allow_participant_annotations: optAllowAnn,
                    audience_mode: optAud,
                    pin_mode: optPinMode
                },
                konfirmasi_rs: [],
                lampiran_krs09: null,
                media_items: {},
                temuan: [],
                progres: [],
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
            const prgIds = new Set(chosen.filter((x) => x.cat === 'progres').map((x) => x.id));
            if (prgIds.size) {
                pkg.progres = (STATE.master.progres || []).filter((p) => prgIds.has(p.kode_progres));
                prgIds.forEach((sc) => scopeSet.add(sc));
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
                if (uatIds.has('simrs-satusehat')) {
                    const ssPin = getSatusehatUnlockPin();
                    if (ssPin) pkg.satusehat_pin = ssPin;
                }
            }
            if (chosen.some((x) => x.cat === 'sak_3s')) {
                pkg.sak_3s = STATE.master.sak_3s;
            }
            if (optHl) {
                pkg.highlights = STATE.highlights.filter((h) => scopeSet.has(String(h.scope_code)));
            }

            const tasks = [];
            if (optSs && scopeSet.size) {
                tasks.push(ensureMediaVault().then((mv) => {
                    const meta = STATE.master.media_meta || {};
                    scopeSet.forEach((sc) => {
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
                    const isNoPinDirect = Boolean(pkg && pkg.options && pkg.options.pin_mode === 'no_pin' && Array.isArray(pkg.uat_modules) && pkg.uat_modules.length === 1);
                    const isSelfPkg = !isNoPinDirect && (deliveryMode === 'self_pkg');
                    let localTargetUrl = getPortalBaseUrl(false) + '#share=' + pinInfo.share_id;
                    let onlineTargetUrl = getPortalBaseUrl(true) + '#share=' + pinInfo.share_id;
                    let selfPkgLen = 0;

                    if (isSelfPkg) {
                        const pkgTok = global.TestPortalCrypto.encodeEnvelopeToUrlToken(env);
                        selfPkgLen = pkgTok.length;
                        if (selfPkgLen > 16000) {
                            throw new Error('Ukuran paket terenkripsi (' + Math.round(selfPkgLen / 1024 * 10) / 10 + ' KB) terlalu besar untuk URL mandiri #pkg=. Hapus centang "Sertakan Gambar SS", kurangi item, atau gunakan Google Apps Script / Vault Push.');
                        }
                        localTargetUrl = getPortalBaseUrl(false) + '#pkg=' + pkgTok;
                        onlineTargetUrl = getPortalBaseUrl(true) + '#pkg=' + pkgTok;
                    }

                    const saveReq = {
                        share_id: pinInfo.share_id,
                        share_pin: pinInfo.pin,
                        menu_code: menuCode,
                        menu_key: MENU_DEFS[menuCode].key,
                        menu_label: MENU_DEFS[menuCode].label,
                        share_date: pinInfo.share_date,
                        seq_no: pinInfo.seq_no,
                        menu_seq_no: pinInfo.menu_seq_no || 1,
                        recipient_label: recipient,
                        selected_items: chosen,
                        item_count: chosen.length,
                        share_options: Object.assign({}, pkg.options, { delivery_mode: isSelfPkg ? 'self_pkg' : deliveryMode }),
                        target_url: isSelfPkg ? ('#pkg=MANDIRI-' + pinInfo.share_id) : localTargetUrl,
                        short_url: '',
                        custom_slug: pinInfo.default_alias || '',
                        encrypted_envelope: JSON.stringify(env)
                    };
                    if (isSelfPkg && STATE.backend && STATE.backend.mode === 'local_storage') {
                        return STATE.backend.createShare(saveReq).then(() => {
                            renderShareResultStep(pinInfo, saveReq, localTargetUrl, onlineTargetUrl, chosen, pkg, { isSelfPkg: true, selfPkgLen: selfPkgLen });
                        });
                    }
                    return STATE.backend.createShare(saveReq).then((saveRes) => {
                        if (!saveRes || !saveRes.ok) {
                            throw new Error((saveRes && saveRes.error) || 'Gagal menyimpan paket share.');
                        }
                        renderShareResultStep(pinInfo, saveReq, localTargetUrl, onlineTargetUrl, chosen, pkg, { isSelfPkg: isSelfPkg, selfPkgLen: selfPkgLen });
                    });
                });
            });
        }).catch((err) => {
            genBtn.disabled = false;
            genBtn.textContent = 'Generate PIN 6 Digit & Enkripsi Paket Share';
            alert(err.message || String(err));
        });
    }

    function renderShareResultStep(pinInfo, saveReq, localTargetUrl, onlineTargetUrl, chosen, pkg, extraMeta) {
        const body = $('shareModalBody');
        const foot = $('shareModalFoot');
        const isSelfPkg = Boolean((extraMeta && extraMeta.isSelfPkg) || (localTargetUrl && localTargetUrl.indexOf('#pkg=') !== -1));
        const selfPkgLen = (extraMeta && extraMeta.selfPkgLen) || 0;
        const isNoPinDirect = Boolean(pkg && pkg.options && pkg.options.pin_mode === 'no_pin' && Array.isArray(pkg.uat_modules) && pkg.uat_modules.length === 1);
        const directMod = isNoPinDirect ? pkg.uat_modules[0] : null;
        const isDirectSatusehatPin = Boolean(isNoPinDirect && directMod && directMod.id === 'simrs-satusehat' && STATE.satusehatPolicy && STATE.satusehatPolicy.require_pin);
        const directSatusehatPinVal = isDirectSatusehatPin ? getSatusehatUnlockPin() : '';
        const effLocalUrl = directMod ? pickDirectUrl(directMod, false) : localTargetUrl;
        const effOnlineUrl = directMod ? pickDirectUrl(directMod, true) : onlineTargetUrl;
        const slugHelper = global.PortalSlugHelper || {
            menuSlugPrefix: (m) => ({ 1: 'konfirmasi', 2: 'temuan', 3: 'keputusan', 4: 'audit', 5: 'sak', 6: 'uat', 7: 'paket' }[m] || 'paket'),
            sanitizeCustomAlias: (v) => String(v || '').trim().toLowerCase().replace(/_/g, '-').replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30)
        };
        const prefix = pinInfo.menu_prefix || slugHelper.menuSlugPrefix(pinInfo.menu_code);
        const seqNum = Number(pinInfo.menu_seq_no || 1);
        const seqStr = pinInfo.menu_seq_str || String(seqNum).padStart(3, '0');
        const defaultAlias = pinInfo.default_alias || ('rsj-' + prefix + seqStr);
        const mmdd = String(pinInfo.pin || '').slice(1, 5) || '0000';
        const sidTokenHint = String(pinInfo.share_id || '').replace(/^SH-/, '').slice(0, 4).toLowerCase() || 'tok';
        const suggestions = [
            { alias: defaultAlias, desc: 'Default Menu' },
            { alias: 'rsj-' + prefix + seqStr + '-' + mmdd, desc: 'Dengan Tgl' },
            { alias: 'rsj-' + prefix + '-' + sidTokenHint, desc: 'Kode Token' },
            { alias: prefix + seqStr + '-rsj', desc: 'Akronim' }
        ];

        let useOnlineForShare = Boolean(STATE.meta && STATE.meta.github_pages_url) || !isLocalEnv();
        let currentShortUrl = '';
        let currentAlias = defaultAlias;
        let lastShortStatusHtml = '';

        const draw = () => {
            const activeUrl = useOnlineForShare ? effOnlineUrl : effLocalUrl;
            const labels = chosen.map((x) => (x.code ? x.code + ' - ' : '') + x.label);
            const waObj = global.buildWhatsAppShareUrl({
                menuLabel: saveReq.menu_label,
                recipient: saveReq.recipient_label,
                itemLabels: labels,
                longUrl: activeUrl,
                shortUrl: currentShortUrl,
                pin: isNoPinDirect ? directSatusehatPinVal : pinInfo.pin,
                pinLabel: isDirectSatusehatPin ? 'PIN Akses 1-URL SATUSEHAT' : ''
            });
            const previewClean = slugHelper.sanitizeCustomAlias(currentAlias) || defaultAlias;
            const suggHtml = suggestions.map((sg) =>
                '<div style="display:inline-flex; align-items:center; gap:5px; background:#f1f5f9; border:1px solid #cbd5e1; border-radius:6px; padding:4px 7px; font-size:11.5px;">' +
                    '<span><b>' + esc(sg.alias) + '</b> <span style="color:#64748b;">(' + esc(sg.desc) + ')</span></span>' +
                    '<button type="button" class="btn btn-sm btn-outline" style="padding:2px 7px; font-size:11px;" data-apply-alias="' + esc(sg.alias) + '">Terapkan</button>' +
                '</div>'
            ).join('');

            body.innerHTML =
                '<div style="text-align:center; padding:10px 0 14px;">' +
                    (isNoPinDirect
                        ? (isDirectSatusehatPin
                            ? '<div style="font-size:12px; color:#b45309; font-weight:700;">MODE 1-URL WAJIB PIN (TERENKRIPSI AES-256-GCM &bull; JSON POLOS DIHAPUS)</div>' +
                              '<div class="pin-hero" style="font-size:24px; letter-spacing:3px;">' + esc(directSatusehatPinVal || 'WAJIB PIN') + '</div>' +
                              '<div style="font-size:12px; color:#475569;">ID Log: <b>' + esc(pinInfo.share_id) + '</b> &bull; Tautan 1-URL ke <code>' + esc(directMod.id) + '</code> (otomatis minta Nama, Unit, &amp; PIN ini; dapat diubah ke Tanpa PIN kapan saja di Menu 6)</div>'
                            : '<div style="font-size:12px; color:#0369a1; font-weight:700;">MODE 1-URL SAAT INI TANPA PIN (TERCATAT DI LOG DISTRIBUSI)</div>' +
                              '<div class="pin-hero" style="font-size:20px; letter-spacing:1px;">TANPA PIN (0 PII)</div>' +
                              '<div style="font-size:12px; color:#475569;">ID Log: <b>' + esc(pinInfo.share_id) + '</b> &bull; Tautan mengarah langsung ke <code>' + esc(directMod.id) + '</code> (jika nanti diatur Wajib PIN di Menu 6, URL yang sama otomatis terkunci)</div>')
                        : (isSelfPkg
                            ? '<div style="font-size:12px; color:#0f766e; font-weight:700;">LINK MANDIRI TERENKRIPSI #pkg= (LANGSUNG JALAN ONLINE &bull; 0&times; PUSH &bull; TANPA SERVER)</div>' +
                              '<div class="pin-hero">' + esc(pinInfo.pin) + '</div>' +
                              '<div style="font-size:12px; color:#475569;">Ukuran Token URL: <b>' + esc(selfPkgLen || activeUrl.length) + ' karakter</b> (Terpisah dari PIN) &bull; Langsung bisa dibuka di HP/perangkat mana saja tanpa push!</div>'
                            : '<div style="font-size:12px; color:#166534; font-weight:700;">PAKET SHARE TERENKRIPSI &amp; TERCATAT DI LOG</div>' +
                              '<div class="pin-hero">' + esc(pinInfo.pin) + '</div>' +
                              '<div style="font-size:12px; color:#475569;">Token URL: <code>' + esc(pinInfo.share_id) + '</code> (Acak non-PIN) &bull; Digit 1: Menu ' + esc(pinInfo.menu_code) + ' &bull; Tgl: ' + esc(pinInfo.pin.slice(1, 5)) + ' &bull; #' + esc(pinInfo.seq_no) + '</div>')) +
                '</div>' +
                '<div class="panel-card" style="background:#f8fafc; margin-bottom:12px;">' +
                    '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">' +
                        '<b>Tautan Paket Share:</b>' +
                        '<label style="font-size:12px; cursor:pointer;"><input type="checkbox" id="chkUseOnlineUrl"' + (useOnlineForShare ? ' checked' : '') + '> Gunakan URL GitHub Pages (untuk uji Penyingkat URL / Share Publik)</label>' +
                    '</div>' +
                    '<input type="text" id="srTargetUrl" class="form-ctrl" style="width:100%; font-size:12px; margin-bottom:10px;" readonly value="' + esc(activeUrl) + '">' +
                    '<div style="border-top:1px dashed #cbd5e1; padding-top:10px; margin-bottom:8px;">' +
                        '<label for="srCustomAliasInp" style="display:block; font-size:12px; font-weight:700; margin-bottom:4px;">Alias URL Pendek Kustom (TinyURL) &mdash; Urutan Menu #' + esc(seqStr) + ':</label>' +
                        '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
                            '<input type="text" id="srCustomAliasInp" class="form-ctrl" style="flex:1; min-width:200px; font-size:13px;" maxlength="30" value="' + esc(currentAlias) + '" placeholder="' + esc(defaultAlias) + '">' +
                            '<span style="font-size:11.5px; color:#475569;">Pratinjau: <code id="srAliasPreviewUrl">https://tinyurl.com/' + esc(previewClean) + '</code></span>' +
                        '</div>' +
                        '<div style="font-size:11px; color:#64748b; margin:4px 0 8px;">Bisa diubah bebas (huruf kecil, angka, tanda hubung <code>-</code>, min 5 karakter). Tanda <code>_</code> otomatis disesuaikan ke <code>-</code> untuk TinyURL.</div>' +
                        '<div id="srQuickSuggestions" style="background:#ffffff; border:1px solid #cbd5e1; border-radius:6px; padding:8px; margin-bottom:8px;">' +
                            '<div style="font-size:11.5px; font-weight:700; color:#334155; margin-bottom:6px;">Saran Cepat (klik Terapkan untuk mengisi otomatis):</div>' +
                            '<div style="display:flex; flex-wrap:wrap; gap:6px;">' + suggHtml + '</div>' +
                        '</div>' +
                    '</div>' +
                    '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
                        '<button type="button" id="btnRunShortenerCustom" class="btn btn-sm btn-primary">Perpendek URL (Pakai Alias)</button>' +
                        '<button type="button" id="btnRunShortenerRandom" class="btn btn-sm btn-outline">Perpendek Acak</button>' +
                        '<span id="srShortStatus" style="font-size:12px; color:#475569;">' +
                            (currentShortUrl ? ('Link Pendek: <b>' + esc(currentShortUrl) + '</b>') : (lastShortStatusHtml || 'Belum dipendekkan')) +
                        '</span>' +
                    '</div>' +
                '</div>' +
                (isLocalEnv() && STATE.backend && STATE.backend.mode === 'local_php' && !isNoPinDirect && !isSelfPkg
                    ? '<div class="panel-card" style="background:#ecfdf5; border:1px solid #86efac; margin-bottom:10px; padding:9px 12px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">' +
                        '<div style="font-size:12px; color:#065f46;"><b>Agar link GitHub Pages di atas langsung bisa dibuka dari HP/perangkat lain:</b> berkas <code>data/shares/' + esc(pinInfo.share_id) + '.enc</code> sudah dibuat lokal, klik Push agar ikut terbit ke GitHub Pages.</div>' +
                        '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
                            '<button type="button" id="btnPushStaticShare" class="btn btn-sm btn-success">Push Paket Share ke GitHub Pages</button>' +
                            '<span id="srPushStaticStatus" style="font-size:11.5px; color:#334155;"></span>' +
                        '</div>' +
                      '</div>'
                    : '') +
                '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:4px;">' +
                    '<label style="font-weight:700; margin:0;">Pratinjau Pesan WhatsApp:</label>' +
                    (currentShortUrl
                        ? '<span style="font-size:11.5px; font-weight:700; color:#166534;">&#10004; Link Pendek Aktif di Pesan WA: ' + esc(currentShortUrl) + '</span>'
                        : '<span style="font-size:11px; color:#b45309;">Klik "Perpendek URL (Pakai Alias)" di atas agar link pendek masuk ke pesan WA.</span>') +
                '</div>' +
                '<textarea id="srWaPreview" class="form-ctrl" rows="6" style="width:100%; font-size:12px;" readonly>' + esc(waObj.message) + '</textarea>';

            foot.innerHTML =
                '<a href="' + esc(effLocalUrl) + '" target="_blank" class="btn btn-outline">Uji Buka Paket</a>' +
                '<button type="button" id="btnCopyWaMsg" class="btn btn-outline">Salin Pesan + PIN</button>' +
                '<a href="' + esc(waObj.waUrl) + '" target="_blank" rel="noopener" class="btn btn-success">Bagikan ke WhatsApp</a>' +
                '<button type="button" id="btnDoneShare" class="btn btn-primary">Selesai</button>';

            $('chkUseOnlineUrl').addEventListener('change', (e) => {
                useOnlineForShare = e.target.checked;
                currentShortUrl = '';
                lastShortStatusHtml = '';
                draw();
            });

            const pushStaticBtn = $('btnPushStaticShare');
            if (pushStaticBtn) {
                pushStaticBtn.addEventListener('click', () => {
                    const stEl = $('srPushStaticStatus');
                    pushStaticBtn.disabled = true;
                    pushStaticBtn.textContent = 'Mengunggah ke GitHub Pages...';
                    if (stEl) stEl.textContent = '';
                    STATE.backend.pushSharesToGitHub().then((r) => {
                        if (r && r.ok) {
                            pushStaticBtn.textContent = '\u2714 Terbit ke GitHub Pages';
                            if (stEl) stEl.innerHTML = '<span style="color:#166534; font-weight:700;">OK (' + esc(r.exported || 0) + ' vault, sha ' + esc(r.commit_sha || '') + ') &bull; Tunggu ~30 detik agar GitHub Pages aktif.</span>';
                        } else {
                            pushStaticBtn.disabled = false;
                            pushStaticBtn.textContent = 'Push Paket Share ke GitHub Pages';
                            if (stEl) stEl.innerHTML = '<span style="color:#b91c1c;">Gagal: ' + esc((r && r.error) || 'Cek koneksi GitHub') + '</span>';
                        }
                    }).catch((err) => {
                        pushStaticBtn.disabled = false;
                        pushStaticBtn.textContent = 'Push Paket Share ke GitHub Pages';
                        if (stEl) stEl.innerHTML = '<span style="color:#b91c1c;">Error: ' + esc(err && err.message ? err.message : String(err)) + '</span>';
                    });
                });
            }

            const aliasInp = $('srCustomAliasInp');
            const previewEl = $('srAliasPreviewUrl');
            if (aliasInp) {
                aliasInp.addEventListener('input', () => {
                    currentAlias = aliasInp.value;
                    const cln = slugHelper.sanitizeCustomAlias(currentAlias) || defaultAlias;
                    if (previewEl) previewEl.textContent = 'https://tinyurl.com/' + cln;
                });
            }

            body.querySelectorAll('[data-apply-alias]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const picked = btn.getAttribute('data-apply-alias') || defaultAlias;
                    currentAlias = picked;
                    if (aliasInp) aliasInp.value = picked;
                    if (previewEl) previewEl.textContent = 'https://tinyurl.com/' + picked;
                    const box = $('srQuickSuggestions');
                    if (box) box.style.borderColor = '#2563eb';
                });
            });

            const runShorten = (aliasToUse, isCustom) => {
                const st = $('srShortStatus');
                const box = $('srQuickSuggestions');
                if (box) box.style.borderColor = '#cbd5e1';
                st.textContent = isCustom ? 'Memendekkan URL dengan alias kustom...' : 'Memendekkan URL secara acak...';
                STATE.backend.shortenUrl(activeUrl, aliasToUse).then((r) => {
                    if (r && r.ok && r.short_url) {
                        currentShortUrl = r.short_url;
                        const usedSlug = isCustom ? (r.alias_used || slugHelper.sanitizeCustomAlias(aliasToUse)) : '';
                        if (usedSlug) currentAlias = usedSlug;
                        saveReq.short_url = r.short_url;
                        if (usedSlug) saveReq.custom_slug = usedSlug;
                        STATE.backend.updateShareShortUrl(pinInfo.share_id, r.short_url, usedSlug);
                        lastShortStatusHtml = '';
                        draw();
                    } else {
                        const errMsg = (r && r.error) || 'Gagal memendekkan URL';
                        const isTaken = Boolean(r && r.alias_taken);
                        if (isTaken && box) {
                            box.style.borderColor = '#dc2626';
                        }
                        lastShortStatusHtml = '<div style="margin-top:6px; padding:6px 8px; border-radius:6px; background:#fef2f2; border:1px solid #fecaca; color:#b91c1c;">' +
                            esc(errMsg) +
                            (isTaken ? ' <b>Pilih salah satu Saran Cepat di atas atau ubah alias Anda.</b>' : '') +
                        '</div>';
                        st.innerHTML = lastShortStatusHtml;
                    }
                });
            };

            $('btnRunShortenerCustom').addEventListener('click', () => {
                const rawVal = aliasInp ? aliasInp.value.trim() : defaultAlias;
                const cleanVal = slugHelper.sanitizeCustomAlias(rawVal);
                if (!cleanVal) {
                    const st = $('srShortStatus');
                    st.innerHTML = '<span style="color:#b91c1c;">Isi alias kustom minimal 5 karakter (contoh: ' + esc(defaultAlias) + ') atau gunakan Perpendek Acak.</span>';
                    return;
                }
                if (aliasInp && cleanVal !== rawVal) {
                    aliasInp.value = cleanVal;
                    currentAlias = cleanVal;
                    if (previewEl) previewEl.textContent = 'https://tinyurl.com/' + cleanVal;
                }
                runShorten(cleanVal, true);
            });

            $('btnRunShortenerRandom').addEventListener('click', () => {
                runShorten('', false);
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
                    const isMine = (global.PortalIdentity && typeof global.PortalIdentity.isSameParticipant === 'function')
                        ? global.PortalIdentity.isSameParticipant(c, STATE.participant)
                        : Boolean(c.client_uid && c.client_uid === myUid);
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
                    STATE.backend.deleteShareAnnotation(shareId, uid, STATE.participant.client_uid, false, STATE.participant).then((res) => {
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
            '<input type="text" id="swPartUnit" class="form-ctrl" style="width:100%;" autocomplete="off" autocorrect="off" spellcheck="false" value="' + esc(STATE.participant.unit) + '"></div>';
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

        const hasPrintDocs = (pkg.konfirmasi_rs && pkg.konfirmasi_rs.length) || (pkg.temuan && pkg.temuan.length) || (pkg.progres && pkg.progres.length) || (pkg.keputusan && pkg.keputusan.length);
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
            html += '<div class="rec-ctrl-bar">' +
                '<div class="rec-ctrl-group">' +
                    '<label class="rec-chk-lbl"><input type="checkbox" id="chkRecHlActive"' + (STATE.showHl ? ' checked' : '') + '> <b>Highlight / Stabilo</b></label>' +
                    '<span class="rec-sub-chks">' +
                        '<label><input type="checkbox" id="chkRecHlSelf"' + (STATE.showSelfHl ? ' checked' : '') + '> Sendiri</label>' +
                        '<label><input type="checkbox" id="chkRecHlAll"' + (STATE.showOtherHl ? ' checked' : '') + '> Semua</label>' +
                    '</span>' +
                    (allowAnn
                        ? '<span id="hlStatusBadge" class="status-pill" style="background:#1e293b; color:#86efac; border-color:#475569;">Siap</span>'
                        : '<span class="status-pill">Mode Baca Saja</span>') +
                '</div>' +
                '<div class="rec-ctrl-group">' +
                    '<label class="rec-chk-lbl"><input type="checkbox" id="chkRecNotesActive"' + (STATE.showNotes ? ' checked' : '') + '> <b>Catatan</b></label>' +
                '</div>' +
                '<div class="rec-ctrl-group">' +
                    '<label class="rec-chk-lbl"><input type="checkbox" id="chkRecLampiran"' + (STATE.showLampiran ? ' checked' : '') + '> <b>Lampiran</b></label>' +
                '</div>' +
                '<div class="rec-ctrl-group">' +
                    '<label class="rec-chk-lbl"><input type="checkbox" id="chkRecPenjelasan"' + (STATE.showPenjelasan ? ' checked' : '') + '> <b>Penjelasan</b></label>' +
                    '<select id="selRecPenjelasanMode" class="rec-select"' + (!STATE.showPenjelasan ? ' disabled' : '') + '>' +
                        '<option value="nonteknis"' + (STATE.audienceMode === 'nonteknis' ? ' selected' : '') + '>Manajemen</option>' +
                        '<option value="all"' + (STATE.audienceMode === 'all' ? ' selected' : '') + '>Semua</option>' +
                        '<option value="teknis"' + (STATE.audienceMode === 'teknis' ? ' selected' : '') + '>Teknis</option>' +
                    '</select>' +
                '</div>' +
            '</div>';
        }
        html += '</div>';

        if (hasPrintDocs) {
            const mediaByScope = {};
            Object.values(pkg.media_items || {}).forEach((m) => {
                if (!mediaByScope[m.scope_code]) mediaByScope[m.scope_code] = [];
                mediaByScope[m.scope_code].push(m);
            });
            html += '<div class="print-sheet"><div class="doc-header"><div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">' +
                '<div><h2>' + esc(pkg.menu_label) + '</h2>' +
                '<div class="meta-line">ID Paket: <b>' + esc(shareRow.share_id) + '</b> &bull; Dibuat: ' + esc(pkg.created_at_wib || '-') +
                ' &bull; Dibuka oleh: <b>' + esc(STATE.participant.name + ' (' + STATE.participant.unit + ')') + '</b></div></div>' +
                '<button type="button" class="btn btn-sm btn-outline no-print" data-toggle-all-cards>&minus; Sembunyikan Semua</button>' +
                '</div></div>';
            if (pkg.konfirmasi_rs && pkg.konfirmasi_rs.length) {
                html += pkg.konfirmasi_rs.map((it, i) => buildKonfirmasiCardHtml(it, i, pkg.konfirmasi_rs.length, mediaByScope, false, true)).join('');
                if (pkg.lampiran_krs09) {
                    html += '<div class="lampiran-wrap">' + buildLampiranKrs09Html(pkg.lampiran_krs09, (pkg.options && pkg.options.lampiran) || 'ringkas') + '</div>';
                }
            }
            if (pkg.temuan && pkg.temuan.length) {
                html += pkg.temuan.map((it, i) => buildTemuanCardHtml(it, i, pkg.temuan.length, mediaByScope, false)).join('');
            }
            if (pkg.progres && pkg.progres.length) {
                html += '<div class="progres-sub-heading">Progres Pengerjaan &amp; Roadmap Aktif</div>' +
                    pkg.progres.map((it, i) => buildProgresCardHtml(it, i, pkg.progres.length, mediaByScope, false)).join('');
            }
            if (pkg.keputusan && pkg.keputusan.length) {
                html += pkg.keputusan.map((it, i) => buildKeputusanCardHtml(it, i, pkg.keputusan.length, mediaByScope, false)).join('');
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
        bindCardCollapseEvents(area);

        if (hasPrintDocs) {
            const modKey = (pkg.konfirmasi_rs && pkg.konfirmasi_rs.length) ? 'konfirmasi_rs' : ((pkg.temuan && pkg.temuan.length) ? 'temuan_permasalahan' : ((pkg.progres && pkg.progres.length) ? 'progres_kerja' : 'keputusan_perubahan'));
            initHighlighterFor(modKey, !allowAnn, true, allowAnn ? {
                authorName: STATE.participant.name,
                authorUnit: STATE.participant.unit,
                storageAdapter: STATE.backend.createShareHighlighterAdapter(shareRow.share_id, STATE.participant)
            } : {});

            if (allowAnn && STATE.highlighter && typeof STATE.highlighter.setStabiloMode === 'function') {
                STATE.highlighter.setStabiloMode(STATE.showHl);
            }

            const chkHl = $('chkRecHlActive');
            const chkSelf = $('chkRecHlSelf');
            const chkAll = $('chkRecHlAll');
            const chkNotes = $('chkRecNotesActive');
            const chkLamp = $('chkRecLampiran');
            const chkPenj = $('chkRecPenjelasan');
            const selPenj = $('selRecPenjelasanMode');

            if (chkHl) {
                chkHl.addEventListener('change', () => {
                    STATE.showHl = chkHl.checked;
                    if (STATE.showHl && !STATE.showSelfHl && !STATE.showOtherHl && chkSelf) {
                        chkSelf.checked = true;
                        STATE.showSelfHl = true;
                        if (STATE.highlighter && STATE.highlighter.setSelfVisibility) STATE.highlighter.setSelfVisibility(true);
                    }
                    document.body.classList.toggle('sb-hl-hidden', !STATE.showHl);
                    if (STATE.highlighter && STATE.highlighter.setVisibility) {
                        STATE.highlighter.setVisibility(STATE.showHl);
                    }
                    if (allowAnn && STATE.highlighter && STATE.highlighter.setStabiloMode) {
                        STATE.highlighter.setStabiloMode(STATE.showHl);
                    }
                });
            }
            if (chkSelf) {
                chkSelf.addEventListener('change', () => {
                    STATE.showSelfHl = chkSelf.checked;
                    if (!STATE.showSelfHl && chkAll && chkAll.checked) {
                        chkAll.checked = false;
                        STATE.showOtherHl = false;
                        if (STATE.highlighter && STATE.highlighter.setOthersVisibility) STATE.highlighter.setOthersVisibility(false);
                    } else if (STATE.showSelfHl && chkHl && !chkHl.checked) {
                        chkHl.checked = true;
                        STATE.showHl = true;
                        if (STATE.highlighter && STATE.highlighter.setVisibility) STATE.highlighter.setVisibility(true);
                        if (allowAnn && STATE.highlighter && STATE.highlighter.setStabiloMode) STATE.highlighter.setStabiloMode(true);
                    }
                    document.body.classList.toggle('sb-self-hl-hidden', !STATE.showSelfHl);
                    if (STATE.highlighter && STATE.highlighter.setSelfVisibility) {
                        STATE.highlighter.setSelfVisibility(STATE.showSelfHl);
                    }
                });
            }
            if (chkAll) {
                chkAll.addEventListener('change', () => {
                    const on = chkAll.checked;
                    STATE.showOtherHl = on;
                    if (on) {
                        STATE.showSelfHl = true;
                        if (chkSelf) chkSelf.checked = true;
                        if (chkHl && !chkHl.checked) {
                            chkHl.checked = true;
                            STATE.showHl = true;
                            if (STATE.highlighter && STATE.highlighter.setVisibility) STATE.highlighter.setVisibility(true);
                            if (allowAnn && STATE.highlighter && STATE.highlighter.setStabiloMode) STATE.highlighter.setStabiloMode(true);
                        }
                        if (STATE.highlighter && STATE.highlighter.setSelfVisibility) STATE.highlighter.setSelfVisibility(true);
                    }
                    document.body.classList.toggle('sb-self-hl-hidden', !STATE.showSelfHl);
                    document.body.classList.toggle('sb-other-hl-hidden', !STATE.showOtherHl);
                    if (STATE.highlighter && STATE.highlighter.setOthersVisibility) {
                        STATE.highlighter.setOthersVisibility(STATE.showOtherHl);
                    }
                });
            }
            if (chkNotes) {
                chkNotes.addEventListener('change', () => {
                    STATE.showNotes = chkNotes.checked;
                    document.body.classList.toggle('sb-notes-hidden', !STATE.showNotes);
                    if (STATE.highlighter && STATE.highlighter.setNotesVisibility) {
                        STATE.highlighter.setNotesVisibility(STATE.showNotes);
                    }
                });
            }
            if (chkLamp) {
                chkLamp.addEventListener('change', () => {
                    STATE.showLampiran = chkLamp.checked;
                    STATE.showSs = chkLamp.checked;
                    document.body.classList.toggle('sb-lampiran-hidden', !STATE.showLampiran);
                    document.body.classList.toggle('sb-ss-hidden', !STATE.showLampiran);
                });
            }
            if (chkPenj) {
                chkPenj.addEventListener('change', () => {
                    STATE.showPenjelasan = chkPenj.checked;
                    document.body.classList.toggle('sb-penjelasan-hidden', !STATE.showPenjelasan);
                    if (selPenj) selPenj.disabled = !STATE.showPenjelasan;
                });
            }
            if (selPenj) {
                selPenj.addEventListener('change', () => {
                    STATE.audienceMode = selPenj.value || 'nonteknis';
                    applyAudienceBodyClasses();
                });
            }
        }
    }

    global.addEventListener('DOMContentLoaded', boot);
    global.addEventListener('message', (ev) => {
        if (!isTrustedChildOrigin(ev.origin)) return;
        const msg = ev.data;
        if (msg && typeof msg === 'object' && msg.type === 'SIMRS_SATUSEHAT_READY') {
            sendAuthToSatusehatIframe($('uatEmbedIframe'));
        }
    });
})(window);
