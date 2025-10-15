// public/script.js

// --- 1. Inisialisasi Klien Socket.io ---
const socket = io();

// --- 2. Variabel Status Klien ---
let isDrawing = false;
let lastX = 0;
let lastY = 0;
let currentDrawerId = null;
let roomCode = null;
let playerName = ''; // Simpan nama pemain

// --- 3. Fungsi Utility untuk mengambil elemen ---
const $ = (selector) => document.querySelector(selector);

// =========================================================================
// !!! SEMUA LOGIKA DOM DAN EVENT LISTENERS DIBUNGKUS DALAM DOMContentLoaded !!!
// =========================================================================
document.addEventListener('DOMContentLoaded', () => {
    // --- Referensi Elemen DOM ---
    // Room Selection
    const roomSelectionEl = $('#room-selection');
    const gameAreaEl = $('#game-area');
    const playerNameInput = $('#player-name');
    const createRoomBtn = $('#create-room-btn');
    const joinRoomCodeInput = $('#join-room-code');
    const joinRoomBtn = $('#join-room-btn');
    const roomErrorEl = $('#room-error');
    const displayRoomCodeEl = $('#display-room-code');

    // Game Elements
    const timerDisplayEl = $('#timer-display');
    const wordDisplayEl = $('#word-display');
    const drawerInfoEl = $('#drawer-info');
    const playerListEl = $('#player-list');

    // Canvas Elements
    const canvas = $('#drawing-canvas');
    const ctx = canvas.getContext('2d');
    const colorPicker = $('#color-picker');
    const brushSizeInput = $('#brush-size');
    const sizeLabel = $('#size-label');
    const clearCanvasBtn = $('#clear-canvas-btn');
    const drawingControls = $('#drawing-controls');

    // Chat Elements
    const chatForm = $('#chat-form');
    const chatInput = $('#chat-input');
    const messagesEl = $('#messages');

    // --- 4. Fungsi Utility (Implementasi) ---

    /**
     * Menambahkan pesan ke chat box.
     * @param {object} msg - Objek pesan { user, text, isSystem, isCorrectGuess }
     */
    function addChatMessage(msg) {
        const item = document.createElement('div');
        item.classList.add('message-item');

        if (msg.isSystem) {
            item.classList.add('system-message');
            item.innerHTML = msg.text;
            if (msg.isCorrectGuess) {
                item.classList.add('correct-guess');
            }
        } else {
            item.innerHTML = `<span class="user">${msg.user}:</span> ${msg.text}`;
        }

        messagesEl.appendChild(item);
        // Gulir ke bawah otomatis
        messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    /**
     * Mengatur visibilitas kontrol gambar.
     * @param {boolean} isVisible - True jika kontrol harus terlihat dan dapat digunakan.
     */
    function setDrawingControls(isVisible) {
        canvas.style.pointerEvents = isVisible ? 'auto' : 'none';
        drawingControls.style.display = isVisible ? 'flex' : 'none';
        chatInput.disabled = false; // Pemain yang menggambar tetap bisa chat
    }

    /**
     * Memperbarui daftar pemain dan skor di sidebar.
     * @param {Array<Object>} players - Daftar objek pemain.
     * @param {Object} scores - Objek skor { playerId: score }.
     */
    function updatePlayerList(players, scores) {
        playerListEl.innerHTML = ''; // Kosongkan daftar

        // Buat array pemain dengan skor dan urutkan
        const sortedPlayers = Object.keys(scores)
            .map(id => ({
                id,
                name: players ? players.find(p => p.id === id)?.name : 'N/A',
                score: scores[id]
            }))
            .sort((a, b) => b.score - a.score);

        sortedPlayers.forEach(p => {
            const li = document.createElement('li');
            li.textContent = `${p.name} - ${p.score} Poin`;
            if (p.id === currentDrawerId) {
                li.classList.add('is-drawer');
                li.textContent += ' (Menggambar)';
            }
            playerListEl.appendChild(li);
        });
    }

    // --- 5. Logika Canvas Menggambar ---

    /**
     * Menggambar sebuah garis pada kanvas.
     */
    function drawLine(x1, y1, x2, y2, color, size) {
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = size;
        ctx.lineCap = 'round';
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
    }

    /**
     * Menangani awal menggambar (Mouse Down).
     */
    function handleMouseDown(e) {
        if (socket.id !== currentDrawerId) return; // HANYA drawer yang bisa menggambar

        isDrawing = true;
        [lastX, lastY] = [e.offsetX, e.offsetY];

        const color = colorPicker.value;
        const size = parseInt(brushSizeInput.value);
        drawLine(lastX, lastY, lastX, lastY, color, size); // Menggambar titik awal

        // Kirim data ke server
        socket.emit('draw', {
            x1: lastX, y1: lastY, x2: lastX, y2: lastY, color, size
        });
    }

    /**
     * Menangani pergerakan mouse saat menggambar.
     */
    function handleMouseMove(e) {
        if (!isDrawing || socket.id !== currentDrawerId) return;

        const x = e.offsetX;
        const y = e.offsetY;
        const color = colorPicker.value;
        const size = parseInt(brushSizeInput.value);

        // Gambar di kanvas lokal
        drawLine(lastX, lastY, x, y, color, size);

        // Kirim data ke server
        socket.emit('draw', {
            x1: lastX, y1: lastY, x2: x, y2: y, color, size
        });

        [lastX, lastY] = [x, y];
    }

    /**
     * Menangani akhir menggambar (Mouse Up/Leave).
     */
    function handleMouseUp() {
        isDrawing = false;
    }

    // Tambahkan event listener untuk Canvas
    canvas.addEventListener('mousedown', handleMouseDown);
    canvas.addEventListener('mousemove', handleMouseMove);
    canvas.addEventListener('mouseup', handleMouseUp);
    canvas.addEventListener('mouseout', handleMouseUp);

    // Event: Mengubah Ukuran Kuas (Perbarui label)
    brushSizeInput.addEventListener('input', () => {
        sizeLabel.textContent = brushSizeInput.value;
    });

    // Event: Tombol Hapus Kanvas
    clearCanvasBtn.addEventListener('click', () => {
        if (socket.id === currentDrawerId) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            // Kirim event clear ke semua klien
            socket.emit('draw', { clear: true });
        }
    });

    // --- 6. Event Handler Socket.io Klien ---

    // Event: Menerima data gambar dari pemain lain
    socket.on('draw', (data) => {
        if (data.clear) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        } else {
            drawLine(data.x1, data.y1, data.x2, data.y2, data.color, data.size);
        }
    });

    // Event: Menerima Pesan Chat
    socket.on('chatMessage', (msg) => {
        addChatMessage(msg);
    });

    // Event: Menerima pembaruan Timer
    socket.on('timerUpdate', (timeLeft) => {
        timerDisplayEl.textContent = `Waktu: ${timeLeft}s`;
    });

    // Event: Menerima kata rahasia (Hanya untuk Drawer)
    socket.on('yourWord', (word) => {
        wordDisplayEl.textContent = `GAMBAR: ${word.toUpperCase()}`;
        addChatMessage({ user: 'SERVER', text: `Giliranmu menggambar! Kata rahasiamu: ${word.toUpperCase()}`, isSystem: true });
    });

    // Event: Mulai Ronde Baru
    socket.on('roundStart', (data) => {
        currentDrawerId = data.drawerId;
        
        // Hapus kanvas lama
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        // Tentukan apakah klien ini adalah drawer
        const isDrawer = (socket.id === currentDrawerId);

        // Atur kontrol menggambar
        setDrawingControls(isDrawer);
        
        // Perbarui Tampilan
        wordDisplayEl.textContent = isDrawer ? 'GAMBAR: ???' : `Kata: ${data.maskedWord}`;
        timerDisplayEl.textContent = `Waktu: ${data.roundTime}s`;
        drawerInfoEl.textContent = `Giliran: ${isDrawer ? 'KAMU' : 'Pemain Lain'}`;

        addChatMessage({ user: 'SERVER', text: `Ronde baru dimulai!`, isSystem: true });
    });

    // Event: Akhir Ronde
    socket.on('roundEnd', (data) => {
        // Tampilkan pesan akhir
        addChatMessage({ user: 'SERVER', text: data.message, isSystem: true, isCorrectGuess: true });

        // Hentikan menggambar dan nonaktifkan chat/tebakan
        setDrawingControls(false);
        chatInput.disabled = true;

        // Perbarui Tampilan Akhir
        wordDisplayEl.textContent = 'Kata: Tunggu Ronde Berikutnya...';
        drawerInfoEl.textContent = 'Giliran: -';

        // Perbarui skor
        updatePlayerList(null, data.scores); // Gunakan data.scores
    });

    // Event: Pembaruan Status Room (Pemain dan Skor)
    socket.on('roomUpdate', (players, scores) => {
        updatePlayerList(players, scores);
    });

    // --- 7. Event Handler Antarmuka (Join/Create Room) ---

    // Event: Tombol Buat Room
    createRoomBtn.addEventListener('click', () => {
        playerName = playerNameInput.value.trim();
        if (!playerName) {
            roomErrorEl.textContent = 'Nama pemain harus diisi!';
            return;
        }

        roomErrorEl.textContent = 'Membuat room...';

        // Kirim event ke server
        socket.emit('createRoom', playerName, (response) => {
            if (response.success) {
                roomCode = response.roomCode;
                roomSelectionEl.style.display = 'none';
                gameAreaEl.style.display = 'block';
                displayRoomCodeEl.textContent = roomCode;
                roomErrorEl.textContent = '';
                addChatMessage({ user: 'SERVER', text: `Room berhasil dibuat! Kode: ${roomCode}`, isSystem: true });
            } else {
                roomErrorEl.textContent = response.message || 'Gagal membuat room.';
            }
        });
    });

    // Event: Tombol Gabung Room
    joinRoomBtn.addEventListener('click', () => {
        playerName = playerNameInput.value.trim();
        let code = joinRoomCodeInput.value.trim().toUpperCase();

        if (!playerName || !code) {
            roomErrorEl.textContent = 'Nama dan Kode Room harus diisi!';
            return;
        }

        roomErrorEl.textContent = 'Bergabung ke room...';

        // Kirim event ke server
        socket.emit('joinRoom', code, playerName, (response) => {
            if (response.success) {
                roomCode = response.roomCode;
                roomSelectionEl.style.display = 'none';
                gameAreaEl.style.display = 'block';
                displayRoomCodeEl.textContent = roomCode;
                roomErrorEl.textContent = '';
            } else {
                roomErrorEl.textContent = response.message || 'Gagal bergabung ke room.';
            }
        });
    });

    // Event: Kirim Pesan Chat/Tebakan
    chatForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const msg = chatInput.value.trim();

        if (msg && chatInput.disabled === false) {
            // Kirim pesan ke server
            socket.emit('chatMessage', msg);
            chatInput.value = '';
        }
    });

}); // --- Akhir DOMContentLoaded ---