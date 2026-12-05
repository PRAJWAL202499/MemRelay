const copyButton = document.querySelector("#copy-summary");
const copyStatus = document.querySelector("#copy-status");
const summary = JSON.parse(document.querySelector("#summary-data").textContent);

copyButton.hidden = false;
copyButton.addEventListener("click", async () => {
    try {
        await navigator.clipboard.writeText(summary);
        copyStatus.textContent = "Summary copied.";
    } catch {
        copyStatus.textContent = "Could not copy automatically. Select the text or use a download link.";
    }
});

for (const link of document.querySelectorAll("[data-summary-download]")) {
  link.addEventListener("click", async (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    copyStatus.textContent = "Preparing download…";
    try {
      const response = await fetch(link.href, { redirect: "error" });
      if (!response.ok) throw new Error("Download unavailable");
      const url = URL.createObjectURL(await response.blob());
      const download = document.createElement("a");
      download.href = url;
      download.download = link.dataset.summaryDownload;
      download.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      copyStatus.textContent = "Download started.";
    } catch {
      copyStatus.textContent = "Download unavailable. Check your sign-in and try again.";
    }
  });
}
