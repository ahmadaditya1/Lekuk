# Lekuk

Notch dinamis untuk Windows. Ada pil hitam di tengah atas layar yang melebar waktu disentuh kursor. Garis di lekukannya menyala mengikuti mouse.

## Fitur

**Notch tertutup (pil)** menampilkan satu aktivitas:
- Musik: sampul album dan equalizer, atau baris lirik yang sedang dinyanyikan
- AI: Claude Code / Codex yang sedang bekerja, dan pemberitahuan saat selesai
- Pomodoro: sisa waktu dengan cincin progres
- Pop-up sebentar: volume berubah, pengisi daya dicolok/dilepas, lagu berganti

Klik kanan notch untuk memilih yang tampil (otomatis ikut prioritas atau dikunci ke satu aktivitas) dan sumber musik (misalnya Spotify atau tab browser).

**Notch terbuka** punya tab:
| Tab | Isi |
| --- | --- |
| Beranda | Lagu yang diputar, lirik, kontrol, kalender minggu ini |
| Fokus | Pomodoro dengan preset 25/5, 50/10, 15/3 |
| AI | Sesi Claude Code dan Codex, token Claude, kuota Codex 5 jam dan mingguan |
| Klip | Riwayat clipboard Windows (daftar yang sama dengan Win+V). Klik untuk menyalin lagi |
| Rak | Simpan file sementara dengan seret masuk/keluar |
| Audio | Volume, pilihan output dan input audio |

**Pengaturan** (ikon gerigi di notch, atau ikon tray): layar, posisi, ukuran, sembunyi saat aplikasi layar penuh, prioritas, warna garis lekuk, lirik, pop-up, tab, durasi Pomodoro, dan jalankan saat Windows mulai.

## Data AI

Lekuk hanya membaca file yang sudah ditulis Claude Code dan Codex di komputer ini. Tidak ada yang dikirim ke internet, dan token login tidak disentuh.

- Claude Code: `~/.claude/sessions/*.json` untuk status sesi, `~/.claude/projects/**/*.jsonl` untuk jumlah token. Claude Code tidak menyimpan persentase batas paket secara lokal, jadi yang ditampilkan adalah jumlah token.
- Codex: `~/.codex/sessions/**/rollout-*.jsonl` untuk status tugas dan persentase batas 5 jam serta mingguan.

Lirik diambil dari [LRCLIB](https://lrclib.net). Yang dikirim hanya judul, artis, album, dan durasi lagu.

## Menjalankan

```powershell
npm install
npm start
```

## Struktur

| File | Isi |
| --- | --- |
| `main.js` | Jendela, deteksi hover, pengaturan, tray, menu klik kanan, rak file |
| `bridge.ps1` | Jembatan ke Windows: media, volume, perangkat audio, layar penuh, riwayat clipboard |
| `ai.js` | Membaca status dan pemakaian Claude Code dan Codex |
| `lyrics.js` | Mencari lirik tersinkron di LRCLIB |
| `preload.js` | Jembatan IPC (`window.lekuk`) |
| `index.html`, `style.css`, `renderer.js` | Tampilan dan animasi notch |
| `settings.html`, `settings.css`, `settings.js` | Jendela pengaturan |
| `assets/logo.svg`, `assets/tray.svg` | Logo aplikasi dan ikon tray. Ubah SVG-nya lalu jalankan `npm run icons` untuk membuat ulang PNG |

Membuka `index.html` di browser biasa menampilkan mode pratinjau dengan data contoh (`?open=1&tab=ai`, `&busy=1`).
