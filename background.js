// background-debug-forward.js
const LOG = "[NetInt-FWD]";
const COLLECTOR = "http://localhost:5600/network";
let attachedTabId = null;
let capturing = false;

// attach/detach + CDP event logging
chrome.runtime.onMessage.addListener((msg, sender, sendResp) => {
  if (!msg || !msg.type) return;
  if (msg.type === "START_CAPTURE") {
    capturing = true;
    startCaptureForActiveTab()
      .then(() => sendResp({ ok: true }))
      .catch((e) => sendResp({ ok: false, error: String(e) }));
    return true;
  }
  if (msg.type === "STOP_CAPTURE") {
    capturing = false;
    stopCapture();
    sendResp({ ok: true });
    return true;
  }
  if (msg.type === "GET_STATUS") {
    sendResp({ capturing, attachedTabId });
    return true;
  }
  if (msg.type === "PAGE_CAPTURE") {
    // forwarded from content script (in-page wrapper)
    const ev = msg.payload;
    console.log(LOG, "PAGE_CAPTURE", ev.type, ev.url);
    forwardEvent({ source: "inpage", event: ev }).catch((e) =>
      console.error(LOG, "forward inpage failed", e)
    );
  }
});

async function startCaptureForActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tabs || !tabs.length) throw new Error("No active tab");
  const tab = tabs[0];
  await attachDebuggerToTab(tab.id);
  console.log(LOG, "Attached to tab", tab.id, tab.url);
}

function stopCapture() {
  if (attachedTabId != null) {
    try {
      chrome.debugger.detach({ tabId: attachedTabId }, () => {
        console.log(LOG, "Detached debugger from", attachedTabId);
      });
    } catch (e) {
      console.warn(LOG, "detach error", e);
    }
    attachedTabId = null;
  }
}

function attachDebuggerToTab(tabId) {
  return new Promise((resolve, reject) => {
    chrome.debugger.attach({ tabId }, "1.3", () => {
      const err = chrome.runtime.lastError;
      if (err) {
        reject(err);
        return;
      }
      attachedTabId = tabId;
      // Enable network
      chrome.debugger.sendCommand({ tabId }, "Network.enable", {}, () => {
        chrome.debugger.sendCommand(
          { tabId },
          "Network.setCacheDisabled",
          { cacheDisabled: true },
          () => {
            console.log(LOG, "Network enabled on tab", tabId);
            resolve();
          }
        );
      });
    });
  });
}

// helper: send small payload with timeout, returns response text if ok
async function postToCollector(payload, timeoutMs = 7000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(COLLECTOR, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(id);
    let text = null;
    try {
      text = await resp.text();
    } catch (e) {}
    return { ok: resp.ok, status: resp.status, text };
  } catch (err) {
    clearTimeout(id);
    throw err;
  }
}

// Forward event (one-off, no batching) and log result
async function forwardEvent(obj) {
  const small = {
    capturedAt: new Date().toISOString(),
    event: obj,
  };
  console.log(
    LOG,
    "forwarding ->",
    (small.event && small.event.type) || small.event
  );
  try {
    const res = await postToCollector(small, 7000);
    console.log(
      LOG,
      "forward OK",
      res && res.status,
      res && res.text && res.text.slice(0, 300)
    );
  } catch (err) {
    console.error(LOG, "forward ERROR", String(err));
  }
}

// Listen to CDP events and forward interesting ones
chrome.debugger.onEvent.addListener(async (source, method, params) => {
  try {
    if (!attachedTabId || source.tabId !== attachedTabId) return;
    if (!method.startsWith("Network.")) return;

    // handle requestWillBeSent
    if (method === "Network.requestWillBeSent") {
      const r = params.request || {};
      const ev = {
        type: "requestWillBeSent",
        url: r.url,
        method: r.method,
        postData: r.postData || null,
        headers: r.headers || null,
        requestId: params.requestId,
        timestamp: Date.now(),
      };
      console.log(
        LOG,
        "CDP request",
        ev.url,
        "postDataPresent=",
        !!ev.postData
      );
      await forwardEvent({ source: "cdp", event: ev });
      return;
    }

    // handle responseReceived (try to fetch body)
    if (method === "Network.responseReceived") {
      const resp = params.response || {};
      const requestId = params.requestId;
      const meta = {
        type: "responseReceived",
        url: resp.url,
        status: resp.status,
        headers: resp.headers || null,
        requestId,
        timestamp: Date.now(),
      };
      // try get body (best-effort)
      try {
        const body = await new Promise((res) => {
          chrome.debugger.sendCommand(
            { tabId: attachedTabId },
            "Network.getResponseBody",
            { requestId },
            (result) => {
              res(result);
            }
          );
        });
        if (body && body.body) {
          meta.body = body.base64Encoded ? atob(body.body) : body.body;
        } else {
          meta.body = null;
        }
      } catch (e) {
        meta.body = null;
      }
      console.log(LOG, "CDP response", meta.url, "status=", meta.status);
      await forwardEvent({ source: "cdp", event: meta });
      return;
    }

    // optional: log other network events
    if (
      method === "Network.loadingFinished" ||
      method === "Network.dataReceived" ||
      method === "Network.requestServedFromCache"
    ) {
      console.log(LOG, "CDP event", method, params);
    }
  } catch (e) {
    console.error(LOG, "onEvent error", e);
  }
});

// convenience action click: start capture on active tab
chrome.action.onClicked.addListener(() => {
  startCaptureForActiveTab().catch((e) =>
    console.error(LOG, "startCapture failed", e)
  );
});

console.log("[NetInt-FWD] background loaded");
