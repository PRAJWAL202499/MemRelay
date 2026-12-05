import { $, request, text } from "./ui.js";

let checking = false;
let windowId;

function render(state) {
  const connected = state.phase === "connected" || state.phase === "offline";
  $("welcome").hidden = connected || state.phase === "pending";
  $("waiting").hidden = state.phase !== "pending";
  $("connected").hidden = !connected;
  $("open").disabled = windowId === undefined;
  text("auth-notice", state.notice ?? (state.ok === false ? "MemRelay could not check your connection. Try again." : ""));
}

async function check(action = "auth:state", register = false) {
  if (checking) return;
  checking = true;
  const buttons = [$("sign-in"), $("register"), $("return")];
  if (action === "auth:start") buttons.forEach((button) => { button.disabled = true; });
  try {
    render(await request(action, { register }));
  } finally {
    checking = false;
    buttons.forEach((button) => { button.disabled = false; });
  }
}

$("sign-in").addEventListener("click", () => void check("auth:start"));
$("register").addEventListener("click", () => void check("auth:start", true));
$("return").addEventListener("click", () => void check("auth:start"));
$("open").addEventListener("click", () => {
  if (windowId === undefined) return;
  void chrome.sidePanel.open({ windowId }).then(() => window.close(), () => {
    text("auth-notice", "Click the MemRelay icon in the Chrome toolbar to open the side panel.");
  });
});
text("auth-notice", "Checking your connection…");
void chrome.windows.getCurrent().then((window) => {
  windowId = window.id;
  $("open").disabled = windowId === undefined;
}, () => {});
void check();
const poll = setInterval(() => void check(), 1800);
window.addEventListener("pagehide", () => clearInterval(poll), { once: true });
