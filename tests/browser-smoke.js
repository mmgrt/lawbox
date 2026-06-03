const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.resolve(__dirname, "..");
const browserPath = resolveBrowserPath();
const pageUrl = "file:///" + path.join(root, "index.html").replace(/\\/g, "/");

function skip(reason) {
  console.log(`lawbox browser smoke skipped: ${reason}`);
  process.exit(0);
}

if (typeof fetch !== "function") {
  skip("Node with global fetch is required");
}
if (typeof WebSocket !== "function") {
  skip("Node with global WebSocket is required");
}
if (!fs.existsSync(browserPath)) {
  skip(`browser not found: ${browserPath}`);
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "lawbox-edge-"));

function resolveBrowserPath() {
  if (process.env.LAWBOX_BROWSER) {
    return process.env.LAWBOX_BROWSER;
  }

  const candidates = process.platform === "win32"
    ? [
        "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
        "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      ]
    : [
        "/usr/bin/microsoft-edge",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      ];

  return candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForJson(url, timeoutMs) {
  const start = Date.now();
  let lastError;

  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return response.json();
      }
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await delay(120);
  }

  throw lastError || new Error(`Timed out waiting for ${url}`);
}

async function waitForDevToolsPort(profileDir, timeoutMs) {
  const activePortFile = path.join(profileDir, "DevToolsActivePort");
  const start = Date.now();
  let lastError;

  while (Date.now() - start < timeoutMs) {
    try {
      const [portLine] = fs.readFileSync(activePortFile, "utf8").trim().split(/\r?\n/);
      const port = Number(portLine);
      if (Number.isInteger(port) && port > 0) {
        return port;
      }
      lastError = new Error(`Invalid DevTools port: ${portLine}`);
    } catch (error) {
      lastError = error;
    }
    await delay(120);
  }

  throw lastError || new Error("Timed out waiting for DevToolsActivePort");
}

async function withBrowserSocket(wsUrl, fn) {
  const parsed = new URL(wsUrl);
  assert.ok(
    parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost" || parsed.hostname === "::1",
    `Unexpected DevTools WebSocket host: ${parsed.hostname}`,
  );

  const ws = new WebSocket(wsUrl);
  const pending = new Map();
  const events = [];
  let nextId = 1;

  ws.addEventListener("message", (message) => {
    const payload = JSON.parse(message.data);
    if (payload.id && pending.has(payload.id)) {
      const { resolve, reject, timer } = pending.get(payload.id);
      pending.delete(payload.id);
      clearTimeout(timer);
      if (payload.error) {
        reject(new Error(payload.error.message || JSON.stringify(payload.error)));
      } else {
        resolve(payload.result || {});
      }
      return;
    }
    events.push(payload);
  });

  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });

  function send(method, params) {
    const id = nextId++;
    ws.send(JSON.stringify({ id, method, params: params || {} }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timed out waiting for CDP method: ${method}`));
      }, 5000);
      pending.set(id, { resolve, reject, timer });
    });
  }

  try {
    return await fn(send, events);
  } finally {
    ws.close();
  }
}

async function stopBrowser(browser) {
  if (browser.exitCode !== null) {
    return;
  }

  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 2000);
    browser.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    browser.kill();
  });
}

async function main() {
  const browser = childProcess.spawn(browserPath, [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--disable-background-networking",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "about:blank",
  ], {
    stdio: ["ignore", "ignore", "pipe"],
  });

  let stderr = "";
  browser.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
  });

  try {
    const port = await waitForDevToolsPort(profile, 8000);
    const targets = await waitForJson(`http://127.0.0.1:${port}/json/list`, 8000);
    const page = targets.find((target) => target.type === "page");
    assert.ok(page && page.webSocketDebuggerUrl, "No debuggable page target found");

    await withBrowserSocket(page.webSocketDebuggerUrl, async (send, events) => {
      await send("Runtime.enable");
      await send("Page.enable");
      await send("Log.enable");
      await send("Page.navigate", { url: pageUrl });
      await delay(1200);

      const boot = await send("Runtime.evaluate", {
        returnByValue: true,
        expression: `(() => ({
          ready: document.readyState,
          hasLawbox: !!window.LAWBOX,
          lawCount: window.LAWBOX && window.LAWBOX.laws && window.LAWBOX.laws.defs.length,
          buttons: document.querySelectorAll('.law').length,
          canvasWidth: document.getElementById('cosmos').width,
          canvasHeight: document.getElementById('cosmos').height
        }))()`,
      });
      assert.strictEqual(boot.result.value.ready, "complete");
      assert.strictEqual(boot.result.value.hasLawbox, true);
      assert.strictEqual(boot.result.value.lawCount, 8);
      assert.strictEqual(boot.result.value.buttons, 8);
      assert.ok(boot.result.value.canvasWidth > 0, "canvas should have a drawing width");
      assert.ok(boot.result.value.canvasHeight > 0, "canvas should have a drawing height");

      await send("Runtime.evaluate", {
        expression: `document.getElementById('open-box').click();
          document.querySelector('.law[data-id="gravity"]').click();
          document.querySelector('.law[data-id="hunger"]').click();
          window.dispatchEvent(new PointerEvent('pointermove', { clientX: 320, clientY: 210 }));
          document.getElementById('cosmos').dispatchEvent(new PointerEvent('pointerdown', { clientX: 320, clientY: 210, bubbles: true }));
          window.dispatchEvent(new PointerEvent('pointerup', { clientX: 320, clientY: 210 }));`,
      });
      await delay(1600);

      const active = await send("Runtime.evaluate", {
        returnByValue: true,
        expression: `(() => {
          const snap = window.LAWBOX.sim.snapshot();
          const canvas = document.getElementById('cosmos');
          const ctx = canvas.getContext('2d');
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          let bright = 0;
          for (let i = 0; i < data.length; i += 160) {
            if (data[i] + data[i + 1] + data[i + 2] > 55) bright++;
          }
          return {
            curtainGone: document.getElementById('curtain').classList.contains('gone'),
            active: snap.active.map((law) => law.id),
            phenomenon: snap.phenomenon && snap.phenomenon.name,
            motes: snap.motes.length,
            crumbs: snap.crumbs.length,
            bright,
            nameplate: document.getElementById('phenomenon-name').textContent
          };
        })()`,
      });

      assert.strictEqual(active.result.value.curtainGone, true);
      assert.deepStrictEqual(active.result.value.active, ["gravity", "hunger"]);
      assert.strictEqual(active.result.value.phenomenon, "Snack Moons");
      assert.strictEqual(active.result.value.nameplate, "Snack Moons");
      assert.strictEqual(active.result.value.motes, 240);
      assert.ok(active.result.value.crumbs > 0, "clicking the void should scatter a crumb");
      assert.ok(active.result.value.bright > 0, "canvas should contain bright rendered pixels");

      const seriousEvents = events.filter((event) => {
        if (event.method === "Runtime.exceptionThrown") {
          return true;
        }
        if (event.method === "Log.entryAdded") {
          return event.params && event.params.entry && event.params.entry.level === "error";
        }
        return false;
      });

      assert.deepStrictEqual(seriousEvents, []);
    });
  } finally {
    await stopBrowser(browser);
    fs.rmSync(profile, { recursive: true, force: true });
  }

  console.log("lawbox browser smoke passed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
