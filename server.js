const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { WebSocketServer } = require('ws');
const world = require('./public/world.js');
const port = process.env.PORT || 3000;
const rooms = new Map();
const damage = { Pistol: 14, Rifle: 12, Shotgun: 9, SMG: 8, Sniper: 70 };

const server = http.createServer((request, response) => {
  const root = path.join(__dirname, 'public');
  const url_path = request.url.split('?')[0];
  const file = path.join(root, url_path === '/' ? 'index.html' : path.normalize(url_path));
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary' };
  if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return response.writeHead(404).end();
  response.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'text/plain' });
  fs.createReadStream(file).pipe(response);
});

const send = (player, data) => player.socket.readyState === 1 && player.socket.send(JSON.stringify(data));
const broadcast = (room, data) => room.players.forEach(p => send(p, data));
const lobby = room => room.players.forEach(p => send(p, { type: 'lobby', code: room.code, playing: room.playing, is_host: room.players[0] === p, names: room.players.map(o => o.name) }));

function free_spot() {
  let x, z;
  do { x = Math.random() * 120 - 60; z = Math.random() * 120 - 60;   } while (world.hit(x, 0, z, 1.2, 2) || world.houses.some(h => Math.abs(x - h.x) < 7 && Math.abs(z - h.z) < 7));
  return { x, z };
}

function start_match(room) {
  room.playing = true;
  room.radius = 100;
  const types = ['Rifle', 'SMG', 'Medkit', 'Shotgun', 'Pistol', 'Armour', 'Sniper', 'Bomb'];
  // most items sit inside buildings, one per floor, and only a few outside
  room.items = [];
  world.houses.forEach((h, i) => [0, 1, 2].forEach(level => room.items.push({ id: room.items.length, type: types[(i * 3 + level) % types.length], x: h.x + (level - 1) * 2.5, y: level * world.floor_height, z: h.z - 2 })));
  ['Pistol', 'SMG', 'Medkit', 'Rifle', 'Shotgun', 'Bomb'].forEach(type => room.items.push({ id: room.items.length, type, y: 0, ...free_spot() }));
  room.players.forEach(p => Object.assign(p, free_spot(), { health: 100, alive: true, kills: 0, y: 0, stance: 0, gun: null, owned: [], armour: 0, bombs: 0 }));
  room.players.forEach(p => send(p, { type: 'start', id: p.id, x: p.x, z: p.z, items: room.items }));
}

function check_winner(room) {
  const alive = room.players.filter(p => p.alive);
  if (!room.playing || alive.length > 1) return;
  room.playing = false;
  const scores = room.players.map(p => `${p.name} ${p.kills || 0}`).join(', ');
  broadcast(room, { type: 'over', scores, winner_id: alive[0]?.id, winner: alive[0]?.name });
  lobby(room);
}

function hurt(room, victim, amount, attacker) {
  if (!victim.alive) return;
  const absorbed = attacker === null || attacker === undefined ? 0 : Math.min(victim.armour, amount);
  victim.armour -= absorbed;
  victim.health -= amount - absorbed;
  if (attacker) send(victim, { type: 'hurt', x: attacker.x, z: attacker.z });
  if (victim.health > 0) return;
  victim.health = 0;
  victim.alive = false;
  broadcast(room, { type: 'feed', text: attacker ? `${attacker.name} eliminated ${victim.name}` : `${victim.name} was caught by the circle` });
  if (attacker) attacker.kills++;
  send(victim, { type: 'killed', by: attacker?.name, by_id: attacker?.id });
}

let next_id = 1;
new WebSocketServer({ server, maxPayload: 4096 }).on('connection', socket => {
  const player = { id: next_id++, socket, alive: false };
  let room = null;
  socket.on('message', raw => {
    let data;
    try { data = JSON.parse(raw); } catch { return; }
    if (!data) return;
    if (data.type === 'join' && !room) {
      const code = String(data.code || 'ROOM1').toUpperCase().slice(0, 8);
      player.name = String(data.name || 'Soldier').slice(0, 12);
      if (!rooms.has(code)) rooms.set(code, { code, players: [], playing: false });
      room = rooms.get(code);
      player.avatar = [0, 1, 2, 3].includes(data.avatar) ? data.avatar : 0;
      room.players.push(player);
      return lobby(room);
    }
    if (!room) return;
    if (data.type === 'start' && !room.playing && room.players[0] === player && room.players.length >= 2) start_match(room);
    if (!room.playing || !player.alive) return;
    if (data.type === 'move' && [data.x, data.z, data.angle].every(Number.isFinite)) {
      Object.assign(player, { x: data.x, z: data.z, angle: data.angle, pitch: Number(data.pitch) || 0, y: Number(data.y) || 0, stance: [0, 1, 2].includes(data.stance) ? data.stance : 0, moving: !!data.moving, ready: !!data.ready });
      if (player.owned.includes(data.gun)) player.gun = data.gun;
    }
    if (data.type === 'shot' && player.gun && Array.isArray(data.hits)) {
      broadcast(room, { type: 'shot', id: player.id, gun: player.gun, flesh: data.hits.length > 0, ends: Array.isArray(data.ends) ? data.ends.slice(0, 8) : [] });
      data.hits.slice(0, player.gun === 'Shotgun' ? 8 : 1).forEach(hit => {
        const id = hit?.id;
        const victim = room.players.find(p => p.id === id && p !== player);
        if (victim) hurt(room, victim, damage[player.gun] * (hit.head ? 2 : 1), player);
      });
      check_winner(room);
    }
    if (data.type === 'bomb' && player.bombs > 0 && Number.isFinite(player.angle)) {
      player.bombs--;
      const from = { x: player.x, y: player.y + 1.5, z: player.z };
      const { x, y, z } = world.throw_to(from.x, from.y, from.z, player.angle, player.pitch || 0);
      broadcast(room, { type: 'bomb', from, x, y, z });
      setTimeout(() => {
        if (!room.playing) return;
        room.players.forEach(p => { if (p !== player && Math.hypot(p.x - x, p.z - z) <= 50) hurt(room, p, 50, player); });
        check_winner(room);
      }, 1500);
    }
    if (data.type === 'pick') {
      const item = room.items.find(i => i.id === data.item_id);
      if (!item || Math.hypot(item.x - player.x, item.z - player.z) > 2.5 || Math.abs(item.y - player.y) > 1.5) return;
      if (item.type === 'Medkit') {
        if (player.health >= 100) return;
        player.health = Math.min(100, player.health + 15);
      } else if (item.type === 'Armour') {
        if (player.armour >= 50) return;
        player.armour = 50;
      } else if (item.type === 'Bomb') {
        if (player.bombs >= 3) return;
        player.bombs++;
      } else {
        if (player.owned.includes(item.type) || player.owned.length >= 4) return;
        player.owned.push(item.type);
        if (!player.gun) player.gun = item.type;
      }
      room.items.splice(room.items.indexOf(item), 1);
      broadcast(room, { type: 'picked', item_id: item.id, id: player.id, item_type: item.type });
    }
  });
  socket.on('close', () => {
    if (!room) return;
    room.players.splice(room.players.indexOf(player), 1);
    if (!room.players.length) return rooms.delete(room.code);
    check_winner(room);
    lobby(room);
  });
});

setInterval(() => rooms.forEach(room => {
  if (!room.playing) return;
  room.radius = Math.max(8, room.radius - 0.03);
  room.players.forEach(p => { if (Math.hypot(p.x, p.z) > room.radius) hurt(room, p, 0.25, null); });
  broadcast(room, { type: 'snapshot', radius: room.radius, players: room.players.map(({ socket, ...p }) => p) });
  check_winner(room);
}), 50);

server.listen(port, '0.0.0.0', () => {
  console.log(`On this computer: http://localhost:${port}`);
  Object.values(os.networkInterfaces()).flat().filter(n => n.family === 'IPv4' && !n.internal)
    .forEach(n => console.log(`Share on your network: http://${n.address}:${port}`));
});
