const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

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

// { [channel]: Map<socketId, { joinedAt }> }
const channels = {};

function getChannelUsers(ch) {
  return channels[ch] ? channels[ch].size : 0;
}

// Chi sta trasmettendo per canale
const activeTx = {}; // { [channel]: socketId | null }

io.on('connection', (socket) => {
  console.log(`[+] ${socket.id}`);
  let currentChannel = null;

  socket.on('join', ({ channel }) => {
    if (!channel) return;

    // Lascia canale precedente
    if (currentChannel && currentChannel !== channel) {
      socket.leave(currentChannel);
      if (channels[currentChannel]) {
        channels[currentChannel].delete(socket.id);
        // Se stava trasmettendo, ferma
        if (activeTx[currentChannel] === socket.id) {
          activeTx[currentChannel] = null;
          io.to(currentChannel).emit('tx-stop', { from: socket.id });
        }
        io.to(currentChannel).emit('channel-users', getChannelUsers(currentChannel));
      }
    }

    currentChannel = channel;
    socket.join(channel);
    if (!channels[channel]) channels[channel] = new Set();
    channels[channel].add(socket.id);

    console.log(`[~] ${socket.id} → ${channel} (${getChannelUsers(channel)} online)`);

    io.to(channel).emit('channel-users', getChannelUsers(channel));
    socket.emit('joined', {
      channel,
      users: getChannelUsers(channel),
      isBusy: !!activeTx[channel],
    });
  });

  socket.on('ptt-start', () => {
    if (!currentChannel) return;
    // Blocca se qualcun altro sta già trasmettendo
    if (activeTx[currentChannel] && activeTx[currentChannel] !== socket.id) {
      socket.emit('channel-busy');
      return;
    }
    activeTx[currentChannel] = socket.id;
    console.log(`[TX] ${socket.id} on ${currentChannel}`);
    socket.to(currentChannel).emit('tx-start', { from: socket.id });
  });

  socket.on('audio-chunk', (chunk) => {
    if (!currentChannel) return;
    if (activeTx[currentChannel] !== socket.id) return;
    socket.to(currentChannel).emit('audio-chunk', chunk);
  });

  socket.on('ptt-stop', () => {
    if (!currentChannel) return;
    if (activeTx[currentChannel] === socket.id) {
      activeTx[currentChannel] = null;
      console.log(`[--] ${socket.id} fine TX`);
      socket.to(currentChannel).emit('tx-stop', { from: socket.id });
    }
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
        io.to(currentChannel).emit('channel-users', getChannelUsers(currentChannel));
      }
    }
  });
});

app.get('/health', (req, res) => {
  const stats = {};
  Object.entries(channels).forEach(([ch, set]) => {
    stats[ch] = { users: set.size, tx: activeTx[ch] || null };
  });
  res.json({ status: 'ok', channels: stats });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => console.log(`WalkieTalk server :${PORT}`));
