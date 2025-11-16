// popup.js
const filterEl = document.getElementById("filter");
const startBtn = document.getElementById("start");
const stopBtn = document.getElementById("stop");
const statusEl = document.getElementById("status");

function updateStatus() {
  chrome.runtime.sendMessage({ type: "GET_STATUS" }, (resp) => {
    if (!resp) {
      statusEl.textContent = "Not running";
      return;
    }
    statusEl.textContent = `Capturing: ${
      resp.capturing ? "YES" : "NO"
    } • Filter: "${resp.filter || ""}" • Queue: ${resp.qlen || 0}`;
  });
}

startBtn.addEventListener("click", () => {
  const filter = filterEl.value.trim();
  chrome.runtime.sendMessage({ type: "START_CAPTURE", filter }, (res) => {
    updateStatus();
  });
});

stopBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "STOP_CAPTURE" }, (res) => updateStatus());
});

// load saved filter
chrome.storage.local.get({ filter: "" }, (items) => {
  filterEl.value = items.filter || "";
  updateStatus();
});

// poll status while popup open
setInterval(updateStatus, 1200);
