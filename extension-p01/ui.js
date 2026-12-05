export const $ = (id) => document.getElementById(id);
export const platforms = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini", copy: "Copy context" };

export function icon(name, classes = "icon") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", classes);
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", `assets/ui.svg#${name}`);
  svg.append(use);
  return svg;
}

export function platformIcon(platform, fallback = "globe") {
  if (!platform || platform === "copy") return icon(platform === "copy" ? "copy" : fallback);
  const img = document.createElement("img");
  img.src = `assets/${platform}.svg`;
  img.alt = "";
  return img;
}

export function text(id, value) {
  const node = $(id);
  if (node.textContent !== value) node.textContent = value;
}

export async function request(type, data = {}) {
  try {
    return await chrome.runtime.sendMessage({ type, ...data }) ?? { ok: false, code: "worker_request" };
  } catch {
    return { ok: false, code: "worker_request" };
  }
}
