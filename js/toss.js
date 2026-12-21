// The app icons from the Apps list, dropped on a floor you can pick them up from.
// The icons and names are read from the page, so the list stays the one source.

const SIZE_RANGE = [52, 76];
const DRAG_LIMIT = 8;   // pointer travel, in CSS px, below which a release counts as a click
const CLICK_MS = 350;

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
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  let icons;
  try {
    [icons] = await Promise.all([drawIcons(apps, size), document.fonts.load('600 16px "Newsreader"')]);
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
    scene: new TossScene({ apps, icons, size, dpr, stage, root, shake, css }),
  });
}

// Rounded-square canvases from the icon files the page already uses.
async function drawIcons(apps, size) {
  return Promise.all(
    apps.map(async (app) => {
      const img = new Image();
      img.src = app.icon;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const g = canvas.getContext("2d");
      g.beginPath();
      g.roundRect(0, 0, size, size, size * 0.225);
      g.clip();
      g.drawImage(img, 0, 0, size, size);
      return canvas;
    }),
  );
}

class TossScene extends Phaser.Scene {
  constructor(ctx) {
    super("toss");
    this.apps = ctx.apps;
    this.ctx = ctx;
    this.u = ctx.dpr;
    this.size = ctx.size;
    this.bodies = [];
    this.walls = [];
    this.lastTouched = 0;
    this.awake = true;
  }

  create() {
    const { stage } = this.ctx;
    this.apps.forEach((app, i) => this.textures.addCanvas(`icon-${app.id}`, this.ctx.icons[i]));

    this.makeLabel();
    this.makeDust();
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

  // ---- sizes -------------------------------------------------------------

  get w() { return this.scale.width; }
  get h() { return this.scale.height; }

  makeDust() {
    const r = Math.round(4 * this.u);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = r * 2;
    const g = canvas.getContext("2d");
    g.fillStyle = "#8c8372";
    g.beginPath();
    g.arc(r, r, r, 0, Math.PI * 2);
    g.fill();
    this.textures.addCanvas("dust", canvas);
    this.dust = this.add.particles(0, 0, "dust", {
      emitting: false,
      lifespan: 450,
      speed: { min: 30 * this.u, max: 90 * this.u },
      angle: { min: 200, max: 340 },
      scale: { start: 0.9, end: 0 },
      alpha: { start: 0.7, end: 0 },
    });
  }

  makeLabel() {
    this.label = this.add
      .text(0, 0, "", {
        fontFamily: "Newsreader, Georgia, serif",
        fontStyle: "600",
        fontSize: `${Math.round(17 * this.u)}px`,
        color: this.ctx.css("--ink"),
      })
      .setOrigin(0.5, 0)
      .setDepth(10)
      .setVisible(false);
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      this.label.setColor(this.ctx.css("--ink"));
    });
  }

  // ---- world -------------------------------------------------------------

  buildWalls() {
    this.walls.forEach((wall) => this.matter.world.remove(wall));
    const thick = 400 * this.u;
    const { w, h } = this;
    const make = (x, y, bw, bh, label, options = {}) =>
      this.matter.add.rectangle(x, y, bw, bh, { isStatic: true, label, friction: 0.6, ...options });
    // The ceiling lets the icons fall in from above, then closes so none can be thrown out of sight.
    const ceiling = make(w / 2, -thick / 2, w + thick * 2, thick, "ceiling", {
      collisionFilter: { mask: this.sealed ? 0xffffffff : 0 },
    });
    this.walls = [
      make(w / 2, h + thick / 2, w + thick * 2, thick, "floor"),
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
    const { w, size } = this;
    const gap = w / (this.apps.length + 1);
    this.apps.forEach((app, i) => {
      const x = gap * (i + 1) + Phaser.Math.Between(-gap * 0.2, gap * 0.2);
      const icon = this.matter.add.image(x, -size * (1 + i * 0.9), `icon-${app.id}`, null, {
        chamfer: { radius: size * 0.2 },
        restitution: 0.35,
        friction: 0.5,
        frictionAir: 0.012,
        density: 0.002,
        label: app.id,
      });
      icon.setAngle(Phaser.Math.Between(-25, 25));
      icon.setData("app", app);
      icon.setInteractive({ cursor: "grab" });
      icon.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OVER, () => (this.hover = icon));
      icon.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, () => {
        if (this.hover === icon) this.hover = null;
      });
      icon.on(Phaser.Input.Events.GAMEOBJECT_POINTER_UP, (pointer) => this.maybeOpen(icon, pointer));
      this.bodies.push(icon);
    });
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
        if (other.speed < 4 * this.u) continue;
        this.dust.explode(Phaser.Math.Clamp(Math.round(other.speed / this.u), 3, 8), other.position.x, this.h - 2 * this.u);
      }
    });
  }

  watchDrag() {
    const world = this.matter.world;
    world.on(Phaser.Physics.Matter.Events.DRAG_START, (body) => {
      this.dragged = body.gameObject;
      this.wake();
    });
    world.on(Phaser.Physics.Matter.Events.DRAG_END, () => {
      this.dragged = null;
      this.lastTouched = this.time.now;
    });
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
    for (const icon of this.bodies) {
      icon.setVelocity(Phaser.Math.FloatBetween(-5, 5) * this.u, -Phaser.Math.FloatBetween(7, 11) * this.u);
      icon.setAngularVelocity(Phaser.Math.FloatBetween(-0.2, 0.2));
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
    for (const icon of this.bodies) {
      const x = Phaser.Math.Clamp(icon.x * ratio, this.size, w - this.size);
      icon.setPosition(x, Math.min(icon.y, h - this.size));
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

  update() {
    const target = this.dragged ?? this.hover;
    if (!target) {
      this.label.setVisible(false);
      return;
    }
    const { label, size, w } = this;
    label.setText(target.getData("app").name);
    const gap = size * 0.62;
    const above = target.y - gap - label.height;
    const y = above >= 4 * this.u ? above : target.y + gap;   // flip below when there is no room above
    const half = label.width / 2 + 4 * this.u;
    label.setPosition(Phaser.Math.Clamp(target.x, half, w - half), y).setVisible(true);
  }
}
