(function (root) {
  let seed = 11;
  const seeded = (min, max) => { seed = (seed * 16807) % 2147483647; return min + seed / 2147483647 * (max - min); };
  const half_size = 70, floor_height = 3.2;
  const houses = [[-42,-40],[0,-46],[42,-38],[-44,4],[0,0],[44,6],[-30,44],[30,42]].map(([x, z]) => ({ x, z }));
  const boxes = [];
  // x, z are centres, y is the bottom
  const add = (kind, x, y, z, w, h, d) => boxes.push({ kind, x, y, z, w, h, d });
  houses.forEach(({ x, z }, index) => {
    const wall = `wall${index % 3}`;
    for (let level = 0; level < 3; level++) {
      const y = level * floor_height;
      for (const side of [-1, 1]) for (const along_x of [true, false]) {
        const piece = (offset, length, bottom, height) => along_x
          ? add(wall, x + offset, y + bottom, z + side * 6, length, height, 0.4)
          : add(wall, x + side * 6, y + bottom, z + offset, 0.4, height, length);
        for (const [offset, length] of [[-5.3, 1.8], [0, 2.4], [5.3, 1.8]]) if (!(level === 0 && along_x && side === 1 && offset === 0)) piece(offset, length, 0, floor_height);
        for (const offset of [-2.8, 2.8]) { piece(offset, 3.2, 0, 1); piece(offset, 3.2, 2.5, 0.7); }
        if (level === 0 && along_x && side === 1) piece(0, 2.4, 2.5, 0.7);
      }
      if (level < 2 || index % 2 === 0) {
        const side = level === 1 ? 1 : -1;
        for (let step = 0; step < 11; step++) add('stair', x + side * 4.8, y, z - 3.2 + step * 0.6, 1.8, (step + 1) * floor_height / 11, 0.6);
        add(level === 2 ? 'roof' : 'floor', x - side * 0.9, y + 3, z, 9.8, 0.2, 11.6);
        add(level === 2 ? 'roof' : 'floor', x + side * 4.9, y + 3, z + 4.45, 1.8, 0.2, 2.7);
        add(level === 2 ? 'roof' : 'floor', x + side * 4.9, y + 3, z - 4.65, 1.8, 0.2, 2.3);
      }
    }
    if (index % 2) add('roof', x, 9.6, z, 12.8, 0.35, 12.8);
    else for (const side of [-1, 1]) {
      add(wall, x, 9.6, z + side * 5.9, 12.2, 1, 0.3);
      add(wall, x + side * 5.9, 9.6, z, 0.3, 1, 11.5);
    }
  });
  const trees = [];
  while (trees.length < 60) {
    const x = seeded(-66, 66), z = seeded(-66, 66);
    if (houses.some(h => Math.abs(x - h.x) < 10 && Math.abs(z - h.z) < 10)) continue;
    trees.push({ x, z });
    add('trunk', x, 0, z, 0.8, 4, 0.8);
  }
  // grid lookup so collision and bullets only test nearby boxes
  const grid = new Map(), cell = v => Math.floor(v / 8);
  boxes.forEach(b => {
    for (let i = cell(b.x - b.w / 2 - 1); i <= cell(b.x + b.w / 2 + 1); i++)
      for (let k = cell(b.z - b.d / 2 - 1); k <= cell(b.z + b.d / 2 + 1); k++) {
        const key = `${i},${k}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(b);
      }
  });
  const near = (x, z) => grid.get(`${cell(x)},${cell(z)}`) || [];
  const hit = (x, y, z, pad, height) => near(x, z).some(b => Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad && y < b.y + b.h && y + height > b.y);
  const ground = (x, y, z) => near(x, z).reduce((top, b) => Math.abs(x - b.x) < b.w / 2 + 0.2 && Math.abs(z - b.z) < b.d / 2 + 0.2 && b.y + b.h <= y + 0.45 ? Math.max(top, b.y + b.h) : top, 0);
  const throw_to = (x, y, z, angle, pitch) => {
    let vy = Math.sin(pitch) * 18 + 6;
    const speed = Math.cos(pitch) * 18;
    for (let t = 0; t < 1.5; t += 0.05) {
      const next_x = x + Math.sin(angle) * speed * 0.05, next_z = z + Math.cos(angle) * speed * 0.05;
      vy -= 0.8;
      const next_y = y + vy * 0.05;
      if (next_y < 0 || hit(next_x, next_y, next_z, 0.1, 0.1)) break;
      x = next_x; y = next_y; z = next_z;
    }
    return { x, y, z };
  };
  const world = { half_size, floor_height, houses, boxes, trees, hit, ground, throw_to };
  if (typeof module !== 'undefined') module.exports = world; else root.world = world;
})(this);
