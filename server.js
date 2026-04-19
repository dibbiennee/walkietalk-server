const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const crypto = require('crypto');

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  maxHttpBufferSize: 1e6,
  pingTimeout: 20000,
  pingInterval: 10000,
});

// { [channel]: Set<socketId> }
const channels = {};
// Who is transmitting on each channel
const activeTx = {}; // { [channel]: socketId | null }

// Private rooms: code -> { channel, expiresAt }
const rooms = new Map();
const ROOM_TTL_MS = 2 * 60 * 60 * 1000; // 2h
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
function generateRoomCode() {
  const bytes = crypto.randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  return s;
}
function sweepRooms() {
  const now = Date.now();
  for (const [code, r] of rooms.entries()) {
    if (r.expiresAt < now) rooms.delete(code);
  }
}
setInterval(sweepRooms, 60_000);

function getChannelUsers(ch) {
  return channels[ch] ? channels[ch].size : 0;
}

function presencePayload(ch) {
  const ids = channels[ch] ? Array.from(channels[ch]) : [];
  return ids.map((id) => {
    const s = io.sockets.sockets.get(id);
    return { id, nickname: (s && s.data && s.data.nickname) || 'ANON' };
  });
}

function broadcastPresence(ch) {
  if (!channels[ch]) return;
  io.to(ch).emit('presence', { channel: ch, users: presencePayload(ch) });
  io.to(ch).emit('channel-users', getChannelUsers(ch));
}

io.on('connection', (socket) => {
  console.log(`[+] ${socket.id}`);
  let currentChannel = null;
  socket.data.nickname = 'ANON';

  socket.on('set-nickname', (nickname) => {
    const clean = String(nickname || '').trim().slice(0, 24) || 'ANON';
    socket.data.nickname = clean;
    if (currentChannel) broadcastPresence(currentChannel);
  });

  socket.on('join', ({ channel, nickname }) => {
    if (!channel) return;
    if (nickname) socket.data.nickname = String(nickname).trim().slice(0, 24) || 'ANON';

    if (currentChannel && currentChannel !== channel) {
      socket.leave(currentChannel);
      if (channels[currentChannel]) {
        channels[currentChannel].delete(socket.id);
        if (activeTx[currentChannel] === socket.id) {
          activeTx[currentChannel] = null;
          io.to(currentChannel).emit('tx-stop', { from: socket.id });
        }
        broadcastPresence(currentChannel);
      }
    }

    currentChannel = channel;
    socket.join(channel);
    if (!channels[channel]) channels[channel] = new Set();
    channels[channel].add(socket.id);

    console.log(`[~] ${socket.id}(${socket.data.nickname}) -> ${channel} (${getChannelUsers(channel)} online)`);

    broadcastPresence(channel);
    socket.emit('joined', {
      channel,
      users: getChannelUsers(channel),
      isBusy: !!activeTx[channel],
    });
  });

  socket.on('ptt-start', () => {
    if (!currentChannel) return;
    if (activeTx[currentChannel] && activeTx[currentChannel] !== socket.id) {
      socket.emit('channel-busy');
      return;
    }
    activeTx[currentChannel] = socket.id;
    console.log(`[TX] ${socket.id}(${socket.data.nickname}) on ${currentChannel}`);
    socket.to(currentChannel).emit('tx-start', {
      from: socket.id,
      nickname: socket.data.nickname,
    });
  });

  socket.on('audio-chunk', (chunk) => {
    if (!currentChannel) return;
    if (activeTx[currentChannel] !== socket.id) return;
    socket.to(currentChannel).emit('audio-chunk', chunk);
  });

  socket.on('tx-level', (level) => {
    if (!currentChannel) return;
    if (activeTx[currentChannel] !== socket.id) return;
    const clamped = Math.max(0, Math.min(1, Number(level) || 0));
    socket.to(currentChannel).emit('tx-level', clamped);
  });

  socket.on('ptt-stop', () => {
    if (!currentChannel) return;
    if (activeTx[currentChannel] === socket.id) {
      activeTx[currentChannel] = null;
      console.log(`[--] ${socket.id} end TX`);
      socket.to(currentChannel).emit('tx-stop', { from: socket.id });
    }
  });

  socket.on('create-room', (_, cb) => {
    sweepRooms();
    let code = generateRoomCode();
    while (rooms.has(code)) code = generateRoomCode();
    const channel = `room-${code}`;
    const expiresAt = Date.now() + ROOM_TTL_MS;
    rooms.set(code, { channel, expiresAt });
    if (typeof cb === 'function') cb({ code, channel, expiresAt });
  });

  socket.on('join-room', ({ code }, cb) => {
    sweepRooms();
    const normalized = String(code || '').toUpperCase().trim();
    const r = rooms.get(normalized);
    if (!r) {
      if (typeof cb === 'function') cb({ error: 'Codice non valido o scaduto.' });
      return;
    }
    if (typeof cb === 'function') cb({ channel: r.channel, expiresAt: r.expiresAt });
  });

  socket.on('ping-alive', (_, cb) => {
    if (typeof cb === 'function') cb({ t: Date.now() });
  });

  socket.on('disconnect', () => {
    console.log(`[-] ${socket.id}`);
    if (currentChannel) {
      if (channels[currentChannel]) {
        channels[currentChannel].delete(socket.id);
        if (activeTx[currentChannel] === socket.id) {
          activeTx[currentChannel] = null;
          io.to(currentChannel).emit('tx-stop', { from: socket.id });
        }
        broadcastPresence(currentChannel);
      }
    }
  });
});

app.get('/health', (req, res) => {
  const stats = {};
  Object.entries(channels).forEach(([ch, set]) => {
    stats[ch] = { users: set.size, tx: activeTx[ch] || null };
  });
  res.json({ status: 'ok', channels: stats, rooms: rooms.size });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => console.log(`WalkieTalk server :${PORT}`));
