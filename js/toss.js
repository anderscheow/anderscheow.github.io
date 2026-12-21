// The app icons from the Apps list, dropped on a floor you can pick them up from.
// The icons and names are read from the page, so the list stays the one source.
// Colours, outline width and the floor band come from the page's own CSS variables.

const SIZE_RANGE = [52, 76];
const DRAG_LIMIT = 8;   // pointer travel, in CSS px, below which a release counts as a click
const CLICK_MS = 350;
const LIFT = { rest: 5, hover: 8, drag: 13 };   // sticker shadow offset, CSS px

const CONFETTI = [
  { shape: "triangle", color: "--mint" },
  { shape: "circle", color: "--pink" },
  { shape: "square", color: "--accent" },
  { shape: "circle", color: "--yellow" },
  { shape: "triangle", color: "--tangerine" },
  { shape: "diamond", color: "--mint" },
];

export async function startToss(root) {
  const stage = root.querySelector(".toss-stage");
  const shake = root.querySelector(".toss-shake");
  const apps = [...document.querySelectorAll(".apps .app")].map((app) => ({
    id: app.querySelector("h3").id,
    name: app.querySelector("h3").textContent.trim(),
    icon: app.querySelector("img.icon").getAttribute("src"),
  }));

  if (!apps.length || typeof CanvasRenderingContext2D.prototype.roundRect !== "function") {
    root.remove();
    return;
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const size = Math.round(Phaser.Math.Clamp(stage.clientWidth / 9, ...SIZE_RANGE) * dpr);
  const css = (name, el = document.documentElement) => getComputedStyle(el).getPropertyValue(name).trim();

  let images;
  try {
    [images] = await Promise.all([loadIcons(apps), document.fonts.load('700 16px "Figtree"')]);
  } catch {
    root.remove();
    return;
  }

  new Phaser.Game({
    type: Phaser.AUTO,
    parent: stage,
    transparent: true,
    banner: false,
    autoFocus: false,
    disableContextMenu: true,
    audio: { noAudio: true },
    input: { touch: { capture: false } },
    scale: {
      mode: Phaser.Scale.NONE,
      width: Math.round(stage.clientWidth * dpr),
      height: Math.round(stage.clientHeight * dpr),
      zoom: 1 / dpr,
    },
    physics: { default: "matter", matter: { gravity: { y: dpr } } },
    scene: new TossScene({ apps, images, size, dpr, stage, root, shake, css }),
  });
}

async function loadIcons(apps) {
  return Promise.all(
    apps.map(async (app) => {
      const img = new Image();
      img.src = app.icon;
      await img.decode();
      return img;
    }),
  );
}

function canvasOf(w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

// ---- artwork, drawn with the page's colours --------------------------------

// A die-cut sticker: white body, ink outline, the app icon inset in it.
function paintSticker(g, size, img, pal, u) {
  const lw = pal.bw * u;
  g.clearRect(0, 0, size, size);
  g.beginPath();
  g.roundRect(lw / 2, lw / 2, size - lw, size - lw, size * 0.26);
  g.fillStyle = pal.sticker;
  g.fill();
  g.lineWidth = lw;
  g.strokeStyle = pal.stickerLine;
  g.stroke();

  const pad = lw + 3 * u;
  const inner = size - pad * 2;
  g.save();
  g.beginPath();
  g.roundRect(pad, pad, inner, inner, inner * 0.225);
  g.clip();
  g.drawImage(img, pad, pad, inner, inner);
  g.restore();
  g.beginPath();
  g.roundRect(pad, pad, inner, inner, inner * 0.225);
  g.lineWidth = u;
  g.strokeStyle = "rgba(20, 20, 31, 0.2)";
  g.stroke();
}

function paintShadow(g, size, pal) {
  g.clearRect(0, 0, size, size);
  g.beginPath();
  g.roundRect(0, 0, size, size, size * 0.26);
  g.fillStyle = pal.shadow;
  g.fill();
}

function paintConfetti(g, size, shape, fill, pal, u) {
  const lw = 1.5 * u;
  const inset = lw;
  const mid = size / 2;
  g.clearRect(0, 0, size, size);
  g.beginPath();
  if (shape === "circle") g.arc(mid, mid, mid - inset, 0, Math.PI * 2);
  else if (shape === "square") g.roundRect(inset, inset, size - inset * 2, size - inset * 2, 2 * u);
  else if (shape === "triangle") {
    g.moveTo(mid, inset);
    g.lineTo(size - inset, size - inset);
    g.lineTo(inset, size - inset);
    g.closePath();
  } else {
    g.moveTo(mid, inset);
    g.lineTo(size - inset, mid);
    g.lineTo(mid, size - inset);
    g.lineTo(inset, mid);
    g.closePath();
  }
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = lw;
  g.lineJoin = "round";
  g.strokeStyle = pal.line;
  g.stroke();
}

class TossScene extends Phaser.Scene {
  constructor(ctx) {
    super("toss");
    this.apps = ctx.apps;
    this.ctx = ctx;
    this.u = ctx.dpr;
    this.size = ctx.size;
    this.band = (parseFloat(ctx.css("--band", ctx.root)) || 10) * ctx.dpr;
    this.stickers = [];
    this.walls = [];
    this.lastTouched = 0;
    this.awake = true;
  }

  create() {
    const { stage } = this.ctx;
    this.readPalette();
    this.apps.forEach((app, i) => {
      const canvas = canvasOf(this.size, this.size);
      paintSticker(canvas.getContext("2d"), this.size, this.ctx.images[i], this.pal, this.u);
      this.textures.addCanvas(`sticker-${app.id}`, canvas);
    });
    this.paintShared();

    this.makeLabel();
    this.makeConfetti();
    this.buildWalls();
    this.matter.add.mouseSpring({ stiffness: 0.12, damping: 0.1 });
    this.watchCollisions();
    this.watchDrag();
    this.spawn();
    this.watchPage();
    this.time.delayedCall(2200, () => this.sealCeiling());

    this.ctx.root.classList.add("toss--ready");
    this.ctx.root.dataset.state = "running";
    this.time.addEvent({ delay: 500, loop: true, callback: () => this.checkIdle() });
    stage.addEventListener("pointerenter", () => this.wake());
    stage.addEventListener("pointerdown", () => this.wake());
  }

  // ---- sizes and colours -------------------------------------------------

  get w() { return this.scale.width; }
  get h() { return this.scale.height; }
  get floorTop() { return this.h - this.band; }

  readPalette() {
    const css = this.ctx.css;
    const int = (name) => Phaser.Display.Color.HexStringToColor(css(name)).color;
    this.pal = {
      bw: parseFloat(css("--bw")) || 2.5,
      line: css("--line"),
      shadow: css("--shadow"),
      sticker: css("--sticker"),
      stickerLine: css("--sticker-line"),
      confetti: CONFETTI.map((c) => css(c.color)),
      lineInt: int("--line"),
      shadowInt: int("--shadow"),
      accentInt: int("--accent"),
    };
  }

  // The shadow and the confetti change with the colour scheme; the stickers do not.
  paintShared() {
    const { size, u, pal } = this;
    const c = Math.round(16 * u);
    this.paintTexture("shadow", size, (g) => paintShadow(g, size, pal));
    CONFETTI.forEach((piece, i) =>
      this.paintTexture(`confetti-${i}`, c, (g) => paintConfetti(g, c, piece.shape, pal.confetti[i], pal, u)),
    );
  }

  paintTexture(key, size, paint) {
    const existing = this.textures.exists(key) ? this.textures.get(key) : null;
    if (!existing) {
      const canvas = canvasOf(size, size);
      paint(canvas.getContext("2d"));
      this.textures.addCanvas(key, canvas);
      return;
    }
    paint(existing.getSourceImage().getContext("2d"));
    existing.refresh();
  }

  onSchemeChange() {
    this.readPalette();
    this.paintShared();
  }

  // ---- effects -----------------------------------------------------------

  makeConfetti() {
    const { u } = this;
    this.confetti = CONFETTI.map((_, i) =>
      this.add
        .particles(0, 0, `confetti-${i}`, {
          emitting: false,
          lifespan: { min: 650, max: 1050 },
          speed: { min: 130 * u, max: 360 * u },
          angle: { min: -155, max: -25 },
          gravityY: 900 * u,
          rotate: { start: Phaser.Math.Between(0, 90), end: (i % 2 ? 1 : -1) * 540 },
          scale: { start: 1, end: 0.55 },
          alpha: { start: 1, end: 0, ease: "Cubic.easeIn" },
        })
        .setDepth(60),
    );
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => this.onSchemeChange());
  }

  burst(x, y, count) {
    for (let n = 0; n < count; n++) Phaser.Utils.Array.GetRandom(this.confetti).explode(1, x, y);
  }

  makeLabel() {
    const { u } = this;
    this.bubble = this.add.graphics();
    this.labelText = this.add
      .text(0, 0, "", {
        fontFamily: "Figtree, system-ui, sans-serif",
        fontStyle: "700",
        fontSize: `${Math.round(16 * u)}px`,
        color: "#ffffff",
      })
      .setOrigin(0.5);
    // Everything is drawn relative to the bubble's tip, so a pop-in scales from the sticker it points at.
    this.label = this.add.container(0, 0, [this.bubble, this.labelText]).setDepth(200).setVisible(false);
    this.pop = 1;
  }

  // ---- world -------------------------------------------------------------

  buildWalls() {
    this.walls.forEach((wall) => this.matter.world.remove(wall));
    const thick = 400 * this.u;
    const { w, h, floorTop } = this;
    const make = (x, y, bw, bh, label, options = {}) =>
      this.matter.add.rectangle(x, y, bw, bh, { isStatic: true, label, friction: 0.6, ...options });
    // The ceiling lets the stickers fall in from above, then closes so none can be thrown out of sight.
    const ceiling = make(w / 2, -thick / 2, w + thick * 2, thick, "ceiling", {
      collisionFilter: { mask: this.sealed ? 0xffffffff : 0 },
    });
    this.walls = [
      make(w / 2, floorTop + thick / 2, w + thick * 2, thick, "floor"),
      make(-thick / 2, h / 2 - h, thick, h * 3, "wall"),
      make(w + thick / 2, h / 2 - h, thick, h * 3, "wall"),
      ceiling,
    ];
  }

  sealCeiling() {
    this.sealed = true;
    this.walls.find((wall) => wall.label === "ceiling").collisionFilter.mask = 0xffffffff;
  }

  spawn() {
    const { w, size, u } = this;
    const gap = w / (this.apps.length + 1);
    this.apps.forEach((app, i) => {
      const x = gap * (i + 1) + Phaser.Math.Between(-gap * 0.2, gap * 0.2);
      const depth = 2 * i + 1;
      const shadow = this.add.image(x, -size, "shadow").setDepth(depth - 1);
      const icon = this.matter.add.image(x, -size * (1 + i * 0.9), `sticker-${app.id}`, null, {
        chamfer: { radius: size * 0.22 },
        restitution: 0.35,
        friction: 0.5,
        frictionAir: 0.012,
        density: 0.002,
        label: app.id,
      });
      icon.setDepth(depth);
      icon.setAngle(Phaser.Math.Between(-25, 25));
      icon.setData("app", app);
      icon.setInteractive({ cursor: "grab" });
      icon.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OVER, () => (this.hover = icon));
      icon.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, () => {
        if (this.hover === icon) this.hover = null;
      });
      icon.on(Phaser.Input.Events.GAMEOBJECT_POINTER_UP, (pointer) => this.maybeOpen(icon, pointer));
      this.stickers.push({ icon, shadow, depth, lift: LIFT.rest * u, burstAt: 0 });
    });
  }

  get bodies() {
    return this.stickers.map((s) => s.icon);
  }

  // ---- behaviour ---------------------------------------------------------

  maybeOpen(icon, pointer) {
    const moved = pointer.getDistance() / this.u;
    if (moved > DRAG_LIMIT || pointer.getDuration() > CLICK_MS) return;
    location.hash = `#${icon.getData("app").id}`;
  }

  watchCollisions() {
    this.matter.world.on(Phaser.Physics.Matter.Events.COLLISION_START, (event) => {
      for (const pair of event.pairs) {
        const floor = pair.bodyA.label === "floor" ? pair.bodyA : pair.bodyB.label === "floor" ? pair.bodyB : null;
        if (!floor) continue;
        const other = floor === pair.bodyA ? pair.bodyB : pair.bodyA;
        const sticker = this.stickers.find((s) => s.icon.body === other);
        if (!sticker || other.speed < 7 * this.u || this.time.now - sticker.burstAt < 300) continue;
        sticker.burstAt = this.time.now;
        this.burst(other.position.x, this.floorTop - 2 * this.u, Phaser.Math.Clamp(Math.round(other.speed / this.u / 2), 3, 7));
      }
    });
  }

  watchDrag() {
    const world = this.matter.world;
    world.on(Phaser.Physics.Matter.Events.DRAG_START, (body) => {
      this.setDragged(this.stickers.find((s) => s.icon.body === body));
      this.wake();
    });
    world.on(Phaser.Physics.Matter.Events.DRAG_END, () => {
      this.setDragged(null);
      this.lastTouched = this.time.now;
    });
  }

  // A picked-up sticker rises above the others.
  setDragged(sticker) {
    if (this.dragged) {
      this.dragged.icon.setDepth(this.dragged.depth);
      this.dragged.shadow.setDepth(this.dragged.depth - 1);
    }
    this.dragged = sticker ?? null;
    if (sticker) {
      sticker.icon.setDepth(101);
      sticker.shadow.setDepth(100);
    }
  }

  watchPage() {
    new ResizeObserver(() => this.refit()).observe(this.ctx.stage);
    this.ctx.shake.addEventListener("click", () => this.shake());
    new IntersectionObserver(([entry]) => {
      this.onScreen = entry.isIntersecting;
      this.onScreen ? this.wake() : this.sleep();
    }).observe(this.ctx.root);
  }

  shake() {
    this.wake();
    for (const { icon } of this.stickers) {
      icon.setVelocity(Phaser.Math.FloatBetween(-5, 5) * this.u, -Phaser.Math.FloatBetween(7, 11) * this.u);
      icon.setAngularVelocity(Phaser.Math.FloatBetween(-0.2, 0.2));
      this.burst(icon.x, icon.y, 5);
    }
  }

  refit() {
    const { stage } = this.ctx;
    const w = Math.round(stage.clientWidth * this.u);
    const h = Math.round(stage.clientHeight * this.u);
    if (!w || !h || (w === this.w && h === this.h)) return;
    const ratio = w / this.w;
    this.scale.resize(w, h);
    this.buildWalls();
    for (const { icon } of this.stickers) {
      const x = Phaser.Math.Clamp(icon.x * ratio, this.size, w - this.size);
      icon.setPosition(x, Math.min(icon.y, this.floorTop - this.size));
    }
    this.wake();
  }

  // ---- sleeping ----------------------------------------------------------

  checkIdle() {
    if (!this.awake || this.dragged) return;
    const still = this.bodies.every((icon) => icon.body.speed < 0.15 * this.u && Math.abs(icon.body.angularSpeed) < 0.01);
    if (still && this.time.now - this.lastTouched > 2500) this.sleep();
  }

  sleep() {
    if (!this.awake) return;
    this.awake = false;
    this.ctx.root.dataset.state = "asleep";
    this.sys.game.pause();
  }

  wake() {
    this.lastTouched = this.time.now;
    if (this.awake || this.onScreen === false) return;
    this.awake = true;
    this.ctx.root.dataset.state = "running";
    this.sys.game.resume();
  }

  // ---- per frame ---------------------------------------------------------

  update(_, delta) {
    const ease = 1 - Math.pow(0.0004, delta / 1000);
    const target = this.dragged?.icon ?? this.hover;
    for (const sticker of this.stickers) {
      const { icon, shadow } = sticker;
      const goal = sticker === this.dragged ? LIFT.drag : icon === this.hover ? LIFT.hover : LIFT.rest;
      sticker.lift = Phaser.Math.Linear(sticker.lift, goal * this.u, ease);
      // The light stays up and to the left, so the shadow moves with the sticker but does not turn with it.
      shadow.setPosition(icon.x + sticker.lift, icon.y + sticker.lift).setRotation(icon.rotation);
    }
    this.placeLabel(target, ease);
  }

  placeLabel(target, ease) {
    if (!target) {
      this.label.setVisible(false);
      this.labelFor = null;
      return;
    }
    if (target !== this.labelFor) {
      this.labelFor = target;
      this.labelText.setText(target.getData("app").name);
      this.pop = 0.6;
    }
    this.pop = Phaser.Math.Linear(this.pop, 1, Math.min(1, ease * 1.6));

    const { u, size, w } = this;
    const bw = this.pal.bw * u;
    const tail = { w: 14 * u, h: 9 * u };
    const box = { w: this.labelText.width + 24 * u, h: this.labelText.height + 12 * u, r: 10 * u };
    const gap = size * 0.62;
    const above = target.y - gap - tail.h - box.h >= 4 * u;
    const dir = above ? -1 : 1;                                   // -1: bubble over the sticker, tail down

    const half = box.w / 2 + 4 * u;
    const centre = Phaser.Math.Clamp(target.x, half, w - half);
    const reach = box.w / 2 - box.r - tail.w / 2;
    const tipX = Phaser.Math.Clamp(target.x, centre - reach, centre + reach);
    const tipY = target.y + dir * gap;

    this.drawBubble(box, tail, dir, centre - tipX, bw);
    this.label.setPosition(tipX, tipY).setScale(this.pop).setVisible(true);
  }

  // Bubble and tail, relative to the tip. dir -1 puts the bubble above the tip, 1 below it.
  drawBubble(box, tail, dir, dx, bw) {
    const { pal, u } = this;
    const g = this.bubble;
    const left = dx - box.w / 2;
    const top = dir < 0 ? -tail.h - box.h : tail.h;
    const edge = dir < 0 ? -tail.h : tail.h;                       // the bubble edge the tail grows from
    const tailPoints = (shift) => [-tail.w / 2, edge + shift, 0, 0, tail.w / 2, edge + shift];
    const shadowOffset = 3 * u;

    g.clear();
    g.fillStyle(pal.shadowInt, 1);
    g.fillRoundedRect(left + shadowOffset, top + shadowOffset, box.w, box.h, box.r);
    g.fillTriangle(...tailPoints(0).map((v) => v + shadowOffset));

    g.fillStyle(pal.accentInt, 1);
    g.fillRoundedRect(left, top, box.w, box.h, box.r);
    g.lineStyle(bw, pal.lineInt, 1);
    g.strokeRoundedRect(left, top, box.w, box.h, box.r);

    // Fill the tail over the bubble's own outline, then outline only its two sides.
    g.fillStyle(pal.accentInt, 1);
    g.fillTriangle(...tailPoints(0));
    g.fillRect(-tail.w / 2 + bw * 0.9, Math.min(edge, edge - dir * bw * 2), tail.w - bw * 1.8, bw * 2);
    g.beginPath();
    g.moveTo(-tail.w / 2, edge);
    g.lineTo(0, 0);
    g.lineTo(tail.w / 2, edge);
    g.strokePath();

    this.labelText.setPosition(dx, top + box.h / 2);
  }
}
