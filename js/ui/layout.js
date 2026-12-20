// Keeps the title bar's right edge clear of the scroll area's scrollbar (--sbw).
import { $ } from "../dom.js";

export function initScrollbarOffset() {
  const scroller = $("scroll"), titlebar = document.querySelector(".titlebar");
  const update = () => titlebar.style.setProperty("--sbw", (scroller.offsetWidth - scroller.clientWidth) + "px");
  update();
  addEventListener("resize", update);
  new ResizeObserver(update).observe(scroller);
}
