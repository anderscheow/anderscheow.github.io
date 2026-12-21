// Loads the toss game (Phaser 4.3.0, vendored in js/phaser.min.js) once the page has settled, and only if the visitor
// has not asked for less motion or less data. Without this the page is
// exactly the static page.

const quiet = matchMedia("(prefers-reduced-motion: reduce)").matches || navigator.connection?.saveData;
const host = document.querySelector(".toss");

if (!quiet && host) {
  const start = () => {
    const script = document.createElement("script");
    script.src = "js/phaser.min.js";
    script.onload = async () => {
      const { startToss } = await import("./toss.js");
      startToss(host);
    };
    script.onerror = () => host.remove();
    document.head.append(script);
  };

  const whenIdle = () => ("requestIdleCallback" in window ? requestIdleCallback(start, { timeout: 2500 }) : setTimeout(start, 400));
  if (document.readyState === "complete") whenIdle();
  else addEventListener("load", whenIdle, { once: true });
}
