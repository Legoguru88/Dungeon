'use client';

import { useEffect, useRef, useState } from 'react';

const WIDTH = 960;
const HEIGHT = 540;
const PLAYER_RADIUS = 14;
const ENEMY_MELEE_RADIUS = 52;
const MELEE_CONE_HALF_ANGLE = Math.PI / 5;
const MELEE_CONE_COS = Math.cos(MELEE_CONE_HALF_ANGLE);
const ENEMY_MELEE_WINDUP_MS = 500;
const ENEMY_MELEE_COOLDOWN_MS = 1000;
const ENEMY_MELEE_SWING_MS = 320;
const LEVEL_ENEMY_SPAWN_WINDOW_MS = 24000;
const MIN_ENEMY_SPAWN_INTERVAL_MS = 180;
const DOMAIN_OTHERWORLD_SCALE_PER_LEVEL_MS = 350;
const SUKUNA_BOSS_SPAWN_LEVEL = 5;
const SUKUNA_DOMAIN_DURATION_MS = 4000;
const SUKUNA_PLAYER_DOMAIN_DEBUFF_MS = 3200;
const SUKUNA_PLAYER_SLOW_MULTIPLIER = 0.45;
const SUKUNA_PLAYER_DAMAGE_NERF_MULTIPLIER = 0.55;
const SUKUNA_DOMAIN_EXPAND_MS = 650;
const SUKUNA_DOMAIN_CONTRACT_MS = 650;
const SUKUNA_DAMAGE_SCALE_PER_LEVEL = 0.001;
const SUKUNA_DISMANTLE_DAMAGE_MULTIPLIER = 0.75;
const SUKUNA_DISMANTLE_RANGE_BASE = 250;
const SUKUNA_DISMANTLE_RANGE_PER_LEVEL = 10;
const SUKUNA_DOMAIN_PULSE_MAX_OFFSET = 90;
const GAME_CONFIG = {
  ammo: {
    redShots: 3,
    blueOrbs: 3,
    domainExpansions: 1,
  },
  timings: {
    domainCooldownMs: 20000,
    domainOtherWorldMs: 4500,
    blueDurationMs: 10000,
  },
  upgrades: {
    attackMultiplier: 1.5,
    speedBonus: 0.5,
    healthBonus: 100,
    healthHealOnUpgrade: 25,
  },
};

const HITBOX_KIND = {
  LINE: 'line',
  ARC: 'arc',
  CIRCLE: 'circle',
};

const ABILITIES = [
  {
    id: 'arc-lattice',
    name: 'Arc Lattice',
    description: 'Crit hits chain lightning to a nearby enemy (55% dmg)',
    apply: (state) => {
      state.special.chainLightning = true;
    },
  },
  {
    id: 'cryo-rounds',
    name: 'Cryo Rounds',
    description: 'Bullets chill enemies (-40% speed for 1.2s)',
    apply: (state) => {
      state.special.frostRounds = true;
    },
  },
  {
    id: 'nova-stride',
    name: 'Nova Stride',
    description: 'While moving, release a shockwave every 0.9s',
    apply: (state) => {
      state.special.novaStride = true;
    },
  },
  {
    id: 'soul-siphon',
    name: 'Soul Siphon',
    description: 'Heal 3 HP on kill',
    apply: (state) => {
      state.special.lifeOnKill += 3;
    },
  },
  {
    id: 'echo-trigger',
    name: 'Echo Trigger',
    description: 'Every 4th shot fires two extra angled bullets',
    apply: (state) => {
      state.special.echoTrigger = true;
    },
  },
  {
    id: 'big-shots',
    name: 'Big Shots',
    description: '+35% bullet damage',
    apply: (state) => {
      state.stats.bulletDamage *= 1.35;
    },
  },
  {
    id: 'rapid-fire',
    name: 'Rapid Fire',
    description: '+22% fire rate',
    apply: (state) => {
      state.stats.fireCooldown = Math.max(80, state.stats.fireCooldown * 0.78);
    },
  },
  {
    id: 'vital-core',
    name: 'Vital Core',
    description: '+30 max HP, heal 20 HP',
    apply: (state) => {
      state.stats.maxHp += 30;
      state.stats.hp = Math.min(state.stats.maxHp, state.stats.hp + 20);
    },
  },
];

function distance(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

function isInsideCone(origin, target, dirX, dirY, range, coneCos) {
  const toX = target.x - origin.x;
  const toY = target.y - origin.y;
  const dist = Math.hypot(toX, toY);
  if (dist > range || dist <= 0.0001) return false;
  const nx = toX / dist;
  const ny = toY / dist;
  return nx * dirX + ny * dirY >= coneCos;
}

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function pointLineDistance(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const wx = px - x1;
  const wy = py - y1;
  const c1 = wx * vx + wy * vy;
  if (c1 <= 0) return Math.hypot(px - x1, py - y1);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - x2, py - y2);
  const b = c1 / c2;
  const bx = x1 + b * vx;
  const by = y1 + b * vy;
  return Math.hypot(px - bx, py - by);
}

function pickThree() {
  const pool = [...ABILITIES];
  const cards = [];
  while (cards.length < 3 && pool.length) {
    const i = Math.floor(Math.random() * pool.length);
    cards.push(pool.splice(i, 1)[0]);
  }
  return cards;
}

function createEnemy(level) {
  const side = Math.floor(Math.random() * 4);
  const margin = 30;
  const speedScale = 1 + level * 0.08;
  const hpScale = 2.6 + level * 0.9;
  const dmgScale = 1 + level * 0.1;

  let x = 0;
  let y = 0;
  if (side === 0) {
    x = Math.random() * WIDTH;
    y = -margin;
  } else if (side === 1) {
    x = WIDTH + margin;
    y = Math.random() * HEIGHT;
  } else if (side === 2) {
    x = Math.random() * WIDTH;
    y = HEIGHT + margin;
  } else {
    x = -margin;
    y = Math.random() * HEIGHT;
  }

  return {
    x,
    y,
    r: 12 + Math.random() * 8,
    hp: 38 * hpScale,
    maxHp: 38 * hpScale,
    speed: (1 + Math.random() * 1.1) * speedScale,
    damage: (8 + Math.random() * 7) * dmgScale,
    slowUntil: 0,
    blueLatched: false,
    lastAttackAt: 0,
    lastAttackUntil: 0,
    lastAttackDirX: 1,
    lastAttackDirY: 0,
    meleeRangeSince: 0,
  };
}

function createSukunaBoss(level) {
  const hpScale = 1 + level * 0.32;
  const dmgScale = 1 + level * SUKUNA_DAMAGE_SCALE_PER_LEVEL;
  return {
    x: WIDTH * 0.5,
    y: HEIGHT * 0.2,
    r: 28,
    hp: 1100 * hpScale,
    maxHp: 1100 * hpScale,
    speed: 1.9 + level * 0.06,
    damage: 16 * dmgScale,
    slowUntil: 0,
    blueLatched: false,
    lastAttackAt: 0,
    lastAttackUntil: 0,
    lastAttackDirX: 1,
    lastAttackDirY: 0,
    meleeRangeSince: 0,
    isBoss: true,
    bossName: 'Sukuna',
    nextDismantleAt: 0,
    nextCleaveAt: 0,
    nextDomainAt: 0,
    domainActiveUntil: 0,
    nextDomainPulseAt: 0,
    cleaveDashUntil: 0,
    cleaveDashVx: 0,
    cleaveDashVy: 0,
  };
}

function isBossLevel(level) {
  return level >= SUKUNA_BOSS_SPAWN_LEVEL && level % 5 === 0;
}

function getLevelAbilityAmmo(level) {
  return 3 + level;
}

function getDomainOtherWorldDurationMs(level) {
  return Math.min(
    12000,
    GAME_CONFIG.timings.domainOtherWorldMs + Math.max(0, level - 1) * DOMAIN_OTHERWORLD_SCALE_PER_LEVEL_MS
  );
}

export default function Page() {
  const canvasRef = useRef(null);
  const keysRef = useRef({});
  const mouseRef = useRef({ x: WIDTH / 2, y: HEIGHT / 2, down: false });
  const stateRef = useRef(null);

  const [gameState, setGameState] = useState('playing');
  const [level, setLevel] = useState(1);
  const [showLevelPad, setShowLevelPad] = useState(false);
  const [levelPadValue, setLevelPadValue] = useState('');
  const [infHealth, setInfHealth] = useState(false);
  const [hud, setHud] = useState({
    hp: 100,
    maxHp: 100,
    enemies: 0,
    levelTarget: 0,
    selected: [],
    attack: 18,
    speed: 3.7,
    bossActive: false,
    bossName: '',
    bossHp: 0,
    bossMaxHp: 0,
  });

  useEffect(() => {
    stateRef.current = {
      player: {
        x: WIDTH / 2,
        y: HEIGHT / 2,
      },
      stats: {
        hp: 100,
        maxHp: 100,
        speed: 3.7,
        bulletDamage: 18,
        fireCooldown: 260,
        bulletLife: 80,
        pierce: 0,
        contactReduction: 0,
        critChance: 0.08,
      },
      bullets: [],
      enemyHitboxes: [],
      dashTrails: [],
      redShots: [],
      purpleBursts: [],
      enemies: [],
      domainHiddenEnemies: [],
      enemyDomainHiddenEnemies: [],
      killsNeeded: 14,
      kills: 0,
      lastShotAt: 0,
      touchedAt: 0,
      selectedAbilities: [],
      special: {
        chainLightning: false,
        frostRounds: false,
        novaStride: false,
        echoTrigger: false,
        lifeOnKill: 0,
        domainExpansionOwned: false,
        domainCooldownUntil: 0,
        domainPhase: 'idle',
        domainPhaseStartedAt: 0,
        domainOtherWorldUntil: 0,
        domainExpandMs: 700,
        domainContractMs: 700,
        domainCenterX: WIDTH / 2,
        domainCenterY: HEIGHT / 2,
        domainRadius: 185,
        domainCurrentRadius: 0,
        blueActiveUntil: 0,
        blueX: WIDTH / 2,
        blueY: HEIGHT / 2,
        blueVx: 0,
        blueVy: 0,
        blueRadius: 18,
        bluePrimed: false,
        redAmmo: getLevelAbilityAmmo(1),
        blueAmmo: getLevelAbilityAmmo(1),
        domainAmmo: GAME_CONFIG.ammo.domainExpansions,
        enemyDomainUntil: 0,
        enemyDomainPhase: 'idle',
        enemyDomainStartedAt: 0,
        enemyDomainCenterX: WIDTH / 2,
        enemyDomainCenterY: HEIGHT / 2,
        enemyDomainRadius: 210,
        enemyDomainCurrentRadius: 0,
        enemyDomainOtherWorldUntil: 0,
      },
      shotCount: 0,
      lastNovaAt: 0,
      prevZeroDown: false,
      prevOneDown: false,
      prevTwoDown: false,
      prevJDown: false,
      chainDashQueue: [],
      chainDashTarget: null,
      shakeTime: 0,
      shakePower: 0,
      lastEnemySpawnAt: 0,
      level: 1,
      bossSpawned: false,
      bossLevelSpawnedFor: 0,
    };

    const initialEnemies = 2;
    for (let i = 0; i < initialEnemies; i++) {
      stateRef.current.enemies.push(createEnemy(1));
    }

    setHud({
      hp: stateRef.current.stats.hp,
      maxHp: stateRef.current.stats.maxHp,
      enemies: stateRef.current.enemies.length,
      levelTarget: stateRef.current.killsNeeded,
      selected: [],
      attack: stateRef.current.stats.bulletDamage,
      speed: stateRef.current.stats.speed,
      bossActive: false,
      bossName: '',
      bossHp: 0,
      bossMaxHp: 0,
    });
  }, []);

  useEffect(() => {
    const jumpToLevel = (targetLevel) => {
      const s = stateRef.current;
      if (!s) return;
      const nextLevel = Math.max(1, Math.floor(targetLevel));
      s.level = nextLevel;
      s.kills = 0;
      s.killsNeeded = Math.floor(14 + nextLevel * 6.5);
      s.enemies = [];
      s.domainHiddenEnemies = [];
      s.enemyDomainHiddenEnemies = [];
      s.lastEnemySpawnAt = 0;
      s.bossSpawned = false;
      s.bossLevelSpawnedFor = 0;
      s.chainDashQueue = [];
      s.chainDashTarget = null;
      s.enemyHitboxes = [];
      s.redShots = [];
      s.purpleBursts = [];
      s.bullets = [];
      s.special.domainPhase = 'idle';
      s.special.domainCurrentRadius = 0;
      s.special.enemyDomainPhase = 'idle';
      s.special.enemyDomainCurrentRadius = 0;
      s.special.enemyDomainUntil = 0;
      s.special.enemyDomainOtherWorldUntil = 0;
      s.stats.hp = s.stats.maxHp;
      s.special.redAmmo = getLevelAbilityAmmo(nextLevel);
      s.special.blueAmmo = getLevelAbilityAmmo(nextLevel);
      s.special.domainAmmo = GAME_CONFIG.ammo.domainExpansions;

      if (isBossLevel(nextLevel)) {
        const boss = createSukunaBoss(nextLevel);
        boss.nextDismantleAt = performance.now() + 700;
        boss.nextCleaveAt = performance.now() + 2200;
        boss.nextDomainAt = performance.now() + 5200;
        s.enemies.push(boss);
        s.bossSpawned = true;
        s.bossLevelSpawnedFor = nextLevel;
      } else {
        const enemyCount = Math.max(2, Math.min(10, 2 + Math.floor(nextLevel * 0.7)));
        for (let i = 0; i < enemyCount; i++) {
          s.enemies.push(createEnemy(nextLevel));
        }
      }

      setLevel(nextLevel);
      setHud((prev) => ({
        ...prev,
        hp: Math.round(s.stats.hp),
        maxHp: Math.round(s.stats.maxHp),
        enemies: s.enemies.length,
        levelTarget: s.killsNeeded,
      }));
      setGameState('playing');
    };

    const down = (e) => {
      if (e.key.toLowerCase() === 'c' && !e.repeat) {
        setShowLevelPad((v) => !v);
      }
      if (e.key.toLowerCase() === 'i' && !e.repeat) {
        setInfHealth((v) => !v);
      }
      if (showLevelPad && e.key === 'Enter') {
        const target = Number(levelPadValue);
        if (!Number.isNaN(target) && target > 0) {
          jumpToLevel(target);
          setLevelPadValue('');
          setShowLevelPad(false);
        }
      }
      keysRef.current[e.key.toLowerCase()] = true;
    };
    const up = (e) => {
      keysRef.current[e.key.toLowerCase()] = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [showLevelPad, levelPadValue]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;

    const onMove = (e) => {
      const rect = c.getBoundingClientRect();
      mouseRef.current.x = ((e.clientX - rect.left) / rect.width) * WIDTH;
      mouseRef.current.y = ((e.clientY - rect.top) / rect.height) * HEIGHT;
    };
    const onDown = () => (mouseRef.current.down = true);
    const onUp = () => (mouseRef.current.down = false);

    c.addEventListener('mousemove', onMove);
    c.addEventListener('mousedown', onDown);
    window.addEventListener('mouseup', onUp);

    return () => {
      c.removeEventListener('mousemove', onMove);
      c.removeEventListener('mousedown', onDown);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  useEffect(() => {
    let raf;
    let last = performance.now();

    const loop = (now) => {
      const dt = Math.min(33, now - last) / 16.67;
      last = now;
      if (gameState === 'playing') step(now, dt);
      draw();
      raf = requestAnimationFrame(loop);
    };

    const step = (now, dt) => {
      const s = stateRef.current;
      if (!s) return;

      const p = s.player;
      const st = s.stats;
      const keys = keysRef.current;
      const playerInEnemyDomain = now < s.special.enemyDomainUntil;
      const playerMoveMultiplier = playerInEnemyDomain ? SUKUNA_PLAYER_SLOW_MULTIPLIER : 1;
      const playerDamageMultiplier = playerInEnemyDomain ? SUKUNA_PLAYER_DAMAGE_NERF_MULTIPLIER : 1;

      let dx = 0;
      let dy = 0;
      const chainDashing = Boolean(s.chainDashTarget) || s.chainDashQueue.length > 0;
      if (!chainDashing) {
        if (keys.w || keys.arrowup) dy -= 1;
        if (keys.s || keys.arrowdown) dy += 1;
        if (keys.a || keys.arrowleft) dx -= 1;
        if (keys.d || keys.arrowright) dx += 1;
      }
      const mag = Math.hypot(dx, dy) || 1;
      const moving = Math.hypot(dx, dy) > 0;
      const prevPlayerX = p.x;
      const prevPlayerY = p.y;
      p.x += (dx / mag) * st.speed * playerMoveMultiplier * dt;
      p.y += (dy / mag) * st.speed * playerMoveMultiplier * dt;
      p.x = Math.max(PLAYER_RADIUS, Math.min(WIDTH - PLAYER_RADIUS, p.x));
      p.y = Math.max(PLAYER_RADIUS, Math.min(HEIGHT - PLAYER_RADIUS, p.y));

      const damageEnemy = (enemy, amount) => {
        enemy.hp -= amount;
        if (enemy.hp <= 0) {
          const idx = s.enemies.indexOf(enemy);
          if (idx !== -1) {
            s.enemies.splice(idx, 1);
            s.kills += 1;
            if (s.special.lifeOnKill > 0) {
              s.stats.hp = Math.min(s.stats.maxHp, s.stats.hp + s.special.lifeOnKill);
            }
          }
          return true;
        }
        return false;
      };

      const damageEnemyFromPlayer = (enemy, amount) => damageEnemy(enemy, amount * playerDamageMultiplier);

      const triggerShake = (time, power) => {
        s.shakeTime = Math.max(s.shakeTime, time);
        s.shakePower = Math.max(s.shakePower, power);
      };

      const pushLineHitbox = (x1, y1, x2, y2, width, damage, ttl = 14) => {
        s.enemyHitboxes.push({
          kind: HITBOX_KIND.LINE,
          x1,
          y1,
          x2,
          y2,
          width,
          damage,
          life: ttl,
          maxLife: ttl,
          hit: false,
        });
      };

      const pushArcHitbox = (cx, cy, radius, startAngle, endAngle, thickness, damage, ttl = 10) => {
        s.enemyHitboxes.push({
          kind: HITBOX_KIND.ARC,
          cx,
          cy,
          radius,
          startAngle,
          endAngle,
          thickness,
          damage,
          life: ttl,
          maxLife: ttl,
          hit: false,
        });
      };

      const pushCircleHitbox = (cx, cy, radius, damage, ttl = 20, prime = 12) => {
        s.enemyHitboxes.push({
          kind: HITBOX_KIND.CIRCLE,
          cx,
          cy,
          radius,
          damage,
          life: ttl,
          maxLife: ttl,
          prime,
          fromSukunaDomain: false,
          hit: false,
        });
      };

      const applySukunaDomainToPlayer = () => {
        s.special.enemyDomainUntil = Math.max(s.special.enemyDomainUntil, now + SUKUNA_PLAYER_DOMAIN_DEBUFF_MS);
      };

      const sukunaDismantle = (boss) => {
        const aimX = p.x - boss.x;
        const aimY = p.y - boss.y;
        const a = Math.atan2(aimY, aimX);
        const lineLen = SUKUNA_DISMANTLE_RANGE_BASE + s.level * SUKUNA_DISMANTLE_RANGE_PER_LEVEL;
        for (let i = -1; i <= 1; i++) {
          const aa = a + i * 0.12;
          const sx = boss.x + Math.cos(aa) * 18;
          const sy = boss.y + Math.sin(aa) * 18;
          const ex = sx + Math.cos(aa) * lineLen;
          const ey = sy + Math.sin(aa) * lineLen;
          pushLineHitbox(sx, sy, ex, ey, 10, boss.damage * (SUKUNA_DISMANTLE_DAMAGE_MULTIPLIER * 0.7), 14);
        }
      };

      const sukunaCleave = (boss) => {
        const aimX = p.x - boss.x;
        const aimY = p.y - boss.y;
        const mag = Math.hypot(aimX, aimY) || 1;
        const dirX = aimX / mag;
        const dirY = aimY / mag;
        boss.cleaveDashVx = dirX * (12 + s.level * 0.45);
        boss.cleaveDashVy = dirY * (12 + s.level * 0.45);
        boss.cleaveDashUntil = now + 230;
        boss.lastAttackDirX = dirX;
        boss.lastAttackDirY = dirY;
        boss.lastAttackUntil = now + 260;
        const facing = Math.atan2(dirY, dirX);
        pushArcHitbox(boss.x, boss.y, 78, facing - 0.7, facing + 0.7, 22, boss.damage * 1.45, 12);
      };

      const sukunaDomain = (boss) => {
        if (s.special.enemyDomainPhase !== 'idle') return;
        s.special.enemyDomainPhase = 'expand';
        s.special.enemyDomainStartedAt = now;
        s.special.enemyDomainCenterX = boss.x;
        s.special.enemyDomainCenterY = boss.y;
        s.special.enemyDomainCurrentRadius = 0;
        s.special.enemyDomainOtherWorldUntil = 0;
        boss.domainActiveUntil = now + SUKUNA_DOMAIN_DURATION_MS;
        boss.nextDomainPulseAt = now;
      };

      const triggerPurpleBurstAtBlue = () => {
        const burstRadius = 150;
        s.purpleBursts.push({
          x: s.special.blueX,
          y: s.special.blueY,
          radius: 0,
          maxRadius: burstRadius,
          phase: 'expand',
          expandRate: 6.2,
          contractRate: 7.2,
          pullStrength: 3.1,
          explosionRadius: 86,
          explosionDamage: 280,
          exploded: false,
          life: 20,
          maxLife: 20,
        });
        triggerShake(10, 6);
        s.special.blueActiveUntil = 0;
        s.special.bluePrimed = false;
      };

      if (s.special.domainPhase === 'expand') {
        const elapsed = Math.max(0, now - s.special.domainPhaseStartedAt);
        const progress = Math.min(1, elapsed / s.special.domainExpandMs);
        s.special.domainCurrentRadius = s.special.domainRadius * progress;
        const dcx = s.special.domainCenterX;
        const dcy = s.special.domainCenterY;
        const domainDist = Math.hypot(p.x - dcx, p.y - dcy);
        const wasInside = Math.hypot(prevPlayerX - dcx, prevPlayerY - dcy) <= s.special.domainCurrentRadius;
        const lockRadius = wasInside
          ? s.special.domainCurrentRadius - PLAYER_RADIUS
          : s.special.domainCurrentRadius + PLAYER_RADIUS;
        if (domainDist > lockRadius) {
          const ux = (p.x - dcx) / (domainDist || 1);
          const uy = (p.y - dcy) / (domainDist || 1);
          p.x = dcx + ux * lockRadius;
          p.y = dcy + uy * lockRadius;
        }
        if (progress >= 1) {
          const caught = [];
          const hidden = [];
          for (const enemy of s.enemies) {
            if (distance(enemy, { x: s.special.domainCenterX, y: s.special.domainCenterY }) <= s.special.domainRadius + enemy.r) {
              enemy.x = enemy.r + Math.random() * (WIDTH - enemy.r * 2);
              enemy.y = enemy.r + Math.random() * (HEIGHT - enemy.r * 2);
              caught.push(enemy);
            } else {
              hidden.push(enemy);
            }
          }
          s.enemies = caught;
          s.domainHiddenEnemies = hidden;
          s.special.domainPhase = 'contract';
          s.special.domainPhaseStartedAt = now;
          triggerShake(10, 6);
        }
      } else if (s.special.domainPhase === 'contract') {
        const elapsed = Math.max(0, now - s.special.domainPhaseStartedAt);
        const progress = Math.min(1, elapsed / s.special.domainContractMs);
        s.special.domainCurrentRadius = s.special.domainRadius * (1 - progress);
        const dcx = s.special.domainCenterX;
        const dcy = s.special.domainCenterY;
        const pdx = dcx - p.x;
        const pdy = dcy - p.y;
        const pdist = Math.hypot(pdx, pdy) || 1;
        p.x += (pdx / pdist) * 3.6 * dt;
        p.y += (pdy / pdist) * 3.6 * dt;
        if (progress >= 1) {
          s.special.domainCurrentRadius = 0;
          s.special.domainPhase = 'otherworld';
          s.special.domainOtherWorldUntil = now + getDomainOtherWorldDurationMs(s.level);
          triggerShake(18, 10);
          p.x = PLAYER_RADIUS + Math.random() * (WIDTH - PLAYER_RADIUS * 2);
          p.y = PLAYER_RADIUS + Math.random() * (HEIGHT - PLAYER_RADIUS * 2);
        }
      } else if (s.special.domainPhase === 'otherworld') {
        s.special.domainCurrentRadius = 0;
        if (now >= s.special.domainOtherWorldUntil) {
          s.special.domainPhase = 'idle';
          if (s.domainHiddenEnemies.length > 0) {
            s.enemies.push(...s.domainHiddenEnemies);
            s.domainHiddenEnemies = [];
          }
        }
      } else {
        s.special.domainCurrentRadius = 0;
      }

      if (s.special.enemyDomainPhase === 'expand') {
        const elapsed = Math.max(0, now - s.special.enemyDomainStartedAt);
        const progress = Math.min(1, elapsed / SUKUNA_DOMAIN_EXPAND_MS);
        s.special.enemyDomainCurrentRadius = s.special.enemyDomainRadius * progress;
        if (progress >= 1) {
          s.special.enemyDomainPhase = 'contract';
          s.special.enemyDomainStartedAt = now;
        }
      } else if (s.special.enemyDomainPhase === 'contract') {
        const elapsed = Math.max(0, now - s.special.enemyDomainStartedAt);
        const progress = Math.min(1, elapsed / SUKUNA_DOMAIN_CONTRACT_MS);
        s.special.enemyDomainCurrentRadius = s.special.enemyDomainRadius * (1 - progress);
        if (progress >= 1) {
          const boss = s.enemies.find((enemy) => enemy.isBoss);
          s.special.enemyDomainCurrentRadius = 0;
          s.special.enemyDomainPhase = 'otherworld';
          s.special.enemyDomainOtherWorldUntil = now + SUKUNA_DOMAIN_DURATION_MS;
          if (boss) {
            const kept = [];
            const hidden = [];
            for (const enemy of s.enemies) {
              if (enemy === boss) {
                kept.push(enemy);
              } else {
                hidden.push(enemy);
              }
            }
            s.enemies = kept;
            s.enemyDomainHiddenEnemies = hidden;
          }
        }
      } else if (s.special.enemyDomainPhase === 'otherworld') {
        s.special.enemyDomainCurrentRadius = 0;
        if (now >= s.special.enemyDomainOtherWorldUntil) {
          s.special.enemyDomainPhase = 'idle';
          if (s.enemyDomainHiddenEnemies.length > 0) {
            s.enemies.push(...s.enemyDomainHiddenEnemies);
            s.enemyDomainHiddenEnemies = [];
          }
        }
      } else {
        s.special.enemyDomainCurrentRadius = 0;
      }

      const spawnBullet = (originX, originY, velX, velY, damageMultiplier = 1) => {
        const isCrit = Math.random() < st.critChance;
        s.bullets.push({
          x: originX,
          y: originY,
          vx: velX,
          vy: velY,
          life: st.bulletLife,
          dmg: (isCrit ? st.bulletDamage * 2 : st.bulletDamage) * damageMultiplier,
          isCrit,
          pierceLeft: st.pierce,
        });
      };

      const fireRed = () => {
        const aimX = mouseRef.current.x - p.x;
        const aimY = mouseRef.current.y - p.y;
        const aimMag = Math.hypot(aimX, aimY) || 1;
        const dirX = aimX / aimMag;
        const dirY = aimY / aimMag;
        const speed = 18;
        const damage = st.bulletDamage * 2.6;
        s.redShots.push({
          x: p.x,
          y: p.y,
          vx: dirX * speed,
          vy: dirY * speed,
          damage,
          life: 110,
          r: 5,
        });
      };

      const zeroDown = Boolean(keys['0']);
      if (zeroDown && !s.prevZeroDown && s.special.domainAmmo > 0) {
        s.special.domainExpansionOwned = true;
        if (now >= s.special.domainCooldownUntil) {
          s.special.domainAmmo -= 1;
          s.special.domainPhase = 'expand';
          s.special.domainPhaseStartedAt = now;
          s.special.domainOtherWorldUntil = 0;
          s.special.domainCooldownUntil = now + GAME_CONFIG.timings.domainCooldownMs;
          s.special.domainCenterX = p.x;
          s.special.domainCenterY = p.y;
          s.special.domainCurrentRadius = 0;
          if (!s.selectedAbilities.includes('Gojo: Unlimited Void')) {
            s.selectedAbilities.push('Gojo: Unlimited Void');
          }
          triggerShake(18, 8);
        }
      }
      s.prevZeroDown = zeroDown;

      const oneDown = Boolean(keys['1']);
      if (oneDown && !s.prevOneDown && now >= s.special.blueActiveUntil && s.special.blueAmmo > 0) {
        const aimX = mouseRef.current.x - p.x;
        const aimY = mouseRef.current.y - p.y;
        const aimMag = Math.hypot(aimX, aimY) || 1;
        const speed = 1.8;
        s.special.blueAmmo -= 1;
        s.special.blueX = p.x;
        s.special.blueY = p.y;
        s.special.blueVx = (aimX / aimMag) * speed;
        s.special.blueVy = (aimY / aimMag) * speed;
        s.special.blueActiveUntil = now + GAME_CONFIG.timings.blueDurationMs;
        s.special.bluePrimed = false;
        triggerShake(10, 4);
      }
      s.prevOneDown = oneDown;

      const twoDown = Boolean(keys['2']);
      if (twoDown && !s.prevTwoDown && s.special.redAmmo > 0) {
        s.special.redAmmo -= 1;
        fireRed();
        triggerShake(8, 5);
      }
      s.prevTwoDown = twoDown;

      const jDown = Boolean(keys.j);
      if (jDown && !s.prevJDown && s.special.domainPhase !== 'idle' && !chainDashing) {
        s.chainDashQueue = s.enemies.map((enemy) => ({
          enemy,
          x: enemy.x,
          y: enemy.y,
        }));
        triggerShake(10, 4);
      }
      s.prevJDown = jDown;

      if (!s.chainDashTarget && s.chainDashQueue.length > 0) {
        const next = s.chainDashQueue.shift();
        const towardX = next.x - p.x;
        const towardY = next.y - p.y;
        const towardMag = Math.hypot(towardX, towardY) || 1;
        const overshoot = 24;
        s.chainDashTarget = {
          enemy: next.enemy,
          x: next.x + (towardX / towardMag) * overshoot,
          y: next.y + (towardY / towardMag) * overshoot,
        };
        s.dashTrails.push({
          x1: p.x,
          y1: p.y,
          x2: s.chainDashTarget.x,
          y2: s.chainDashTarget.y,
          life: 11,
          maxLife: 11,
        });
      }

      if (s.chainDashTarget) {
        const tx = s.chainDashTarget.x;
        const ty = s.chainDashTarget.y;
        const dtx = tx - p.x;
        const dty = ty - p.y;
        const dist = Math.hypot(dtx, dty) || 1;
        const dashStep = 11 * dt;
        if (dist <= dashStep) {
          p.x = tx;
          p.y = ty;
          if (s.chainDashTarget.enemy.isBoss) {
            damageEnemyFromPlayer(s.chainDashTarget.enemy, s.chainDashTarget.enemy.maxHp * 0.14);
          } else {
            damageEnemyFromPlayer(s.chainDashTarget.enemy, s.chainDashTarget.enemy.hp + 9999);
          }
          triggerShake(6, 3);
          s.chainDashTarget = null;
        } else {
          p.x += (dtx / dist) * dashStep;
          p.y += (dty / dist) * dashStep;
        }
      }

      for (let ti = s.dashTrails.length - 1; ti >= 0; ti--) {
        s.dashTrails[ti].life -= dt;
        if (s.dashTrails[ti].life <= 0) {
          s.dashTrails.splice(ti, 1);
        }
      }

      for (let ri = s.redShots.length - 1; ri >= 0; ri--) {
        const r = s.redShots[ri];

        if (now < s.special.blueActiveUntil) {
          const hitBlue = distance(r, { x: s.special.blueX, y: s.special.blueY }) <= r.r + s.special.blueRadius;
          if (hitBlue) {
            const enemiesInsideBlue = s.enemies.filter(
              (enemy) => distance(enemy, { x: s.special.blueX, y: s.special.blueY }) <= s.special.blueRadius + enemy.r
            );
            if (enemiesInsideBlue.length === 0 && !s.special.bluePrimed) {
              s.special.bluePrimed = true;
              triggerShake(8, 4);
              s.redShots.splice(ri, 1);
              continue;
            }
            triggerPurpleBurstAtBlue();
            s.redShots.splice(ri, 1);
            continue;
          }
        }

        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.life -= dt;
        if (r.life <= 0 || r.x < -30 || r.y < -30 || r.x > WIDTH + 30 || r.y > HEIGHT + 30) {
          s.redShots.splice(ri, 1);
        }
      }

      if (now < s.special.blueActiveUntil) {
        s.special.blueX += s.special.blueVx * dt;
        s.special.blueY += s.special.blueVy * dt;
        const r = s.special.blueRadius;
        if (s.special.blueX < r || s.special.blueX > WIDTH - r) {
          s.special.blueVx *= -1;
          s.special.blueX = Math.max(r, Math.min(WIDTH - r, s.special.blueX));
        }
        if (s.special.blueY < r || s.special.blueY > HEIGHT - r) {
          s.special.blueVy *= -1;
          s.special.blueY = Math.max(r, Math.min(HEIGHT - r, s.special.blueY));
        }
        if (s.special.bluePrimed) {
          const hasEnemyInside = s.enemies.some(
            (enemy) => distance(enemy, { x: s.special.blueX, y: s.special.blueY }) <= s.special.blueRadius + enemy.r
          );
          if (hasEnemyInside) {
            triggerPurpleBurstAtBlue();
          }
        }
      } else {
        for (const enemy of s.enemies) {
          enemy.blueLatched = false;
        }
        s.special.bluePrimed = false;
      }

      if (mouseRef.current.down && now - s.lastShotAt > st.fireCooldown) {
        s.lastShotAt = now;
        const mx = mouseRef.current.x;
        const my = mouseRef.current.y;
        const bdx = mx - p.x;
        const bdy = my - p.y;
        const bmag = Math.hypot(bdx, bdy) || 1;
        const vx = (bdx / bmag) * 8;
        const vy = (bdy / bmag) * 8;
        spawnBullet(p.x, p.y, vx, vy);
        s.shotCount += 1;

        if (s.special.echoTrigger && s.shotCount % 4 === 0) {
          const angle = Math.atan2(vy, vx);
          const spread = 0.26;
          const v = 8;
          spawnBullet(p.x, p.y, Math.cos(angle + spread) * v, Math.sin(angle + spread) * v, 0.8);
          spawnBullet(p.x, p.y, Math.cos(angle - spread) * v, Math.sin(angle - spread) * v, 0.8);
        }
      }

      if (s.special.novaStride && moving && now - s.lastNovaAt > 900) {
        s.lastNovaAt = now;
        for (const enemy of [...s.enemies]) {
          if (distance(p, enemy) < 110) {
            damageEnemyFromPlayer(enemy, 14 + s.level * 1.8);
          }
        }
      }

      for (let i = s.bullets.length - 1; i >= 0; i--) {
        const b = s.bullets[i];
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.life -= dt;
        if (b.life <= 0 || b.x < -20 || b.y < -20 || b.x > WIDTH + 20 || b.y > HEIGHT + 20) {
          s.bullets.splice(i, 1);
        }
      }

      for (const e of s.enemies) {
        const prevX = e.x;
        const prevY = e.y;
        const ex = p.x - e.x;
        const ey = p.y - e.y;
        const emag = Math.hypot(ex, ey) || 1;
        const enemiesFrozenInVoid = s.special.domainPhase === 'otherworld';
        if (e.isBoss) {
          if (now >= e.nextDomainAt) {
            sukunaDomain(e);
            e.nextDomainAt = now + Math.max(10000, 18000 - s.level * 120);
          } else if (now >= e.nextCleaveAt) {
            sukunaCleave(e);
            e.nextCleaveAt = now + Math.max(3000, 5200 - s.level * 90);
          } else if (now >= e.nextDismantleAt) {
            sukunaDismantle(e);
            e.nextDismantleAt = now + Math.max(1800, 3400 - s.level * 70);
          }

          if (now < e.domainActiveUntil && now >= e.nextDomainPulseAt) {
            const pulseAngle = Math.random() * Math.PI * 2;
            const pulseRadius = Math.random() * SUKUNA_DOMAIN_PULSE_MAX_OFFSET;
            const cx = e.x + Math.cos(pulseAngle) * pulseRadius;
            const cy = e.y + Math.sin(pulseAngle) * pulseRadius;
            const rr = 30 + Math.random() * 46;
            pushCircleHitbox(
              Math.max(rr, Math.min(WIDTH - rr, cx)),
              Math.max(rr, Math.min(HEIGHT - rr, cy)),
              rr,
              e.damage * 1.15,
              20,
              12
            );
            s.enemyHitboxes[s.enemyHitboxes.length - 1].fromSukunaDomain = true;
            e.nextDomainPulseAt = now + 230;
          }
        }
        const domainActive = s.special.domainPhase !== 'idle';
        const sukunaDomainActive = s.special.enemyDomainPhase !== 'idle';
        const domainContracting = s.special.domainPhase === 'contract';
        const domainExpanded = s.special.domainPhase === 'expand';
        const speedMultiplier = domainActive || sukunaDomainActive ? 0.2 : now < e.slowUntil ? 0.6 : 1;
        if (!domainExpanded && !enemiesFrozenInVoid) {
          e.x += (ex / emag) * e.speed * speedMultiplier * dt;
          e.y += (ey / emag) * e.speed * speedMultiplier * dt;
        }
        if (e.isBoss && now < e.cleaveDashUntil && !enemiesFrozenInVoid) {
          e.x += e.cleaveDashVx * dt;
          e.y += e.cleaveDashVy * dt;
        }

        if (domainContracting && !enemiesFrozenInVoid) {
          const pullX = s.special.domainCenterX - e.x;
          const pullY = s.special.domainCenterY - e.y;
          const pullMag = Math.hypot(pullX, pullY) || 1;
          e.x += (pullX / pullMag) * 3.1 * dt;
          e.y += (pullY / pullMag) * 3.1 * dt;
        }

        if (!enemiesFrozenInVoid && now < s.special.blueActiveUntil) {
          const bx = s.special.blueX - e.x;
          const by = s.special.blueY - e.y;
          const bdist = Math.hypot(bx, by) || 1;
          const touchDist = s.special.blueRadius + e.r;
          if (bdist <= touchDist) {
            e.blueLatched = true;
          }
          if (e.blueLatched) {
            const pullStrength = 5.2;
            e.x += (bx / bdist) * pullStrength * dt;
            e.y += (by / bdist) * pullStrength * dt;
            if (bdist < touchDist + 6) {
              e.x = s.special.blueX - (bx / bdist) * (touchDist - 2);
              e.y = s.special.blueY - (by / bdist) * (touchDist - 2);
            }
          }
        }

        if (domainActive) {
          const dcx = s.special.domainCenterX;
          const dcy = s.special.domainCenterY;
          const wasInside = Math.hypot(prevX - dcx, prevY - dcy) <= s.special.domainCurrentRadius;
          const nowDist = Math.hypot(e.x - dcx, e.y - dcy);
          const crossedBoundary =
            (wasInside && nowDist > s.special.domainCurrentRadius - e.r) ||
            (!wasInside && nowDist < s.special.domainCurrentRadius + e.r);
          if (crossedBoundary) {
            e.x = prevX;
            e.y = prevY;
          }
        }

        if (sukunaDomainActive) {
          const dcx = s.special.enemyDomainCenterX;
          const dcy = s.special.enemyDomainCenterY;
          const wasInside = Math.hypot(prevX - dcx, prevY - dcy) <= s.special.enemyDomainCurrentRadius;
          const nowDist = Math.hypot(e.x - dcx, e.y - dcy);
          const crossedBoundary =
            (wasInside && nowDist > s.special.enemyDomainCurrentRadius - e.r) ||
            (!wasInside && nowDist < s.special.enemyDomainCurrentRadius + e.r);
          if (crossedBoundary) {
            e.x = prevX;
            e.y = prevY;
          }
        }
      }

      for (let ri = s.redShots.length - 1; ri >= 0; ri--) {
        const r = s.redShots[ri];
        for (let ei = s.enemies.length - 1; ei >= 0; ei--) {
          const e = s.enemies[ei];
          if (distance(r, e) < e.r + r.r) {
            damageEnemyFromPlayer(e, r.damage);
          }
        }
      }

      for (let bi = s.bullets.length - 1; bi >= 0; bi--) {
        const b = s.bullets[bi];
        for (let ei = s.enemies.length - 1; ei >= 0; ei--) {
          const e = s.enemies[ei];
          if (distance(b, e) < e.r + 4) {
            const wasKilled = damageEnemyFromPlayer(e, b.dmg);

            if (!wasKilled && s.special.frostRounds) {
              e.slowUntil = Math.max(e.slowUntil, now + 1200);
            }

            if (!wasKilled && s.special.chainLightning && b.isCrit) {
              let nearest = null;
              let bestDist = 140;
              for (const other of s.enemies) {
                if (other === e) continue;
                const d = distance(e, other);
                if (d < bestDist) {
                  bestDist = d;
                  nearest = other;
                }
              }
              if (nearest) {
                damageEnemyFromPlayer(nearest, b.dmg * 0.55);
                if (s.special.frostRounds) {
                  nearest.slowUntil = Math.max(nearest.slowUntil, now + 1200);
                }
              }
            }

            if (b.pierceLeft > 0) {
              b.pierceLeft -= 1;
            } else {
              s.bullets.splice(bi, 1);
              break;
            }
          }
        }
      }

      for (let pi = s.purpleBursts.length - 1; pi >= 0; pi--) {
        const pb = s.purpleBursts[pi];
        if (pb.phase === 'expand') {
          pb.radius = Math.min(pb.maxRadius, pb.radius + pb.expandRate * dt);
          if (pb.radius >= pb.maxRadius - 0.001) {
            pb.phase = 'contract';
          }
        } else if (pb.phase === 'contract') {
          pb.radius = Math.max(pb.explosionRadius, pb.radius - pb.contractRate * dt);
          for (const enemy of s.enemies) {
            const dx = pb.x - enemy.x;
            const dy = pb.y - enemy.y;
            const dist = Math.hypot(dx, dy) || 1;
            if (dist <= pb.radius + enemy.r) {
              enemy.x += (dx / dist) * pb.pullStrength * dt;
              enemy.y += (dy / dist) * pb.pullStrength * dt;
            }
          }
          if (pb.radius <= pb.explosionRadius + 0.001) {
            pb.phase = 'explode';
          }
        } else if (pb.phase === 'explode') {
          if (!pb.exploded) {
            pb.exploded = true;
            for (const enemy of [...s.enemies]) {
              if (distance(enemy, pb) <= pb.explosionRadius + enemy.r) {
                damageEnemyFromPlayer(enemy, pb.explosionDamage);
              }
            }
            triggerShake(16, 10);
          }
          pb.life -= dt;
          if (pb.life <= 0) {
            s.purpleBursts.splice(pi, 1);
          }
        }
      }

      if (s.shakeTime > 0) {
        s.shakeTime = Math.max(0, s.shakeTime - dt);
        if (s.shakeTime === 0) s.shakePower = 0;
      }

      const playerImmuneInDomain = s.special.domainPhase !== 'idle' || infHealth;

      for (let hi = s.enemyHitboxes.length - 1; hi >= 0; hi--) {
        const hb = s.enemyHitboxes[hi];
        hb.life -= dt;
        if (!hb.hit) {
          let playerHit = false;
          if (hb.kind === HITBOX_KIND.LINE) {
            const d = pointLineDistance(p.x, p.y, hb.x1, hb.y1, hb.x2, hb.y2);
            playerHit = d <= hb.width + PLAYER_RADIUS;
          } else if (hb.kind === HITBOX_KIND.ARC) {
            const dx = p.x - hb.cx;
            const dy = p.y - hb.cy;
            const pr = Math.hypot(dx, dy);
            const pa = Math.atan2(dy, dx);
            const mid = (hb.startAngle + hb.endAngle) * 0.5;
            const half = Math.abs(normalizeAngle(hb.endAngle - hb.startAngle)) * 0.5;
            const ad = Math.abs(normalizeAngle(pa - mid));
            playerHit = Math.abs(pr - hb.radius) <= hb.thickness + PLAYER_RADIUS && ad <= half;
          } else if (hb.kind === HITBOX_KIND.CIRCLE) {
            if (hb.life <= hb.prime) {
              playerHit = distance({ x: hb.cx, y: hb.cy }, p) <= hb.radius + PLAYER_RADIUS;
            }
          }

          if (playerHit) {
            hb.hit = true;
            if (hb.kind === HITBOX_KIND.CIRCLE && hb.fromSukunaDomain) {
              applySukunaDomainToPlayer();
            }
            if (!playerImmuneInDomain) {
              const reduction = 1 - s.stats.contactReduction;
              s.stats.hp -= hb.damage * reduction;
              triggerShake(7, 4);
              if (s.stats.hp <= 0) {
                s.stats.hp = 0;
                setGameState('dead');
              }
            }
          }
        }

        if (hb.life <= 0) {
          s.enemyHitboxes.splice(hi, 1);
        }
      }

      for (const e of s.enemies) {
        const ex = p.x - e.x;
        const ey = p.y - e.y;
        const em = Math.hypot(ex, ey) || 1;
        const dirX = ex / em;
        const dirY = ey / em;
        const playerInMeleeCone = isInsideCone(e, p, dirX, dirY, e.r + ENEMY_MELEE_RADIUS, MELEE_CONE_COS);
        if (playerInMeleeCone) {
          if (e.meleeRangeSince === 0) e.meleeRangeSince = now;
          e.lastAttackDirX = dirX;
          e.lastAttackDirY = dirY;
        } else {
          e.meleeRangeSince = 0;
        }

        if (
          now - e.lastAttackAt >= ENEMY_MELEE_COOLDOWN_MS &&
          e.meleeRangeSince > 0 &&
          now - e.meleeRangeSince >= ENEMY_MELEE_WINDUP_MS
        ) {
          e.lastAttackAt = now;
          e.lastAttackUntil = now + ENEMY_MELEE_SWING_MS;
          e.lastAttackDirX = dirX;
          e.lastAttackDirY = dirY;
          e.meleeRangeSince = 0;
          if (!playerImmuneInDomain) {
            const reduction = 1 - s.stats.contactReduction;
            s.stats.hp -= e.damage * reduction;
            if (s.stats.hp <= 0) {
              s.stats.hp = 0;
              setGameState('dead');
            }
          }
        }
      }

      if (
        !isBossLevel(s.level) &&
        s.special.domainPhase === 'idle' &&
        s.special.enemyDomainPhase === 'idle' &&
        s.kills + s.enemies.length < s.killsNeeded
      ) {
        const spawnIntervalMs = Math.max(
          MIN_ENEMY_SPAWN_INTERVAL_MS,
          LEVEL_ENEMY_SPAWN_WINDOW_MS / Math.max(1, s.killsNeeded)
        );
        if (s.lastEnemySpawnAt === 0) {
          s.lastEnemySpawnAt = now;
        } else if (now - s.lastEnemySpawnAt >= spawnIntervalMs) {
          s.enemies.push(createEnemy(s.level));
          s.lastEnemySpawnAt = now;
        }
      }

      if (isBossLevel(s.level) && s.bossLevelSpawnedFor !== s.level) {
        s.enemies = s.enemies.filter((enemy) => enemy.isBoss);
        const boss = createSukunaBoss(s.level);
        boss.nextDismantleAt = now + 700;
        boss.nextCleaveAt = now + 2200;
        boss.nextDomainAt = now + 5200;
        s.enemies.push(boss);
        s.bossSpawned = true;
        s.bossLevelSpawnedFor = s.level;
      }

      const levelCleared = isBossLevel(s.level)
        ? s.enemies.every((enemy) => !enemy.isBoss)
        : s.kills >= s.killsNeeded && s.enemies.length === 0;

      if (levelCleared) {
        s.level += 1;
        s.kills = 0;
        s.killsNeeded = Math.floor(14 + s.level * 6.5);
        s.enemies = [];
        s.lastEnemySpawnAt = 0;
        s.stats.hp = s.stats.maxHp;
        s.special.redAmmo = getLevelAbilityAmmo(s.level);
        s.special.blueAmmo = getLevelAbilityAmmo(s.level);
        s.special.domainAmmo = GAME_CONFIG.ammo.domainExpansions;
        s.bossSpawned = false;
        s.bossLevelSpawnedFor = 0;
        setLevel(s.level);
        setGameState('upgrading');
      }

      const activeBoss = s.enemies.find((enemy) => enemy.isBoss);

      setHud({
        hp: Math.round(s.stats.hp),
        maxHp: Math.round(s.stats.maxHp),
        enemies: s.enemies.length,
        levelTarget: s.killsNeeded,
        selected: [...s.selectedAbilities],
        attack: Number(s.stats.bulletDamage.toFixed(1)),
        speed: Number(s.stats.speed.toFixed(2)),
        bossActive: Boolean(activeBoss),
        bossName: activeBoss?.bossName ?? '',
        bossHp: Math.max(0, Math.round(activeBoss?.hp ?? 0)),
        bossMaxHp: Math.max(0, Math.round(activeBoss?.maxHp ?? 0)),
      });
    };

    const draw = () => {
      const c = canvasRef.current;
      const s = stateRef.current;
      if (!c || !s) return;
      const ctx = c.getContext('2d');
      if (!ctx) return;

      ctx.save();
      if (s.shakeTime > 0 && s.shakePower > 0) {
        const t = s.shakeTime / 20;
        const amp = s.shakePower * Math.max(0.2, t);
        const ox = (Math.random() * 2 - 1) * amp;
        const oy = (Math.random() * 2 - 1) * amp;
        ctx.translate(ox, oy);
      }

      ctx.fillStyle = '#0b1220';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      ctx.strokeStyle = 'rgba(122, 162, 247, 0.14)';
      for (let x = 0; x < WIDTH; x += 36) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, HEIGHT);
        ctx.stroke();
      }
      for (let y = 0; y < HEIGHT; y += 36) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(WIDTH, y);
        ctx.stroke();
      }

      for (const b of s.bullets) {
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      if (performance.now() < s.special.blueActiveUntil) {
        const pulse = 0.75 + Math.sin(performance.now() * 0.015) * 0.25;
        ctx.fillStyle = s.special.bluePrimed ? 'rgba(168, 85, 247, 0.24)' : 'rgba(56, 189, 248, 0.24)';
        ctx.beginPath();
        ctx.arc(s.special.blueX, s.special.blueY, s.special.blueRadius * (1.9 + pulse * 0.4), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = s.special.bluePrimed ? 'rgba(168, 85, 247, 0.95)' : 'rgba(96, 165, 250, 0.95)';
        ctx.beginPath();
        ctx.arc(s.special.blueX, s.special.blueY, s.special.blueRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const t of s.dashTrails) {
        const alpha = Math.max(0, t.life / t.maxLife);
        ctx.strokeStyle = `rgba(196, 181, 253, ${0.25 + alpha * 0.6})`;
        ctx.lineWidth = 2 + alpha * 4;
        ctx.beginPath();
        ctx.moveTo(t.x1, t.y1);
        ctx.lineTo(t.x2, t.y2);
        ctx.stroke();
      }
      ctx.lineWidth = 1;

      for (const r of s.redShots) {
        const alpha = Math.max(0, r.life / 110);
        const angle = Math.atan2(r.vy, r.vx);
        const tail = 24;
        const tx = r.x - Math.cos(angle) * tail;
        const ty = r.y - Math.sin(angle) * tail;
        ctx.strokeStyle = `rgba(248, 113, 113, ${0.35 + alpha * 0.45})`;
        ctx.lineWidth = 2 + alpha * 2;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(r.x, r.y);
        ctx.stroke();
        ctx.fillStyle = 'rgba(239, 68, 68, 0.95)';
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.lineWidth = 1;

      for (const pburst of s.purpleBursts) {
        if (pburst.phase === 'explode') {
          const alpha = Math.max(0, pburst.life / pburst.maxLife);
          const ringR = pburst.explosionRadius * (0.5 + (1 - alpha) * 0.7);
          ctx.fillStyle = `rgba(168, 85, 247, ${0.16 + alpha * 0.24})`;
          ctx.beginPath();
          ctx.arc(pburst.x, pburst.y, ringR, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = `rgba(216, 180, 254, ${0.4 + alpha * 0.5})`;
          ctx.lineWidth = 2 + alpha * 2;
          ctx.beginPath();
          ctx.arc(pburst.x, pburst.y, ringR, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          const progress = Math.max(0, Math.min(1, pburst.radius / pburst.maxRadius));
          const contractTint = pburst.phase === 'contract' ? 0.25 : 0.12;
          ctx.fillStyle = `rgba(168, 85, 247, ${contractTint + progress * 0.1})`;
          ctx.beginPath();
          ctx.arc(pburst.x, pburst.y, pburst.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = `rgba(216, 180, 254, ${0.35 + progress * 0.35})`;
          ctx.lineWidth = pburst.phase === 'contract' ? 3 : 2;
          ctx.beginPath();
          ctx.arc(pburst.x, pburst.y, pburst.radius, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.lineWidth = 1;

      for (const hb of s.enemyHitboxes) {
        const alpha = Math.max(0.08, hb.life / hb.maxLife);
        if (hb.kind === HITBOX_KIND.LINE) {
          ctx.strokeStyle = `rgba(248, 113, 113, ${0.25 + alpha * 0.55})`;
          ctx.lineWidth = hb.width * 2;
          ctx.beginPath();
          ctx.moveTo(hb.x1, hb.y1);
          ctx.lineTo(hb.x2, hb.y2);
          ctx.stroke();
          ctx.lineWidth = 1;
        } else if (hb.kind === HITBOX_KIND.ARC) {
          ctx.strokeStyle = `rgba(251, 146, 60, ${0.25 + alpha * 0.55})`;
          ctx.lineWidth = hb.thickness * 2;
          ctx.beginPath();
          ctx.arc(hb.cx, hb.cy, hb.radius, hb.startAngle, hb.endAngle);
          ctx.stroke();
          ctx.lineWidth = 1;
        } else if (hb.kind === HITBOX_KIND.CIRCLE) {
          const active = hb.life <= hb.prime;
          ctx.fillStyle = active
            ? `rgba(220, 38, 38, ${0.2 + alpha * 0.35})`
            : `rgba(251, 191, 36, ${0.08 + alpha * 0.2})`;
          ctx.beginPath();
          ctx.arc(hb.cx, hb.cy, hb.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = active
            ? `rgba(248, 113, 113, ${0.35 + alpha * 0.45})`
            : `rgba(250, 204, 21, ${0.25 + alpha * 0.35})`;
          ctx.beginPath();
          ctx.arc(hb.cx, hb.cy, hb.radius, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      for (const e of s.enemies) {
        ctx.fillStyle = e.isBoss ? '#7f1d1d' : '#ef4444';
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
        ctx.fill();

        const hpPct = Math.max(0, e.hp / e.maxHp);
        ctx.fillStyle = '#1f2937';
        ctx.fillRect(e.x - e.r, e.y - e.r - 10, e.r * 2, 4);
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(e.x - e.r, e.y - e.r - 10, e.r * 2 * hpPct, 4);

        const renderNow = performance.now();
        if (e.meleeRangeSince > 0) {
          const windupElapsed = renderNow - e.meleeRangeSince;
          if (windupElapsed < ENEMY_MELEE_WINDUP_MS) {
            const t = Math.max(0, Math.min(1, windupElapsed / ENEMY_MELEE_WINDUP_MS));
            const eased = t * t * (3 - 2 * t);
            const dirAngle = Math.atan2(e.lastAttackDirY, e.lastAttackDirX);
            const windupRadius = ENEMY_MELEE_RADIUS * (0.72 + 0.28 * eased);
            ctx.fillStyle = `rgba(252, 165, 165, ${0.06 + eased * 0.14})`;
            ctx.beginPath();
            ctx.moveTo(e.x, e.y);
            ctx.arc(
              e.x,
              e.y,
              windupRadius,
              dirAngle - MELEE_CONE_HALF_ANGLE,
              dirAngle + MELEE_CONE_HALF_ANGLE
            );
            ctx.closePath();
            ctx.fill();
          }
        }

        if (renderNow < e.lastAttackUntil) {
          const swingProgress = Math.max(
            0,
            Math.min(1, 1 - (e.lastAttackUntil - renderNow) / ENEMY_MELEE_SWING_MS)
          );
          const easedSwing = swingProgress * swingProgress * (3 - 2 * swingProgress);
          const dirAngle = Math.atan2(e.lastAttackDirY, e.lastAttackDirX);
          const sweepStartBase = dirAngle - MELEE_CONE_HALF_ANGLE;
          const sweepAngle = MELEE_CONE_HALF_ANGLE * 2;
          const sweepStart = sweepStartBase + sweepAngle * easedSwing;
          const trailHalfWidth = Math.max(0.18, MELEE_CONE_HALF_ANGLE * 0.55);
          ctx.fillStyle = 'rgba(239, 68, 68, 0.3)';
          ctx.beginPath();
          ctx.moveTo(e.x, e.y);
          ctx.arc(e.x, e.y, ENEMY_MELEE_RADIUS, sweepStart - trailHalfWidth, sweepStart + trailHalfWidth);
          ctx.closePath();
          ctx.fill();
        }
      }

      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(s.player.x, s.player.y, PLAYER_RADIUS, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.beginPath();
      ctx.moveTo(s.player.x, s.player.y);
      ctx.lineTo(mouseRef.current.x, mouseRef.current.y);
      ctx.stroke();

      if (s.special.domainPhase !== 'idle' && s.special.domainCurrentRadius > 0) {
        ctx.fillStyle = 'rgba(167, 139, 250, 0.18)';
        ctx.beginPath();
        ctx.arc(s.special.domainCenterX, s.special.domainCenterY, s.special.domainCurrentRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(196, 181, 253, 0.65)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(s.special.domainCenterX, s.special.domainCenterY, s.special.domainCurrentRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 1;
      }
      if (s.special.enemyDomainPhase !== 'idle' && s.special.enemyDomainCurrentRadius > 0) {
        ctx.fillStyle = 'rgba(185, 28, 28, 0.16)';
        ctx.beginPath();
        ctx.arc(s.special.enemyDomainCenterX, s.special.enemyDomainCenterY, s.special.enemyDomainCurrentRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.65)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(s.special.enemyDomainCenterX, s.special.enemyDomainCenterY, s.special.enemyDomainCurrentRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 1;
      }
      if (s.special.domainPhase === 'otherworld') {
        ctx.fillStyle = 'rgba(76, 29, 149, 0.28)';
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
      }
      if (s.special.enemyDomainPhase === 'otherworld') {
        ctx.fillStyle = 'rgba(127, 29, 29, 0.24)';
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
      }
      ctx.restore();
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [gameState, infHealth]);

  const restart = () => {
    const s = stateRef.current;
    if (!s) return;
    s.player = { x: WIDTH / 2, y: HEIGHT / 2 };
    s.stats = {
      hp: 100,
      maxHp: 100,
      speed: 3.7,
      bulletDamage: 18,
      fireCooldown: 260,
      bulletLife: 80,
      pierce: 0,
      contactReduction: 0,
      critChance: 0.08,
    };
    s.bullets = [];
    s.enemyHitboxes = [];
    s.dashTrails = [];
    s.redShots = [];
    s.purpleBursts = [];
    s.enemies = Array.from({ length: 2 }, () => createEnemy(1));
    s.domainHiddenEnemies = [];
    s.enemyDomainHiddenEnemies = [];
    s.killsNeeded = 14;
    s.kills = 0;
    s.level = 1;
    s.selectedAbilities = [];
    s.special = {
      chainLightning: false,
      frostRounds: false,
      novaStride: false,
      echoTrigger: false,
      lifeOnKill: 0,
      domainExpansionOwned: false,
      domainCooldownUntil: 0,
      domainPhase: 'idle',
      domainPhaseStartedAt: 0,
      domainOtherWorldUntil: 0,
      domainExpandMs: 700,
      domainContractMs: 700,
      domainCenterX: WIDTH / 2,
      domainCenterY: HEIGHT / 2,
      domainRadius: 185,
      domainCurrentRadius: 0,
      blueActiveUntil: 0,
      blueX: WIDTH / 2,
      blueY: HEIGHT / 2,
      blueVx: 0,
      blueVy: 0,
      blueRadius: 18,
      bluePrimed: false,
      redAmmo: getLevelAbilityAmmo(1),
      blueAmmo: getLevelAbilityAmmo(1),
      domainAmmo: GAME_CONFIG.ammo.domainExpansions,
      enemyDomainUntil: 0,
      enemyDomainPhase: 'idle',
      enemyDomainStartedAt: 0,
      enemyDomainCenterX: WIDTH / 2,
      enemyDomainCenterY: HEIGHT / 2,
      enemyDomainRadius: 210,
      enemyDomainCurrentRadius: 0,
      enemyDomainOtherWorldUntil: 0,
    };
    s.shotCount = 0;
    s.lastNovaAt = 0;
    s.prevZeroDown = false;
    s.prevOneDown = false;
    s.prevTwoDown = false;
    s.prevJDown = false;
    s.chainDashQueue = [];
    s.chainDashTarget = null;
    s.shakeTime = 0;
    s.shakePower = 0;
    s.lastEnemySpawnAt = 0;
    s.bossSpawned = false;
    s.bossLevelSpawnedFor = 0;
    setLevel(1);
    setGameState('playing');
  };

  const applyUpgrade = (upgradeType) => {
    const s = stateRef.current;
    if (!s || gameState !== 'upgrading') return;

    if (upgradeType === 'attack') {
      s.stats.bulletDamage *= GAME_CONFIG.upgrades.attackMultiplier;
    } else if (upgradeType === 'speed') {
      s.stats.speed += GAME_CONFIG.upgrades.speedBonus;
    } else if (upgradeType === 'health') {
      s.stats.maxHp += GAME_CONFIG.upgrades.healthBonus;
      s.stats.hp = Math.min(s.stats.maxHp, s.stats.hp + GAME_CONFIG.upgrades.healthHealOnUpgrade);
    }

    s.stats.hp = s.stats.maxHp;

    setHud({
      hp: Math.round(s.stats.hp),
      maxHp: Math.round(s.stats.maxHp),
      enemies: s.enemies.length,
      levelTarget: s.killsNeeded,
      selected: [...s.selectedAbilities],
      attack: Number(s.stats.bulletDamage.toFixed(1)),
      speed: Number(s.stats.speed.toFixed(2)),
      bossActive: false,
      bossName: '',
      bossHp: 0,
      bossMaxHp: 0,
    });
    setGameState('playing');
  };

  return (
    <main style={styles.page}>
      <h1 style={styles.title}>Roguelite Arena</h1>
      <p style={styles.subtitle}>WASD/Arrows to move, Mouse to aim, Hold click to shoot.</p>
      <p style={styles.subtitle}>Press 0: Domain expands, contracts, then drags everyone into another world ({stateRef.current?.special?.domainAmmo ?? GAME_CONFIG.ammo.domainExpansions} left)</p>
      <p style={styles.subtitle}>Press 1: Blue orb (10s roaming pull, {stateRef.current?.special?.blueAmmo ?? GAME_CONFIG.ammo.blueOrbs} left)</p>
      <p style={styles.subtitle}>Press 2: Red sniper shot ({stateRef.current?.special?.redAmmo ?? GAME_CONFIG.ammo.redShots} left)</p>
      <p style={styles.subtitle}>Press J: Chain dash execute all enemies inside the domain</p>

      <div style={styles.hud}>
        <span>Level: {level}</span>
        <span>HP: {hud.hp}/{hud.maxHp}</span>
        <span>ATK: {hud.attack}</span>
        <span>SPD: {hud.speed}</span>
        <span>Enemies: {hud.enemies}</span>
        <span>Target Kills: {hud.levelTarget}</span>
      </div>
      {hud.bossActive && (
        <div style={styles.bossBarWrap}>
          <div style={styles.bossBarHeader}>
            <span>{hud.bossName}</span>
            <span>{hud.bossHp}/{hud.bossMaxHp}</span>
          </div>
          <div style={styles.bossBarTrack}>
            <div
              style={{
                ...styles.bossBarFill,
                width: `${Math.max(0, Math.min(100, (hud.bossHp / Math.max(1, hud.bossMaxHp)) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} style={styles.canvas} />

      {gameState === 'dead' && (
        <div style={styles.overlay}>
          <h2 style={{ marginTop: 0 }}>You Were Defeated</h2>
          <p>Reached Level {level}</p>
          <button onClick={restart} style={styles.restart}>Restart Run</button>
        </div>
      )}

      {gameState === 'upgrading' && (
        <div style={styles.overlay}>
          <h2 style={{ marginTop: 0 }}>Level Up</h2>
          <p>Choose 1 upgrade before the next level.</p>
          <div style={styles.upgradeRow}>
            <button onClick={() => applyUpgrade('attack')} style={styles.restart}>Attack +20%</button>
            <button onClick={() => applyUpgrade('speed')} style={styles.restart}>Speed +0.5</button>
            <button onClick={() => applyUpgrade('health')} style={styles.restart}>Health +25</button>
          </div>
        </div>
      )}

      {hud.selected.length > 0 && (
        <div style={styles.abilities}>
          <strong>Build:</strong> {hud.selected.join(', ')}
        </div>
      )}
      {showLevelPad && (
        <aside style={styles.levelPad}>
          <div style={styles.levelPadHeader}>
            <strong>Level Jump</strong>
            <button onClick={() => setShowLevelPad(false)} style={styles.padBtn}>X</button>
          </div>
          <div style={styles.levelPadScreen}>{levelPadValue || '...'}</div>
          <div style={styles.levelPadGrid}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((digit) => (
              <button key={digit} style={styles.padBtn} onClick={() => setLevelPadValue((v) => (v + String(digit)).slice(0, 3))}>
                {digit}
              </button>
            ))}
            <button style={styles.padBtn} onClick={() => setLevelPadValue((v) => v.slice(0, -1))}>DEL</button>
            <button style={styles.padBtn} onClick={() => setLevelPadValue('')}>CLR</button>
          </div>
          <button
            style={styles.jumpBtn}
            onClick={() => {
              const target = Number(levelPadValue);
              if (!Number.isNaN(target) && target > 0) {
                const s = stateRef.current;
                if (!s) return;
                const nextLevel = Math.max(1, Math.floor(target));
                s.level = nextLevel;
                s.kills = 0;
                s.killsNeeded = Math.floor(14 + nextLevel * 6.5);
                s.enemies = [];
                s.domainHiddenEnemies = [];
                s.enemyDomainHiddenEnemies = [];
                s.lastEnemySpawnAt = 0;
                s.bossSpawned = false;
                s.bossLevelSpawnedFor = 0;
                s.chainDashQueue = [];
                s.chainDashTarget = null;
                s.enemyHitboxes = [];
                s.redShots = [];
                s.purpleBursts = [];
                s.bullets = [];
                s.special.domainPhase = 'idle';
                s.special.domainCurrentRadius = 0;
                s.special.enemyDomainPhase = 'idle';
                s.special.enemyDomainCurrentRadius = 0;
                s.special.enemyDomainUntil = 0;
                s.special.enemyDomainOtherWorldUntil = 0;
                s.stats.hp = s.stats.maxHp;
                s.special.redAmmo = getLevelAbilityAmmo(nextLevel);
                s.special.blueAmmo = getLevelAbilityAmmo(nextLevel);
                s.special.domainAmmo = GAME_CONFIG.ammo.domainExpansions;
                if (isBossLevel(nextLevel)) {
                  const boss = createSukunaBoss(nextLevel);
                  const now = performance.now();
                  boss.nextDismantleAt = now + 700;
                  boss.nextCleaveAt = now + 2200;
                  boss.nextDomainAt = now + 5200;
                  s.enemies.push(boss);
                  s.bossSpawned = true;
                  s.bossLevelSpawnedFor = nextLevel;
                } else {
                  const enemyCount = Math.max(2, Math.min(10, 2 + Math.floor(nextLevel * 0.7)));
                  for (let i = 0; i < enemyCount; i++) s.enemies.push(createEnemy(nextLevel));
                }
                setLevel(nextLevel);
                setGameState('playing');
                setLevelPadValue('');
                setShowLevelPad(false);
              }
            }}
          >
            Jump
          </button>
          <div style={styles.quickRow}>
            {[1, 5, 10, 15, 20].map((quick) => (
              <button key={quick} style={styles.padBtn} onClick={() => setLevelPadValue(String(quick))}>{quick}</button>
            ))}
          </div>
        </aside>
      )}
    </main>
  );
}

const styles = {
  page: {
    minHeight: '100vh',
    background:
      'radial-gradient(circle at 20% 0%, rgba(56, 189, 248, 0.16) 0, rgba(7, 12, 22, 0) 46%), radial-gradient(circle at 80% 0%, rgba(248, 113, 113, 0.16) 0, rgba(7, 12, 22, 0) 42%), #05080f',
    color: '#e2e8f0',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: '26px 16px 40px',
    fontFamily: 'Manrope, "Avenir Next", "Segoe UI", sans-serif',
  },
  title: {
    marginBottom: 8,
    fontSize: 'clamp(1.9rem, 2.8vw, 2.6rem)',
    letterSpacing: '0.01em',
    color: '#f8fafc',
    textShadow: '0 6px 24px rgba(56, 189, 248, 0.2)',
  },
  subtitle: {
    marginTop: 0,
    marginBottom: 8,
    color: '#94a3b8',
    maxWidth: 'min(960px, 95vw)',
    width: '100%',
    textAlign: 'center',
    lineHeight: 1.35,
    fontSize: '0.95rem',
  },
  hud: {
    width: 'min(960px, 95vw)',
    display: 'flex',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 10,
    flexWrap: 'wrap',
    padding: '10px 12px',
    border: '1px solid #1e293b',
    borderRadius: 12,
    background: 'linear-gradient(180deg, rgba(15, 23, 42, 0.92), rgba(10, 16, 30, 0.92))',
    boxShadow: '0 10px 30px rgba(2, 6, 23, 0.45)',
    color: '#cbd5e1',
    fontWeight: 700,
    fontSize: '0.95rem',
  },
  bossBarWrap: {
    width: 'min(960px, 95vw)',
    marginBottom: 12,
  },
  bossBarHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    marginBottom: 7,
    color: '#fecaca',
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    fontSize: '0.82rem',
  },
  bossBarTrack: {
    width: '100%',
    height: 16,
    borderRadius: 999,
    overflow: 'hidden',
    background: '#1f2937',
    border: '1px solid #334155',
  },
  bossBarFill: {
    height: '100%',
    background: 'linear-gradient(90deg, #fb7185, #dc2626 45%, #991b1b)',
    transition: 'width 80ms linear',
  },
  canvas: {
    width: 'min(960px, 95vw)',
    height: 'auto',
    border: '1px solid #334155',
    borderRadius: 12,
    boxShadow: '0 18px 42px rgba(0, 0, 0, 0.45)',
    background: '#05080f',
  },
  overlay: {
    marginTop: 16,
    width: 'min(960px, 95vw)',
    background: 'linear-gradient(180deg, rgba(15, 23, 42, 0.96), rgba(10, 16, 30, 0.96))',
    border: '1px solid #334155',
    borderRadius: 12,
    padding: 18,
    color: '#e2e8f0',
    boxShadow: '0 14px 36px rgba(0, 0, 0, 0.4)',
  },
  cardRow: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
    gap: 12,
  },
  card: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    padding: 14,
    borderRadius: 10,
    border: '1px solid #334155',
    background: 'rgba(15, 23, 42, 0.9)',
    color: '#e2e8f0',
    textAlign: 'left',
    cursor: 'pointer',
  },
  upgradeRow: {
    display: 'flex',
    gap: 10,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  abilities: {
    marginTop: 14,
    width: 'min(960px, 95vw)',
    color: '#cbd5e1',
    border: '1px solid #1e293b',
    borderRadius: 10,
    padding: '8px 12px',
    background: 'rgba(15, 23, 42, 0.84)',
  },
  levelPad: {
    position: 'fixed',
    right: 16,
    top: 90,
    width: 220,
    background: 'linear-gradient(180deg, rgba(15, 23, 42, 0.98), rgba(10, 16, 30, 0.98))',
    border: '1px solid #334155',
    borderRadius: 12,
    padding: 10,
    boxShadow: '0 12px 30px rgba(0, 0, 0, 0.48)',
    zIndex: 1000,
    color: '#e2e8f0',
  },
  levelPadHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  levelPadScreen: {
    border: '1px solid #334155',
    borderRadius: 8,
    minHeight: 34,
    padding: '6px 8px',
    marginBottom: 8,
    fontWeight: 700,
    letterSpacing: 1,
    background: '#020617',
    color: '#f8fafc',
  },
  levelPadGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: 6,
    marginBottom: 8,
  },
  padBtn: {
    border: '1px solid #334155',
    borderRadius: 8,
    background: 'linear-gradient(180deg, #1e293b, #0f172a)',
    color: '#e2e8f0',
    padding: '6px 8px',
    cursor: 'pointer',
    fontWeight: 700,
  },
  jumpBtn: {
    width: '100%',
    border: '1px solid #be123c',
    borderRadius: 8,
    background: 'linear-gradient(180deg, #fb7185, #e11d48)',
    color: '#fff1f2',
    fontWeight: 700,
    padding: '7px 10px',
    cursor: 'pointer',
    marginBottom: 8,
  },
  quickRow: {
    display: 'grid',
    gridTemplateColumns: 'repeat(5, 1fr)',
    gap: 5,
  },
  infBtn: {
    border: '1px solid #155e75',
    borderRadius: 8,
    background: 'linear-gradient(180deg, #164e63, #0e7490)',
    color: '#ecfeff',
    padding: '6px 10px',
    cursor: 'pointer',
    fontWeight: 700,
  },
  restart: {
    border: '1px solid #334155',
    borderRadius: 8,
    padding: '10px 14px',
    background: 'linear-gradient(180deg, #1e293b, #0f172a)',
    color: '#e2e8f0',
    cursor: 'pointer',
    fontWeight: 700,
  },
};
