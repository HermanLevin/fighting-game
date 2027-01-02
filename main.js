// Shows the game's picture, passes taps in and keeps the save. The game itself is C#: see Page.cs.

const Width = 800, Height = 360;

// Between two pictures of a page where nothing moves. It saves the battery.
const IdleMs = 100;

const SaveKey = "fighting-game/fighters";
const FriendsKey = "fighting-game/friends";
const NoteKey = "fighting-game/note";

const $ = id => document.getElementById(id);
const screen = $("screen");
const brush = screen.getContext("2d", { alpha: false });
const picture = brush.createImageData(Width, Height);
const dotsOfPicture = new Uint8Array(picture.data.buffer);

// ---- What the game asks of the page ----

/** What is saved, as this tab last saw it. Another tab can change it. */
const known = {};

function read(key) {
  try { return known[key] = localStorage.getItem(key); } catch { return null; }
}

function write(key, text) {
  try { localStorage.setItem(key, text); known[key] = text; return true; } catch { return false; }
}

const page = {
  show(rgba) {
    rgba.copyTo(dotsOfPicture);
    brush.putImageData(picture, 0, 0);
  },

  load: () => read(SaveKey) ?? "",
  store: text => write(SaveKey, text),
  loadFriends: () => read(FriendsKey) ?? "",
  storeFriends: text => write(FriendsKey, text),

  askForText(title, now, longest, hint) {
    $("ask-title").textContent = title;
    $("ask-text").value = now;
    $("ask-text").maxLength = longest;
    $("ask-text").placeholder = hint;
    $("ask").showModal();
    $("ask-text").focus();
    $("ask-text").setSelectionRange(now.length, now.length);
  },

  /** The old way first: it says at once whether it worked, and the game is waiting for that. */
  copy(text) {
    const field = document.createElement("textarea");
    field.value = text;
    field.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
    document.body.append(field);
    field.focus({ preventScroll: true });
    field.setSelectionRange(0, text.length);
    let copied = false;
    try { copied = document.execCommand("copy"); } catch { }
    field.remove();
    if (!copied && navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => { });
      return true;
    }
    return copied;
  },

  canShare: () => typeof navigator.share === "function" && matchMedia("(pointer: coarse)").matches,

  // Closing the list of apps without choosing one counts as an error.
  share(text) { navigator.share({ text }).catch(() => { }); }
};

// ---- The picture on the screen ----

/**
 * The game is made for a phone on its side. A page cannot turn a phone, so an upright one gets a
 * page that asks for it, and the game waits. Many people have locked theirs upright. They can have
 * the picture itself turned, but only when they ask: a game on its side without a word looks broken.
 */
let turned = false, waits = false, playsOnItsSide = false;

/** As big as fits. If there is room, every pixel of ours becomes a whole number of real ones. */
function fit() {
  // Some keyboards make the page so low that an upright phone looks like one on its side.
  if ($("ask").open) return;

  const room = $("stage").getBoundingClientRect();
  const dots = window.devicePixelRatio || 1;
  turned = room.height > room.width && matchMedia("(pointer: coarse)").matches;
  const waited = waits;
  waits = turned && !playsOnItsSide;
  $("turn").hidden = !waits;

  const [wide, high] = turned ? [room.height, room.width] : [room.width, room.height];
  let scale = Math.min(wide / Width, high / Height);
  const whole = Math.floor(scale * dots) / dots;
  if (whole > 0 && whole / scale > 0.94) scale = whole;
  screen.style.width = `${Width * scale}px`;
  screen.style.height = `${Height * scale}px`;
  screen.style.transform = turned ? "rotate(90deg)" : "";

  if (waits) keepAwake(false);
  else {
    showNote();
    if (waited) goOn();
  }
}

function fail(text) {
  window.starting.done();
  $("loading").hidden = false;
  $("loading").style.display = "flex";
  $("bar").hidden = true;
  $("message").textContent = text;
}

// ---- Running ----

let game, last = 0, timer = 0, frame = 0, awake = null, wantsAwake = false;

/**
 * Before the game does anything: did another tab save? Asked here and not with the browser's "storage"
 * event, because a tab that slept may hear of it too late.
 */
function catchUp() {
  const before = { ...known };
  read(SaveKey);
  read(FriendsKey);
  if (known[SaveKey] !== before[SaveKey] || known[FriendsKey] !== before[FriendsKey]) game.CatchUp();
}

function draw() {
  clearTimeout(timer);
  cancelAnimationFrame(frame);
  if (waits) return;

  // Capped, so coming back to the page does not fast-forward the fight.
  const now = performance.now();
  const ms = Math.min(IdleMs, now - last);
  last = now;

  let state;
  try {
    catchUp();
    state = game.Frame(ms);
  } catch (error) {
    console.error(error);
    fail("Something went wrong. Your fighter is saved. Please load the page again.");
    return;
  }

  keepAwake((state & 2) !== 0);
  if (state & 1) frame = requestAnimationFrame(draw);
  else timer = setTimeout(() => frame = requestAnimationFrame(draw), IdleMs);
}

/** Time that went by without a picture does not count. */
function goOn() {
  last = performance.now();
  draw();
}

/** Only a fight keeps the phone awake: nobody touches the screen while they watch it. */
async function keepAwake(wanted) {
  if (wanted === wantsAwake) return;
  wantsAwake = wanted;
  try {
    if (wanted) {
      const lock = await navigator.wakeLock?.request("screen");
      if (wantsAwake) awake = lock; else lock?.release();
    } else {
      awake?.release();
      awake = null;
    }
  } catch { /* The phone may say no, for example when the battery is low. */ }
}

function listen() {
  // Not the resize of the window: an iPhone tells that one before the page has its new size.
  new ResizeObserver(fit).observe($("stage"));
  $("turn-anyway").addEventListener("click", () => { playsOnItsSide = true; fit(); });

  // When the keyboard is gone again.
  $("ask").addEventListener("close", () => setTimeout(fit, 500));

  // A click and not the first touch, because an iPhone only opens its keyboard after a full tap.
  screen.addEventListener("click", e => {
    const area = screen.getBoundingClientRect();
    const [x, y] = turned
      ? [(e.clientY - area.top) / area.height, (area.right - e.clientX) / area.width]
      : [(e.clientX - area.left) / area.width, (e.clientY - area.top) / area.height];
    catchUp();
    game.Tap(Math.floor(x * Width), Math.floor(y * Height));

    // Show the answer now, and start it at its beginning.
    goOn();
  });

  $("ask").addEventListener("submit", () => { catchUp(); game.Typed($("ask-text").value); draw(); });
  $("ask-cancel").addEventListener("click", () => $("ask").close());

  // The browser's back button goes one step back in the game, and leaves the page from the menu.
  history.pushState(null, "");
  addEventListener("popstate", () => {
    if ($("ask").open) $("ask").close();
    else if (!game.Back()) { history.back(); return; }
    history.pushState(null, "");
    draw();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    wantsAwake = false; // The browser takes the lock away when the page is hidden.
    goOn();
  });
}

// ---- Before the first fighter ----

/** What somebody should know before making a fighter, or nothing. */
function noteFor(agent) {
  if (/FBAN|FBAV|Instagram|Line\/|MicroMessenger|TikTok|Snapchat/i.test(agent)) {
    return "This is the small browser inside another app, and it may forget your fighter. "
      + "Better open the link in Safari or Chrome.";
  }

  const iphone = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  if (iphone && !installed) {
    return "Your fighter is kept on this phone. An iPhone forgets him after a week without a visit, "
      + "unless you tap Share, then Add to Home Screen, and play from there. Do that before you make a fighter.";
  }

  return "";
}

let noted = false;

function showNote() {
  if (noted) return;
  noted = true;

  let seen = false;
  try { seen = localStorage.getItem(NoteKey) !== null; } catch { /* Then it is shown every time. */ }
  const text = noteFor(navigator.userAgent);
  if (seen || !text) return;

  $("note-text").textContent = text;
  $("note").showModal();
  $("note-ok").addEventListener("click", () => {
    $("note").close();
    try { localStorage.setItem(NoteKey, "1"); } catch { /* As above. */ }
  });
}

// ---- Start ----

// The page has said already that this browser is too old. See index.html.
if (!window.starting.tooOld) try {
  const { dotnet } = await import("./_framework/dotnet.js");
  const { setModuleImports, getAssemblyExports, getConfig, runMain } = await dotnet
    .withModuleConfig({
      onDownloadResourceProgress(done, all) {
        $("done").style.width = `${100 * done / all}%`;
        window.starting.goesOn();
      }
    })
    .create();
  window.starting.goesOn();

  setModuleImports("page", page);
  await runMain();
  game = (await getAssemblyExports(getConfig().mainAssemblyName)).Fighting_Game.Web.Page;

  window.starting.done();
  $("loading").style.display = "none";
  fit();
  listen();
  goOn();
} catch (error) {
  console.error(error);
  fail("The game could not be loaded. Check the connection and load the page again.");
}
