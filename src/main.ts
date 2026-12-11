type Difficulty = 1 | 2 | 3 | 4;
type Phase = "idle" | "windup" | "strike" | "stagger";

interface Bolt {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  poiseDmg: number;
  color: string;
  reflected: boolean;
}

interface RingEffect {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
  color: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
}

interface FloatText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
}

const POOLS: Record<Difficulty, string> = {
  1: "abcdefghijklmnopqrstuvwxyz",
  2: "abcdefghijklmnopqrstuvwxyz0123456789",
  3: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
  4: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%&*+-=?:;_/",
};

class SoulTypeArena {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;

  private diff: Difficulty = 1;
  private bossNo = 1;
  private parries = 0;
  private souls = 0;

  private phase: Phase = "idle";
  private timer = 1.0;
  private windupTotal = 1.8;

  // ガード用キー入力列
  private keys: string[] = [];
  private keyPos = 0;
  private guarded = false;
  private parryReady = false;

  private player = {
    x: 0,
    y: 0,
    hp: 100,
    maxHp: 100,
    gauge: 0,
    hitFlash: 0,
  };

  private boss = {
    name: "灰燼の番人・ヴァルドレス",
    x: 0,
    y: 0,
    hp: 1500,
    maxHp: 1500,
    poise: 0,
    maxPoise: 100,
    hitFlash: 0,
    color: "#e11d48",
  };

  private bolts: Bolt[] = [];
  private rings: RingEffect[] = [];
  private particles: Particle[] = [];
  private floats: FloatText[] = [];

  private shake = 0;
  private hitstop = 0;
  private lastT = 0;
  private uiTimer = 0;

  constructor() {
    this.canvas = document.getElementById("battleCanvas") as HTMLCanvasElement;
    this.ctx = this.canvas.getContext("2d")!;

    this.resize();
    this.setupBoss(1);
    this.bindEvents();
    this.updateHud();

    requestAnimationFrame((t) => this.loop(t));
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.layoutActors();
  }

  private layoutActors(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;

    // 上部HUDと下部キーHUD・HPラベルが絶対に重ならない座標
    const topSafe = 86;
    const bottomSafe = Math.max(topSafe + 130, h - 165);

    this.boss.x = w * 0.5;
    this.boss.y = topSafe + Math.max(42, (bottomSafe - topSafe) * 0.24);

    this.player.x = w * 0.5;
    this.player.y = Math.max(this.boss.y + 92, bottomSafe - 24);
  }

  private setupBoss(no: number): void {
    const names = [
      { name: "灰燼の番人・ヴァルドレス", color: "#e11d48" },
      { name: "深淵の聖職者・アルマ", color: "#a78bfa" },
      { name: "月光の剣鬼・カゲロウ", color: "#38bdf8" },
      { name: "古竜の残滓・イグニス", color: "#f59e0b" },
    ];
    const item = names[(no - 1) % names.length];
    this.boss.name = no > 4 ? `${item.name} +${no - 4}` : item.name;
    this.boss.color = item.color;
    this.boss.maxHp = Math.round(1500 * Math.pow(1.55, no - 1));
    this.boss.hp = this.boss.maxHp;
    this.boss.poise = 0;
    this.bolts = [];
    this.setPhaseIdle(1.0);
  }

  private pickRandomKey(): string {
    const pool = POOLS[this.diff];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  private setPhaseIdle(sec: number): void {
    this.phase = "idle";
    this.timer = sec;
    this.keys = [];
    this.keyPos = 0;
    this.guarded = false;
    this.parryReady = false;
  }

  private startWindup(): void {
    this.windupTotal = Math.max(1.5, 2.1 - (this.diff - 1) * 0.12);
    this.phase = "windup";
    this.timer = this.windupTotal;

    const count = this.diff >= 3 ? 2 : 1;
    this.keys = Array.from({ length: count }, () => this.pickRandomKey());
    this.keyPos = 0;
    this.guarded = false;
    this.parryReady = false;
    this.setStatus(`【予兆】表示キー「${this.keys.join(" → ")}」を打ち切って構えろ！`);
    this.updateHud();
  }

  private fireBolt(): void {
    this.phase = "strike";
    this.timer = 0.45;

    const flightSec = 1.05;
    const startX = this.boss.x;
    const startY = this.boss.y + 34;
    const vx = (this.player.x - startX) / flightSec;
    const vy = (this.player.y - startY) / flightSec;

    this.bolts.push({
      x: startX,
      y: startY,
      vx,
      vy,
      radius: 14,
      damage: 24 + this.bossNo * 6,
      poiseDmg: 30,
      color: this.boss.color,
      reflected: false,
    });
  }

  private onTypeKey(key: string): void {
    if (key.length !== 1) return;
    if (this.phase === "stagger") return;
    if (this.keys.length === 0 || this.guarded) return;

    const target = this.keys[this.keyPos];
    if (key === target) {
      this.keyPos++;
      this.addFloat(this.player.x, this.player.y - 26, `OK: ${key}`, "#34d399");

      if (this.keyPos >= this.keys.length) {
        this.guarded = true;
        this.parryReady = this.phase === "strike" || this.timer <= this.windupTotal * 0.55;
        this.addFloat(
          this.player.x,
          this.player.y - 44,
          this.parryReady ? "PARRY READY!" : "GUARD READY",
          this.parryReady ? "#fde047" : "#38bdf8"
        );
        this.setStatus(
          this.parryReady
            ? "【パリィ構え完了】着弾を弾き返せ！"
            : "【ガード構え完了】このまま着弾を受け止めろ！"
        );
      }
      this.updateHud();
    } else {
      this.shake = Math.max(this.shake, 5);
      this.addFloat(this.player.x, this.player.y - 30, `NG (要: ${target})`, "#fb7185");
      this.setStatus(`キー違い「${key}」→ 押すキーは「${target}」`);
    }
  }

  private onEnter(): void {
    const isStagger = this.phase === "stagger";
    if (!isStagger && this.player.gauge < 35) {
      this.addFloat(this.player.x, this.player.y - 32, "ENTERゲージ 35%以上必要", "#9e9689");
      return;
    }

    const mult = (isStagger ? 2.5 : 1.0) * Math.max(0.5, this.player.gauge / 100);
    const dmg = Math.round(500 * Math.pow(1.4, this.bossNo - 1) * mult);

    this.player.gauge = 0;
    this.boss.hp = Math.max(0, this.boss.hp - dmg);
    this.boss.hitFlash = 0.22;
    this.souls += dmg * 2;
    this.hitstop = 0.08;
    this.shake = 18;

    if (isStagger) {
      this.setPhaseIdle(1.1);
    }

    this.rings.push({
      x: this.boss.x,
      y: this.boss.y,
      r: 18,
      maxR: 180,
      alpha: 1,
      color: "#fde047",
    });
    this.spawnParticles(this.boss.x, this.boss.y, "#fde047", 28);
    this.addFloat(this.boss.x, this.boss.y - 40, `ENTER大技 -${dmg.toLocaleString()}`, "#fde047");
    this.setStatus(`【ENTER大技】${dmg.toLocaleString()} ダメージ！`);

    if (this.boss.hp <= 0) {
      this.bossNo++;
      this.souls += 1500 * this.bossNo;
      this.player.hp = this.player.maxHp;
      this.setupBoss(this.bossNo);
    }
    this.updateHud();
  }

  private loop(now: number): void {
    if (!this.lastT) this.lastT = now;
    const dt = Math.min(0.05, (now - this.lastT) / 1000);
    this.lastT = now;

    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - dt);
    } else {
      this.step(dt);
    }

    this.draw();

    this.uiTimer += dt;
    if (this.uiTimer >= 0.08) {
      this.uiTimer = 0;
      this.updateHud();
    }

    requestAnimationFrame((t) => this.loop(t));
  }

  private step(dt: number): void {
    this.layoutActors();
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 32);
    if (this.player.hitFlash > 0) this.player.hitFlash = Math.max(0, this.player.hitFlash - dt);
    if (this.boss.hitFlash > 0) this.boss.hitFlash = Math.max(0, this.boss.hitFlash - dt);

    this.timer -= dt;
    if (this.phase === "idle" && this.timer <= 0) {
      this.startWindup();
    } else if (this.phase === "windup" && this.timer <= 0) {
      this.fireBolt();
    } else if (this.phase === "strike" && this.timer <= 0) {
      this.setPhaseIdle(0.95);
    } else if (this.phase === "stagger" && this.timer <= 0) {
      this.setPhaseIdle(1.0);
    }

    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      if (b.reflected) {
        if (Math.hypot(this.boss.x - b.x, this.boss.y - b.y) <= 44) {
          const cDmg = 150 * this.bossNo;
          this.boss.hp = Math.max(0, this.boss.hp - cDmg);
          this.boss.hitFlash = 0.15;
          this.spawnParticles(b.x, b.y, "#fde047", 16);
          this.addFloat(this.boss.x, this.boss.y - 28, `弾き返し -${cDmg}`, "#fde047");
          this.bolts.splice(i, 1);
          if (this.boss.hp <= 0) {
            this.bossNo++;
            this.setupBoss(this.bossNo);
          }
        }
        continue;
      }

      if (Math.hypot(this.player.x - b.x, this.player.y - b.y) <= b.radius + 20) {
        if (this.guarded && this.parryReady) {
          b.reflected = true;
          const dx = this.boss.x - b.x;
          const dy = this.boss.y - b.y;
          const len = Math.max(1, Math.hypot(dx, dy));
          b.vx = (dx / len) * 650;
          b.vy = (dy / len) * 650;
          b.color = "#fde047";

          this.parries++;
          this.souls += 250 * this.bossNo;
          this.player.gauge = Math.min(100, this.player.gauge + 30);
          this.boss.poise = Math.min(this.boss.maxPoise, this.boss.poise + 40);
          this.hitstop = 0.05;
          this.shake = Math.max(this.shake, 11);
          this.spawnParticles(this.player.x, this.player.y, "#fde047", 18);
          this.addFloat(this.player.x, this.player.y - 38, "JUST PARRY!", "#fde047");
        } else if (this.guarded) {
          this.bolts.splice(i, 1);
          const red = Math.max(2, Math.round(b.damage * 0.2));
          this.player.hp = Math.max(10, this.player.hp - red);
          this.player.gauge = Math.min(100, this.player.gauge + 15);
          this.boss.poise = Math.min(this.boss.maxPoise, this.boss.poise + 20);
          this.shake = Math.max(this.shake, 6);
          this.spawnParticles(this.player.x, this.player.y, "#38bdf8", 10);
          this.addFloat(this.player.x, this.player.y - 32, `GUARD -${red}`, "#38bdf8");
        } else {
          this.bolts.splice(i, 1);
          this.player.hp = Math.max(10, this.player.hp - b.damage);
          this.player.hitFlash = 0.25;
          this.shake = Math.max(this.shake, 12);
          this.spawnParticles(this.player.x, this.player.y, "#e11d48", 16);
          this.addFloat(this.player.x, this.player.y - 32, `HIT -${b.damage}`, "#e11d48");
        }

        if (this.boss.poise >= this.boss.maxPoise && this.phase !== "stagger") {
          this.phase = "stagger";
          this.timer = 4.2;
          this.boss.poise = 0;
          this.addFloat(this.boss.x, this.boss.y - 54, "体勢崩し！[ENTER]を押せ！", "#fde047");
        }

        this.guarded = false;
        this.parryReady = false;
        this.keys = [];
        this.keyPos = 0;
      }
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.r += (r.maxR - r.r) * Math.min(1, dt * 12);
      r.alpha -= dt * 2.2;
      if (r.alpha <= 0) this.rings.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.y += f.vy * dt;
      f.life -= dt;
      if (f.life <= 0) this.floats.splice(i, 1);
    }
  }

  private draw(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    const ctx = this.ctx;

    ctx.fillStyle = "#060609";
    ctx.fillRect(0, 0, w, h);

    const sx = (Math.random() - 0.5) * this.shake * 2;
    const sy = (Math.random() - 0.5) * this.shake * 2;

    ctx.save();
    ctx.translate(sx, sy);

    // ボスHPバー
    const bw = Math.min(w - 32, 340);
    const bx = (w - bw) * 0.5;
    const by = Math.max(46, this.boss.y - 68);

    ctx.fillStyle = "#f5f2eb";
    ctx.font = '700 13px "Noto Sans JP", sans-serif';
    ctx.textAlign = "center";
    ctx.fillText(this.boss.name, w * 0.5, by - 6);

    ctx.fillStyle = "rgba(255,255,255,0.1)";
    ctx.fillRect(bx, by, bw, 8);
    ctx.fillStyle = this.phase === "stagger" ? "#fde047" : this.boss.color;
    ctx.fillRect(bx, by, bw * Math.max(0, this.boss.hp / this.boss.maxHp), 8);

    // 体幹バー
    ctx.fillStyle = "rgba(255,255,255,0.07)";
    ctx.fillRect(bx, by + 10, bw, 4);
    ctx.fillStyle = "#dfb263";
    ctx.fillRect(
      bx,
      by + 10,
      bw * (this.phase === "stagger" ? this.timer / 4.2 : Math.max(0, this.boss.poise / this.boss.maxPoise)),
      4
    );

    // ボス本体
    ctx.save();
    ctx.translate(this.boss.x, this.boss.y);
    if (this.phase === "windup") {
      const p = 1 - Math.max(0, this.timer / this.windupTotal);
      ctx.strokeStyle = "#e11d48";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 36 + (1 - p) * 20, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = this.boss.hitFlash > 0 ? "#ffffff" : this.phase === "stagger" ? "#6b7280" : this.boss.color;
    ctx.beginPath();
    ctx.arc(0, 0, 32, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = this.phase === "stagger" ? "#fde047" : "#09090d";
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 飛翔弾
    for (const b of this.bolts) {
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 波紋
    for (const r of this.rings) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, r.alpha);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // プレイヤー本体（横移動なし・定位置）
    ctx.save();
    ctx.translate(this.player.x, this.player.y);
    if (this.guarded) {
      ctx.strokeStyle = this.parryReady ? "#fde047" : "#38bdf8";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 26, -Math.PI * 0.85, -Math.PI * 0.15);
      ctx.stroke();
    }
    ctx.fillStyle = this.player.hitFlash > 0 ? "#e11d48" : "#f5f2eb";
    ctx.strokeStyle = "#dfb263";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#dfb263";
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.textAlign = "center";
    ctx.fillText(`HP ${this.player.hp}/${this.player.maxHp}`, 0, 31);
    ctx.restore();

    // 粒子＆テキスト
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const f of this.floats) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, f.life * 1.4);
      ctx.fillStyle = f.color;
      ctx.font = '800 13px "JetBrains Mono", monospace';
      ctx.textAlign = "center";
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }

    ctx.restore();
  }

  private spawnParticles(x: number, y: number, color: string, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 50 + Math.random() * 220;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.35,
        maxLife: 0.35,
        color,
      });
    }
  }

  private addFloat(x: number, y: number, text: string, color: string): void {
    this.floats.push({
      x: x + (Math.random() - 0.5) * 24,
      y,
      vy: -38,
      text,
      color,
      life: 0.85,
    });
  }

  private updateHud(): void {
    document.getElementById("bossNum")!.textContent = String(this.bossNo);
    document.getElementById("parryNum")!.textContent = String(this.parries);
    document.getElementById("soulNum")!.textContent = this.souls.toLocaleString();

    const badge = document.getElementById("stateBadge")!;
    const row = document.getElementById("keyRow")!;
    const cap = document.getElementById("keyCaption")!;

    badge.classList.remove("windup", "stagger");
    row.innerHTML = "";

    const canEnter = this.phase === "stagger" || this.player.gauge >= 35;

    if (this.phase === "stagger") {
      badge.textContent = "体勢崩し！今すぐ [ENTER] で致命の一撃！";
      badge.classList.add("stagger");
      const enterBox = document.createElement("div");
      enterBox.className = "enter-pill";
      enterBox.textContent = "ENTER";
      row.appendChild(enterBox);
      cap.textContent = "ボスの体幹を崩した！ [ENTER] キーで超特大ダメージを与えろ！";
    } else if (this.keys.length > 0 && !this.guarded) {
      badge.textContent = `ガード入力 (${Math.max(0, this.timer).toFixed(1)}s)`;
      badge.classList.add("windup");
      this.keys.forEach((ch, idx) => {
        const el = document.createElement("div");
        el.className = "key-cap";
        if (idx < this.keyPos) el.classList.add("done");
        else if (idx === this.keyPos) el.classList.add("active-key");
        el.textContent = ch;
        row.appendChild(el);
      });
      cap.textContent = `光っているキー「${this.keys[this.keyPos]}」を押してガード/パリィを構えよう`;
    } else if (this.guarded) {
      badge.textContent = this.parryReady ? "PARRY構え完了 — 着弾を待て" : "GUARD構え完了 — 着弾を待て";
      const span = document.createElement("span");
      span.className = "key-placeholder";
      span.textContent = this.parryReady ? "弾き返し待機中..." : "ガード待機中...";
      row.appendChild(span);
      cap.textContent = "キー入力完了！攻撃が当たるのを待て";
    } else {
      badge.textContent = "予兆待機中";
      const span = document.createElement("span");
      span.className = "key-placeholder";
      span.textContent = canEnter ? "ENTER 発動可能" : "次の予兆待ち...";
      row.appendChild(span);
      cap.textContent = canEnter
        ? "[ENTER] で大技を発動できる！"
        : "赤い予兆が出たら、表示されるキーを打ってガードしよう";
    }

    if (canEnter && this.phase !== "stagger") {
      const enterChip = document.createElement("div");
      enterChip.className = "enter-pill";
      enterChip.textContent = "ENTER 可";
      row.appendChild(enterChip);
    }

    const g = Math.min(100, Math.round(this.player.gauge));
    document.getElementById("gaugeLabel")!.textContent = `${g}%`;
    (document.getElementById("gaugeFill") as HTMLElement).style.width = `${g}%`;
  }

  private setStatus(msg: string): void {
    document.getElementById("statusMsg")!.textContent = msg;
  }

  private bindEvents(): void {
    window.addEventListener("resize", () => this.resize());

    document.querySelectorAll<HTMLButtonElement>(".diff-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.diff = Number(btn.dataset.diff) as Difficulty;
        document.querySelectorAll(".diff-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        this.setStatus(`難易度を LV.${this.diff} に変更しました。`);
        this.updateHud();
      });
    });

    window.addEventListener("keydown", (e) => {
      if (e.repeat) return;
      if (e.key === "Enter") {
        e.preventDefault();
        this.onEnter();
        return;
      }
      if (["Shift", "Control", "Alt", "Meta", "Tab", "Escape", "CapsLock"].includes(e.key)) {
        return;
      }
      if (e.key.length === 1) {
        this.onTypeKey(e.key);
      }
    });
  }
}

window.addEventListener("DOMContentLoaded", () => {
  new SoulTypeArena();
});