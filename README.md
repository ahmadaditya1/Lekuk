# Lekuk

Notch dinamis untuk Windows. Ada pil hitam di tengah atas layar yang melebar waktu disentuh kursor.

- **Live activity**: kalau ada musik/video yang diputar, pil melebar dan menampilkan sampul plus equalizer. Saat lagu berganti, judulnya muncul sebentar.
- **Beranda**: info lagu yang sedang diputar (dari Spotify, browser, Media Player, atau aplikasi apa pun yang muncul di kontrol media Windows), progress bar, tombol prev/play/next, kalender mingguan, baterai, dan jam.
- **Rak**: seret file ke notch untuk menyimpannya sementara. Seret keluar ke aplikasi lain, klik dua kali untuk membuka, klik kanan untuk membuka foldernya.
- Area transparen di sekitar notch tidak menghalangi klik ke jendela di bawahnya.
- Ikon tray: sembunyikan/tampilkan, jalankan saat Windows mulai, keluar.

## Menjalankan

```powershell
npm install
npm start
```

## Struktur

| File | Isi |
| --- | --- |
| `main.js` | Jendela transparan, deteksi hover, rak file, tray |
| `media.ps1` | Membaca "now playing" lewat API media Windows, menerima perintah play/next/prev |
| `preload.js` | Jembatan IPC (`window.lekuk`) |
| `index.html`, `style.css`, `renderer.js` | Tampilan dan animasi notch |

Membuka `index.html` di browser biasa akan menampilkan mode pratinjau dengan data contoh (`?open=1`, `&tab=shelf`).
