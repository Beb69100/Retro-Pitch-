const boxTargets = [
    [HALF_L - 7.5, game.cornerSide * 6.5],
    [HALF_L - 10.5, 0],
    [HALF_L - 8.5, -game.cornerSide * 7.5],
    [HALF_L - 14.5, game.cornerSide * 4.5],
    [HALF_L - 14.5, -game.cornerSide * 4.5],
  ];
  // Les 2 DC (postes 2 et 3) montent dans la surface ; les latéraux (1 et 4) couvrent le contre
  const boxOrder = [9, 2, 3, 8, 10, 5, 6, 7];
  const boxMap = new Map();
  let bIdx = 0;
  for (const idx of boxOrder) {
    if (bIdx >= boxTargets.length) break;
    const pl = game.home[idx];
    if (pl && pl.id !== taker.id && !pl.sentOff) {
      boxMap.set(pl.id, boxTargets[bIdx++]);
    }
  }
  game.home.forEach((p, i) => {
    p.hidden = Boolean(p.sentOff); p.vx = 0; p.vy = 0; p.speed = 0; p.stopped = true;
    p.callRunTimer = 0; p.contactTimer = 0; p.boxTimer = 0; p.fallTimer = 0; p.oneTwoTarget = false;
    if (i === 0) { p.x = -49; p.y = 0; }
    else if (p.id === taker.id) { p.x = cornerX - 0.8; p.y = cornerY; }
    else if (boxMap.has(p.id)) {
      const [bx, by] = boxMap.get(p.id);
      p.x = bx; p.y = by;
    } else if (i === 1 || i === 4) {
      // Latéraux en couverture du contre à la ligne médiane
      p.x = 4; p.y = i === 1 ? -11 : 11;
    } else {
      // Soutien aux abords de la surface
      p.x = HALF_L - 21; p.y = (i % 2 === 0 ? -7 : 7);
    }
  });

  game.away.forEach((p, i) => {
    p.hidden = Boolean(p.sentOff); p.vx = 0; p.vy = 0; p.speed = 0;
    p.tackleTimer = 0; p.fallTimer = 0; p.diveTimer = 0; p.diveDelay = 0; p.rushing = false;
    if (i === 0) { p.x = HALF_L - 1.5; p.y = game.cornerSide * 1.2; }
    else if (i === 9) {
      // Attaquant adverse prêt à partir en contre à la ligne médiane
      p.x = 2; p.y = 0;
    } else if (i <= 5) {
      p.x = HALF_L - 8.5 - (i % 2) * 3.0;
      p.y = (i - 3) * 4.2;
    } else {
      p.x = HALF_L - 16; p.y = (i - 8) * 5.5;
    }
  });
