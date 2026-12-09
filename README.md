# test_simrs_rdg — Portal Terpadu SIMRS RSJD Provinsi Lampung

Portal statis terenkripsi (`PBKDF2-SHA256 + AES-256-GCM`) yang menyatukan:
1. Daftar Konfirmasi RS (`KRS-01..12` + Lampiran `KRS-09` Ringkas & Lengkap `0 PII` + Gambar SS + Stabilo/Catatan)
2. Temuan Permasalahan DevHub
3. Log Keputusan & Alasan Perubahan (`WHY / ADR`)
4. Pusat Laporan Audit & Pengujian (`0 PII`)
5. Website SAK 3S PPNI
6. Pusat Uji Coba UAT (CPPT Perawat & modul UAT berikutnya)
7. Paket Share Terbatas Terenkripsi PIN 6 Digit (`<Kode Menu><MMDD><Urut>`) + Penyingkat URL & Share WhatsApp

Seluruh data internal dikemas dalam berkas `.enc` terenkripsi klien. Sinkronisasi data dilakukan dari skrip deterministik lokal `ai_simrs/tools/sync_test_simrs_rdg.php`.
