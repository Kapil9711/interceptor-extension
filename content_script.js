// content_script-debug.js
console.log("[NetInt] content script loaded for", location.href);

// Listen for messages from the page
window.addEventListener(
  "message",
  (ev) => {
    if (ev.data && ev.data.__NETINT) {
      console.log("[NetInt] received page message", ev.data);
      chrome.runtime.sendMessage({ type: "PAGE_CAPTURE", payload: ev.data });
    }
  },
  false
);

// inject a tiny test script to run in page context
const testScript = document.createElement("script");
testScript.textContent = `
  try {
    window.postMessage({ __NETINT: true, type: 'injected-test', url: location.href, ts: Date.now() }, '*');
    // Also wrap a tiny fetch test (won't run on cross-origin blocked pages)
    (function(){
      const orig = window.fetch;
      window.fetch = function(input, init){
        window.postMessage({ __NETINT: true, type: 'fetch-wrap', url: (typeof input === 'string'? input: input && input.url), method: init && init.method || 'GET', body: init && init.body || null, ts: Date.now() }, '*');
        return orig.apply(this, arguments);
      };
    })();
  } catch(e){}
`;
(document.head || document.documentElement).appendChild(testScript);
testScript.remove();
