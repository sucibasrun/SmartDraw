// server.js

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const shortid = require('shortid');

const app = express();
const server = http.createServer(app);
// Inisialisasi Socket.io
const io = new Server(server);

// --- Konfigurasi Server ---
const PORT = process.env.PORT || 3000;
// Sediakan file statis dari folder 'public'
app.use(express.static('public'));

// --- Logika Game Global ---
// Object untuk menyimpan semua room aktif
// Format: { 'KODE': { players: [], currentDrawer: null, word: '', timer: null, ... } }
const rooms = {};

// Daftar kata untuk ditebak
const WORDS = [
    "apel", "kucing", "rumah", "mobil", "pohon", "bulan", "matahari",
    "sepatu", "kursi", "gajah", "bola", "awan", "buku", "pensil"
];

/**
 * Fungsi untuk mendapatkan kata acak dari daftar kata.
 * @returns {string} Kata acak.
 */
function getRandomWord() {
    return WORDS[Math.floor(Math.random() * WORDS.length)];
}

// --- Fungsi Manajemen Room dan Game ---

/**
 * Memulai ronde game baru.
 * @param {string} roomCode - Kode room.
 */
function startRound(roomCode) {
    const room = rooms[roomCode];
    if (!room || room.players.length < 2) {
        // Tidak bisa memulai tanpa minimal 2 pemain
        return;
    }

    // 1. Tentukan pemain yang menggambar (next drawer)
    let nextDrawerIndex = 0;
    if (room.currentDrawer) {
        // Temukan indeks drawer saat ini untuk menentukan drawer berikutnya
        const currentDrawerIndex = room.players.findIndex(p => p.id === room.currentDrawer.id);
        nextDrawerIndex = (currentDrawerIndex + 1) % room.players.length;
    }
    const newDrawer = room.players[nextDrawerIndex];
    room.currentDrawer = newDrawer;

    // 2. Pilih kata rahasia
    const word = getRandomWord();
    room.word = word;
    room.roundTime = 60; // Timer 60 detik
    room.isGuessingAllowed = true; // Izinkan tebakan

    // 3. Informasikan semua pemain di room
    io.to(roomCode).emit('roundStart', {
        drawerId: newDrawer.id,
        roundTime: room.roundTime,
        maskedWord: '_'.repeat(word.length) // Kirim kata yang disamarkan
    });

    // 4. Kirim kata rahasia hanya kepada drawer
    io.to(newDrawer.id).emit('yourWord', word);

    // 5. Mulai Timer
    if (room.timer) {
        clearInterval(room.timer);
    }
    room.timer = setInterval(() => {
        room.roundTime--;
        // Kirim pembaruan timer ke semua pemain
        io.to(roomCode).emit('timerUpdate', room.roundTime);

        if (room.roundTime <= 0) {
            clearInterval(room.timer);
            endRound(roomCode, `Waktu habis! Kata yang benar adalah: ${room.word}`);
        }
    }, 1000);
}

/**
 * Mengakhiri ronde saat ini.
 * @param {string} roomCode - Kode room.
 * @param {string} message - Pesan yang akan ditampilkan saat ronde berakhir.
 */
function endRound(roomCode, message) {
    const room = rooms[roomCode];
    if (room.timer) {
        clearInterval(room.timer);
        room.timer = null;
    }

    // Beri tahu semua pemain bahwa ronde berakhir
    io.to(roomCode).emit('roundEnd', {
        message: message,
        scores: room.scores
    });

    // Mulai ronde baru setelah jeda 5 detik
    setTimeout(() => {
        startRound(roomCode);
    }, 5000);
}

// --- Event Handler Socket.io ---

io.on('connection', (socket) => {
    console.log('Pengguna terhubung:', socket.id);

    // Event: Membuat Room Baru
    socket.on('createRoom', (playerName, callback) => {
        const roomCode = shortid.generate().toUpperCase().substring(0, 5); // Kode 5 karakter
        const newPlayer = { id: socket.id, name: playerName };

        // Inisialisasi data room
        rooms[roomCode] = {
            code: roomCode,
            players: [newPlayer],
            currentDrawer: null,
            word: '',
            roundTime: 0,
            scores: { [socket.id]: 0 },
            timer: null,
        };

        socket.join(roomCode); // Gabungkan socket ke room
        socket.data.roomCode = roomCode;
        socket.data.playerName = playerName;

        console.log(`Room Baru Dibuat: ${roomCode} oleh ${playerName}`);

        // Kirim konfirmasi dan data room awal
        callback({ success: true, roomCode: roomCode });

        // Kirim pembaruan status room
        io.to(roomCode).emit('roomUpdate', rooms[roomCode].players, rooms[roomCode].scores);
    });

    // Event: Bergabung ke Room
    socket.on('joinRoom', (roomCode, playerName, callback) => {
        const room = rooms[roomCode];

        if (!room) {
            return callback({ success: false, message: 'Kode Room tidak valid.' });
        }

        const newPlayer = { id: socket.id, name: playerName };
        room.players.push(newPlayer);
        room.scores[socket.id] = room.scores[socket.id] || 0;

        socket.join(roomCode); // Gabungkan socket ke room
        socket.data.roomCode = roomCode;
        socket.data.playerName = playerName;

        console.log(`${playerName} bergabung ke Room: ${roomCode}`);

        callback({ success: true, roomCode: roomCode });

        // Kirim pesan chat bahwa pemain bergabung
        io.to(roomCode).emit('chatMessage', { user: 'SERVER', text: `${playerName} telah bergabung!`, isSystem: true });

        // Kirim pembaruan status room ke semua pemain
        io.to(roomCode).emit('roomUpdate', room.players, room.scores);

        // Jika pemain sudah cukup (misal 2), kita bisa memulai game
        if (room.players.length === 2 && !room.currentDrawer) {
            startRound(roomCode);
        }
    });

    // Event: Menggambar (Broadcast ke Room)
    socket.on('draw', (drawData) => {
        const roomCode = socket.data.roomCode;
        if (!roomCode || !rooms[roomCode]) return;

        // Cek apakah pemain ini adalah drawer saat ini
        if (rooms[roomCode].currentDrawer && rooms[roomCode].currentDrawer.id !== socket.id) {
            // Jika bukan drawer, abaikan data gambar (Basic Security)
            return;
        }

        // Kirim data menggambar ke semua klien di room, kecuali pengirimnya
        socket.to(roomCode).emit('draw', drawData);
    });

    // Event: Pesan Chat (Tebakan)
    socket.on('chatMessage', (message) => {
        const roomCode = socket.data.roomCode;
        const playerName = socket.data.playerName;
        const room = rooms[roomCode];

        if (!room || !playerName) return;

        // Broadcast pesan chat biasa
        io.to(roomCode).emit('chatMessage', { user: playerName, text: message, isSystem: false });

        // Cek tebakan hanya jika permainan sedang berlangsung dan tebakan diizinkan
        if (room.word && room.word !== '' && room.isGuessingAllowed && room.currentDrawer.id !== socket.id) {
            // Jika tebakan benar (case-insensitive)
            if (message.toLowerCase() === room.word.toLowerCase()) {
                room.isGuessingAllowed = false; // Nonaktifkan tebakan setelah tebakan benar pertama

                // Hitung poin (misal: 100 poin + bonus waktu)
                const baseScore = 100;
                const timeBonus = room.roundTime * 2; // Semakin cepat, semakin banyak poin
                const scoreEarned = baseScore + timeBonus;

                room.scores[socket.id] = (room.scores[socket.id] || 0) + scoreEarned;

                // Kirim notifikasi tebakan benar
                io.to(roomCode).emit('chatMessage', {
                    user: 'SERVER',
                    text: `${playerName} menebak dengan benar! (+${scoreEarned} Poin)`,
                    isSystem: true,
                    isCorrectGuess: true
                });

                // Drawer juga dapat poin (misal: 50 poin)
                const drawerScore = 50;
                room.scores[room.currentDrawer.id] = (room.scores[room.currentDrawer.id] || 0) + drawerScore;

                io.to(roomCode).emit('chatMessage', {
                    user: 'SERVER',
                    text: `${room.currentDrawer.name} mendapat ${drawerScore} Poin sebagai drawer!`,
                    isSystem: true,
                });


                // Akhiri ronde (menang)
                endRound(roomCode, `Tebakan benar oleh ${playerName}! Kata: ${room.word}`);
            }
        }
    });

    // Event: Disconnect (Pemain Keluar)
    socket.on('disconnect', () => {
        const roomCode = socket.data.roomCode;
        const playerName = socket.data.playerName;

        if (!roomCode || !rooms[roomCode]) return;

        console.log(`${playerName} (${socket.id}) terputus dari Room: ${roomCode}`);

        const room = rooms[roomCode];
        // Hapus pemain dari daftar pemain
        room.players = room.players.filter(p => p.id !== socket.id);
        delete room.scores[socket.id];

        // Kirim notifikasi ke room
        io.to(roomCode).emit('chatMessage', { user: 'SERVER', text: `${playerName} telah keluar.`, isSystem: true });

        // Kirim pembaruan status room
        io.to(roomCode).emit('roomUpdate', room.players, room.scores);

        // Jika pemain yang keluar adalah drawer, akhiri ronde
        if (room.currentDrawer && room.currentDrawer.id === socket.id) {
            endRound(roomCode, `Drawer (${playerName}) keluar! Kata yang benar adalah: ${room.word}`);
        }

        // Jika room kosong, hapus room dari memori
        if (room.players.length === 0) {
            if (room.timer) clearInterval(room.timer);
            delete rooms[roomCode];
            console.log(`Room ${roomCode} dihapus karena kosong.`);
        }
    });
});

// Mulai server
server.listen(PORT, () => {
    console.log(`SmartDraw Server berjalan di http://localhost:${PORT}`);
});