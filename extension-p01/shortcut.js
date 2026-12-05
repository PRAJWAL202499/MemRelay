globalThis.mountMemRelayShortcut = function (onClick, onDispose) {
  const previous = document.getElementById("memrelay-shortcut");
  previous?.dispatchEvent(new Event("memrelay-dispose"));
  previous?.remove();

  const host = document.createElement("div");
  host.id = "memrelay-shortcut";
  host.addEventListener("memrelay-dispose", onDispose, { once: true });
  const root = host.attachShadow({ mode: "open" });
  const styles = new CSSStyleSheet();
  styles.replaceSync(`
    :host { all: initial; position: fixed; inset: 50% 16px auto auto; translate: 0 -50%;
      z-index: 10000; }
    button { display: flex; align-items: center; justify-content: flex-start; box-sizing: border-box;
      width: 50px; height: 50px; overflow: hidden; padding: 0 13px; gap: 12px;
      border: 1px solid #ffffff36; border-radius: 16px;
      background: linear-gradient(145deg, #24262bec, #141518f5);
      backdrop-filter: blur(18px); box-shadow: inset 0 1px 0 #ffffff16, 0 3px 12px #0003;
      color: #f5f5f7; cursor: pointer; font: 600 14px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      transition: width 220ms cubic-bezier(.2,.8,.2,1); }
    svg { flex: 0 0 22px; width: 22px; height: 22px; color: #c7cdd5; }
    span { opacity: 0; white-space: nowrap; transition: opacity 150ms ease; }
    button:is(:hover, :focus-visible) { width: min(226px, calc(100vw - 32px)); }
    button:is(:hover, :focus-visible) span { opacity: 1; }
    button:focus-visible { outline: 2px solid #c7cdd5; outline-offset: 3px; }
    @media (max-width: 400px) { :host { right: 12px; top: 42%; } }
    @media (prefers-reduced-motion: reduce) { button, span { transition: none; } }
  `);
  root.adoptedStyleSheets = [styles];
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", "Continue with MemRelay");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const arrows = document.createElementNS(svg.namespaceURI, "path");
  arrows.setAttribute("d", "M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4");
  arrows.setAttribute("fill", "none");
  arrows.setAttribute("stroke", "currentColor");
  arrows.setAttribute("stroke-width", "1.8");
  arrows.setAttribute("stroke-linecap", "round");
  arrows.setAttribute("stroke-linejoin", "round");
  svg.append(arrows);
  const label = document.createElement("span");
  label.textContent = "Continue with MemRelay";
  button.append(svg, label);
  button.addEventListener("click", (event) => { if (event.isTrusted) onClick(); });
  root.append(button);
  document.documentElement.append(host);
  return host;
};
